"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import {
  type PlatformUserRecord,
  type NewUserPayload,
  type AccountStatus,
  type AccountLevel,
  validateNewUserPayload,
} from "@/lib/users/types";
import { canModifyAdmin } from "@/lib/rbac/permissions";

export async function getPlatformUsers(): Promise<{
  data: PlatformUserRecord[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

    // 1. Query live users from public.users
    const { data: dbUsers, error } = await supabase
      .from("users")
      .select(`
        id,
        username,
        email,
        first_name,
        last_name,
        phone,
        level,
        admin_role_id,
        status,
        wallet_balance,
        created_at,
        avatar_url,
        admin_roles:admin_role_id (
          name,
          department
        )
      `)
      .order("id", { ascending: true });

    if (error) {
      console.error("Failed to fetch live users from Supabase:", error.message);
      return { data: [], error: error.message };
    }

    // 2. Query shops to link shop owners
    const { data: dbShops, error: shopsError } = await supabase
      .from("shops")
      .select("id, shop_name, user_id");

    if (shopsError) {
      console.warn("Could not fetch shops relation for users:", shopsError.message);
    }

    const shopMap = new Map<number, string>();
    (dbShops || []).forEach((s) => {
      if (s.user_id && s.shop_name) {
        shopMap.set(s.user_id, s.shop_name);
      }
    });

    const liveUsers: PlatformUserRecord[] = (dbUsers || []).map((u: any) => {
      const roleObj = Array.isArray(u.admin_roles) ? u.admin_roles[0] : u.admin_roles;
      const parsedBalance = typeof u.wallet_balance === "number"
        ? u.wallet_balance
        : parseFloat(u.wallet_balance || "0") || 0;

      let roleName = "ผู้ใช้งานทั่วไป";
      if (u.level === "admin") {
        roleName = roleObj?.name || (u.admin_role_id === "super_admin" ? "Super Admin" : "ผู้ดูแลระบบ");
      } else if (u.level === "staff") {
        roleName = roleObj?.name || "เจ้าหน้าที่ปฏิบัติการ";
      } else if (shopMap.has(u.id)) {
        roleName = "เกษตรกร / ร้านค้า";
      }

      return {
        id: u.id,
        username: u.username || `user_${u.id}`,
        email: u.email,
        first_name: u.first_name || (u.email ? u.email.split("@")[0] : `ผู้ใช้ #${u.id}`),
        last_name: u.last_name || "",
        phone: u.phone || "-",
        level: (u.level as AccountLevel) || "user",
        admin_role_id: u.admin_role_id || null,
        role_name: roleName,
        department: roleObj?.department || null,
        status: (u.status as AccountStatus) || "active",
        wallet_balance: parsedBalance,
        created_at: u.created_at ? new Date(u.created_at).toISOString().split("T")[0] : "2026-10-25",
        shop_name: shopMap.get(u.id) || null,
        avatar_url: u.avatar_url || null,
      };
    });

    return { data: liveUsers, error: null };
  } catch (err: any) {
    console.error("Unexpected error fetching platform users:", err);
    return { data: [], error: err.message || "Failed to load platform users" };
  }
}

export async function createPlatformUserAction(
  payload: NewUserPayload
): Promise<{ success: boolean; error: string | null }> {
  try {
    const validation = validateNewUserPayload(payload);
    if (!validation.valid) {
      return { success: false, error: validation.error || "ข้อมูลไม่ถูกต้อง" };
    }

    const adminClient = createAdminClient();
    const username = payload.username || payload.email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "_");
    let authUserId: string | null = null;

    // 1. If Service Role Key is configured, attempt Supabase GoTrue Auth creation
    if (hasServiceRoleKey()) {
      try {
        const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
          email: payload.email.trim(),
          password: payload.password,
          email_confirm: true,
          user_metadata: {
            username,
            first_name: payload.first_name.trim(),
            last_name: payload.last_name.trim(),
            phone: payload.phone || null,
          },
        });

        if (authError) {
          if (authError.message.includes("already been registered")) {
            return { success: false, error: "อีเมลนี้มีอยู่ในระบบแล้ว กรุณาใช้อีเมลอื่น" };
          }
          console.warn("[Hybrid User Provisioning] Auth API notice:", authError.message);
        } else {
          authUserId = authData.user?.id || null;
        }
      } catch (authErr: any) {
        console.warn("[Hybrid User Provisioning] Auth creation notice, falling back to public.users:", authErr?.message);
      }
    }

    // 2. Direct insertion/upsert into public.users (Hybrid Provisioning)
    const userUpdates: Record<string, any> = {
      email: payload.email.trim(),
      username,
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      phone: payload.phone || null,
      level: payload.level,
      admin_role_id: payload.level === "admin" ? payload.admin_role_id || "support_staff" : null,
      status: "active",
      updated_at: new Date().toISOString(),
    };

    if (authUserId) {
      userUpdates.auth_user_id = authUserId;
    }

    // Check if user with this username or email already exists in public.users
    const { data: existingUser } = await adminClient
      .from("users")
      .select("id, email, username")
      .or(`email.eq.${payload.email.trim()},username.eq.${username}`)
      .maybeSingle();

    let writeError = null;
    if (existingUser) {
      const { error } = await adminClient
        .from("users")
        .update(userUpdates)
        .eq("id", existingUser.id);
      writeError = error;
    } else {
      const { error } = await adminClient
        .from("users")
        .insert({
          ...userUpdates,
          wallet_balance: 0,
          created_at: new Date().toISOString(),
        });
      writeError = error;
    }

    if (writeError) {
      console.error("Public users mutation error:", writeError.message);
      return {
        success: false,
        error: `บันทึกข้อมูลผู้ใช้ลงตาราง users ไม่สำเร็จ: ${writeError.message}`,
      };
    }

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to create user" };
  }
}

export async function updateUserStatusAction(
  actorEmail: string,
  targetUserId: number,
  newStatus: AccountStatus
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    // 1. Fetch actor
    const { data: actor } = await supabase
      .from("users")
      .select("id, admin_role_id, level")
      .eq("email", actorEmail)
      .single();

    if (!actor) return { success: false, error: "ไม่พบบัญชีผู้สั่งการ" };

    // 2. Fetch target
    const { data: target } = await supabase
      .from("users")
      .select("id, admin_role_id, level")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "ไม่พบบัญชีเป้าหมาย" };

    // 3. If target is admin, enforce RBAC safeguards
    if (target.level === "admin") {
      const { count } = await supabase
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("admin_role_id", "super_admin")
        .eq("status", "active");

      const safeguard = canModifyAdmin(actor, target, count || 1, undefined, newStatus);
      if (!safeguard.allowed) {
        return { success: false, error: safeguard.reason || "ไม่สามารถดำเนินการได้" };
      }
    }

    const adminClient = createAdminClient();
    const { error: updateError } = await adminClient
      .from("users")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", targetUserId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update user status" };
  }
}

export async function updateUserRoleAction(
  actorEmail: string,
  targetUserId: number,
  newLevel: AccountLevel,
  newRoleId?: string | null
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    // 1. Fetch actor
    const { data: actor } = await supabase
      .from("users")
      .select("id, admin_role_id, level")
      .eq("email", actorEmail)
      .single();

    if (!actor || actor.admin_role_id !== "super_admin") {
      return { success: false, error: "เฉพาะ Super Admin เท่านั้นที่สามารถเปลี่ยนระดับบทบาทได้" };
    }

    // 2. Fetch target
    const { data: target } = await supabase
      .from("users")
      .select("id, admin_role_id, level")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "ไม่พบบัญชีเป้าหมาย" };

    // 3. Safeguard: prevent demoting the last super admin
    if (target.admin_role_id === "super_admin" && (newLevel !== "admin" || newRoleId !== "super_admin")) {
      const { count } = await supabase
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("admin_role_id", "super_admin")
        .eq("status", "active");

      if ((count || 1) <= 1) {
        return { success: false, error: "ไม่สามารถลดขั้น Super Admin คนสุดท้ายของระบบได้" };
      }
    }

    const adminClient = createAdminClient();
    const updates: Record<string, any> = {
      level: newLevel,
      admin_role_id: newLevel === "admin" ? newRoleId || "support_staff" : null,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await adminClient
      .from("users")
      .update(updates)
      .eq("id", targetUserId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update user role" };
  }
}

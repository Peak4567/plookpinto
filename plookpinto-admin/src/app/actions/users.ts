"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, getAdminDbClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import {
  type PlatformUserRecord,
  type NewUserPayload,
  type AccountStatus,
  type AccountLevel,
  validateNewUserPayload,
} from "@/lib/users/types";
import { canModifyAdmin } from "@/lib/rbac/permissions";

const BACKEND_BASE_URL = (
  process.env.PAYMENT_BACKEND_URL ||
  process.env.NEXT_PUBLIC_PAYMENT_API_URL?.replace(/\/api\/?$/, "") ||
  "http://127.0.0.1:8001"
).replace(/\/+$/, "");

export async function getPlatformUsers(): Promise<{
  data: PlatformUserRecord[];
  error: string | null;
}> {
  try {
    const supabase = await createClient();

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
      return { data: [], error: error.message };
    }

    const { data: dbShops } = await supabase
      .from("shops")
      .select("id, shop_name, user_id");

    const shopMap = new Map<number, string>();
    (dbShops || []).forEach((s) => {
      if (s.user_id && s.shop_name) {
        shopMap.set(s.user_id, s.shop_name);
      }
    });

    const liveUsers: PlatformUserRecord[] = (dbUsers || []).map((u: any) => {
      const roleObj = Array.isArray(u.admin_roles) ? u.admin_roles[0] : u.admin_roles;
      const parsedBalance =
        typeof u.wallet_balance === "number"
          ? u.wallet_balance
          : parseFloat(u.wallet_balance || "0") || 0;

      let roleName = "Customer";
      if (u.level === "admin") {
        roleName = roleObj?.name || (u.admin_role_id === "super_admin" ? "Super Admin" : "Admin");
      } else if (u.level === "staff") {
        roleName = roleObj?.name || "Operations Staff";
      } else if (shopMap.has(u.id)) {
        roleName = "Farmer / Seller";
      }

      return {
        id: u.id,
        username: u.username || `user_${u.id}`,
        email: u.email,
        first_name: u.first_name || (u.email ? u.email.split("@")[0] : `User #${u.id}`),
        last_name: u.last_name || "",
        phone: u.phone || "-",
        level: (u.level as AccountLevel) || "user",
        admin_role_id: u.admin_role_id || null,
        role_name: roleName,
        department: roleObj?.department || null,
        status: (u.status as AccountStatus) || "active",
        wallet_balance: parsedBalance,
        created_at: u.created_at ? new Date(u.created_at).toISOString().split("T")[0] : "-",
        shop_name: shopMap.get(u.id) || null,
        avatar_url: u.avatar_url || null,
      };
    });

    return { data: liveUsers, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load platform users" };
  }
}

export async function createPlatformUserAction(
  payload: NewUserPayload
): Promise<{ success: boolean; error: string | null }> {
  try {
    const validation = validateNewUserPayload(payload);
    if (!validation.valid) {
      return { success: false, error: validation.error || "Invalid user details" };
    }

    const db = await getAdminDbClient();
    const username =
      payload.username ||
      payload.email
        .split("@")[0]
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, "_");
    let authUserId: string | null = null;

    if (hasServiceRoleKey()) {
      const adminClient = createAdminClient();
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
        return { success: false, error: authError.message };
      }
      authUserId = authData.user?.id || null;
    } else {
      // Create a genuine login-capable Supabase Auth account via local backend /api/auth/register
      try {
        const res = await fetch(`${BACKEND_BASE_URL}/api/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username,
            email: payload.email.trim(),
            password: payload.password,
            accepted_terms_version: 1,
            accepted_privacy_version: 1,
          }),
          cache: "no-store",
        });
        const body = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
        } | null;
        if (!res.ok && body?.error) {
          return { success: false, error: body.error };
        }
      } catch {
        // Proceed with direct public.users upsert if backend is not reachable
      }
    }

    const userUpdates: Record<string, any> = {
      email: payload.email.trim().toLowerCase(),
      username,
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      phone: payload.phone || null,
      level: payload.level,
      admin_role_id: payload.level === "admin" ? payload.admin_role_id || "support_staff" : null,
      status: "active",
      updated_at: new Date().toISOString(),
    };
    if (authUserId) userUpdates.auth_user_id = authUserId;

    const { data: existingUser } = await db
      .from("users")
      .select("id")
      .or(`email.eq.${payload.email.trim().toLowerCase()},username.eq.${username}`)
      .maybeSingle();

    const writeRes = existingUser
      ? await db.from("users").update(userUpdates).eq("id", existingUser.id)
      : await db.from("users").insert({
          ...userUpdates,
          wallet_balance: 0,
          created_at: new Date().toISOString(),
        });

    if (writeRes.error) {
      return { success: false, error: `Failed to save user: ${writeRes.error.message}` };
    }

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create user" };
  }
}

export async function updateUserStatusAction(
  actorEmail: string,
  targetUserId: number,
  newStatus: AccountStatus
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();

    const { data: actor } = await db
      .from("users")
      .select("id, admin_role_id, level")
      .eq("email", actorEmail)
      .single();

    if (!actor) return { success: false, error: "Acting administrator not found" };

    const { data: target } = await db
      .from("users")
      .select("id, admin_role_id, level")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "Target user not found" };

    if (target.level === "admin") {
      const { count } = await db
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("admin_role_id", "super_admin")
        .eq("status", "active");

      const safeguard = canModifyAdmin(actor, target, count || 1, undefined, newStatus);
      if (!safeguard.allowed) {
        return { success: false, error: safeguard.reason || "Operation not permitted" };
      }
    }

    const { error: updateError } = await db
      .from("users")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", targetUserId);

    if (updateError) return { success: false, error: updateError.message };

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update user status" };
  }
}

export async function updateUserRoleAction(
  actorEmail: string,
  targetUserId: number,
  newLevel: AccountLevel,
  newRoleId?: string | null
): Promise<{ success: boolean; error: string | null }> {
  try {
    const db = await getAdminDbClient();

    const { data: actor } = await db
      .from("users")
      .select("id, admin_role_id, level")
      .eq("email", actorEmail)
      .single();

    if (!actor || actor.admin_role_id !== "super_admin") {
      return { success: false, error: "Only Super Admins can change account roles" };
    }

    const { data: target } = await db
      .from("users")
      .select("id, admin_role_id, level")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "Target user not found" };

    if (
      target.admin_role_id === "super_admin" &&
      (newLevel !== "admin" || newRoleId !== "super_admin")
    ) {
      const { count } = await db
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("admin_role_id", "super_admin")
        .eq("status", "active");

      if ((count || 1) <= 1) {
        return { success: false, error: "Cannot demote the last active Super Admin" };
      }
    }

    const updates: Record<string, any> = {
      level: newLevel,
      admin_role_id: newLevel === "admin" ? newRoleId || "support_staff" : null,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await db
      .from("users")
      .update(updates)
      .eq("id", targetUserId);

    if (updateError) return { success: false, error: updateError.message };

    revalidatePath("/users");
    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update user role" };
  }
}

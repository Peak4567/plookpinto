"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  type ModulePermission,
  type AdminUser,
  canModifyAdmin,
  PLATFORM_MODULES,
} from "@/lib/rbac/permissions";

export async function getAdminUsers(): Promise<{ data: AdminUser[]; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("users")
      .select(`
        id,
        username,
        email,
        first_name,
        last_name,
        level,
        admin_role_id,
        status,
        updated_at,
        created_at,
        admin_roles:admin_role_id (
          name,
          department
        )
      `)
      .eq("level", "admin")
      .order("id", { ascending: true });

    if (error) {
      return { data: [], error: error.message };
    }

    const admins: AdminUser[] = (data || []).map((u: any) => {
      const roleObj = Array.isArray(u.admin_roles) ? u.admin_roles[0] : u.admin_roles;
      return {
        id: u.id,
        username: u.username,
        email: u.email,
        first_name: u.first_name || "",
        last_name: u.last_name || "",
        level: u.level,
        admin_role_id: u.admin_role_id || "support_staff",
        status: u.status || "active",
        department: roleObj?.department || "Operations",
        role_name: roleObj?.name || u.admin_role_id || "Staff",
        last_login: u.updated_at
          ? new Date(u.updated_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "Active",
      };
    });

    return { data: admins, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || "Failed to load admin users" };
  }
}

export async function getRolePermissions(
  roleId: string
): Promise<{ data: Record<string, ModulePermission>; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("admin_role_permissions")
      .select("module_key, can_read, can_write, can_approve, can_delete")
      .eq("role_id", roleId);

    if (error) {
      return { data: {}, error: error.message };
    }

    const permsMap: Record<string, ModulePermission> = {};
    PLATFORM_MODULES.forEach((m) => {
      permsMap[m.key] = {
        can_read: false,
        can_write: false,
        can_approve: false,
        can_delete: false,
      };
    });

    (data || []).forEach((row) => {
      permsMap[row.module_key] = {
        can_read: Boolean(row.can_read),
        can_write: Boolean(row.can_write),
        can_approve: Boolean(row.can_approve),
        can_delete: Boolean(row.can_delete),
      };
    });

    return { data: permsMap, error: null };
  } catch (err: any) {
    return { data: {}, error: err?.message || "Failed to load role permissions" };
  }
}

export async function saveRolePermissions(
  roleId: string,
  permissions: Record<string, ModulePermission>
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    const rowsToUpsert = Object.entries(permissions).map(([moduleKey, perm]) => ({
      role_id: roleId,
      module_key: moduleKey,
      can_read: perm.can_read,
      can_write: perm.can_write,
      can_approve: perm.can_approve,
      can_delete: perm.can_delete,
    }));

    const { error } = await supabase
      .from("admin_role_permissions")
      .upsert(rowsToUpsert, { onConflict: "role_id,module_key" });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save permissions" };
  }
}

export async function updateAdminStatus(
  actorEmail: string,
  targetUserId: number,
  newStatus: "active" | "suspended"
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data: actor } = await supabase
      .from("users")
      .select("id, admin_role_id")
      .eq("email", actorEmail)
      .single();

    if (!actor) return { success: false, error: "Acting administrator not found" };

    const { data: target } = await supabase
      .from("users")
      .select("id, admin_role_id")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "Target user not found" };

    const { count } = await supabase
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("admin_role_id", "super_admin")
      .eq("status", "active");

    const safeguard = canModifyAdmin(actor, target, count || 1, undefined, newStatus);
    if (!safeguard.allowed) {
      return { success: false, error: safeguard.reason || "Operation not permitted" };
    }

    const { error: updateError } = await supabase
      .from("users")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", targetUserId);

    if (updateError) return { success: false, error: updateError.message };

    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update status" };
  }
}

export async function updateAdminRole(
  actorEmail: string,
  targetUserId: number,
  newRoleId: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = await createClient();

    const { data: actor } = await supabase
      .from("users")
      .select("id, admin_role_id")
      .eq("email", actorEmail)
      .single();

    if (!actor) return { success: false, error: "Acting administrator not found" };

    const { data: target } = await supabase
      .from("users")
      .select("id, admin_role_id")
      .eq("id", targetUserId)
      .single();

    if (!target) return { success: false, error: "Target user not found" };

    const { count } = await supabase
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("admin_role_id", "super_admin")
      .eq("status", "active");

    const safeguard = canModifyAdmin(actor, target, count || 1, newRoleId, undefined);
    if (!safeguard.allowed) {
      return { success: false, error: safeguard.reason || "Operation not permitted" };
    }

    const { error: updateError } = await supabase
      .from("users")
      .update({ admin_role_id: newRoleId, updated_at: new Date().toISOString() })
      .eq("id", targetUserId);

    if (updateError) return { success: false, error: updateError.message };

    revalidatePath("/settings");
    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update role" };
  }
}

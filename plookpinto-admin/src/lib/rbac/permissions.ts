export type AdminRoleId = "super_admin" | "audit_manager" | "finance" | "support_staff";

export type ModuleKey =
  | "dashboard"
  | "products"
  | "stores"
  | "store_audit"
  | "finance"
  | "reviews_ai"
  | "chat"
  | "slips"
  | "admins"
  | "issues"
  | "kri";

export interface ModulePermission {
  can_read: boolean;
  can_write: boolean;
  can_approve: boolean;
  can_delete: boolean;
}

export type PermissionAction = keyof ModulePermission;

export interface ModuleDefinition {
  key: ModuleKey;
  number: number;
  label: string;
}

export const PLATFORM_MODULES: ModuleDefinition[] = [
  { key: "dashboard", number: 1, label: "1. Overview Dashboard" },
  { key: "stores", number: 2, label: "2. Stores & Promotions" },
  { key: "products", number: 3, label: "3. Produce Catalog & CMS" },
  { key: "store_audit", number: 4, label: "4. Shop Review & Audits" },
  { key: "finance", number: 5, label: "5. Finance & Payouts" },
  { key: "reviews_ai", number: 6, label: "6. Reviews & AI Assistant" },
  { key: "chat", number: 7, label: "7. Store Chat" },
  { key: "slips", number: 8, label: "8. Payment Slips & Wallet" },
  { key: "admins", number: 9, label: "9. Admin Management" },
  { key: "issues", number: 10, label: "10. Issue Claims" },
  { key: "kri", number: 11, label: "11. KRI & Cold-Chain Rules" },
];

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  level: string;
  admin_role_id: AdminRoleId | string;
  status: "active" | "suspended" | string;
  department?: string;
  role_name?: string;
  last_login?: string;
}

export function hasModulePermission(
  permissionsMap: Record<string, ModulePermission>,
  module: ModuleKey,
  action: PermissionAction
): boolean {
  const perm = permissionsMap[module];
  if (!perm) return false;
  return Boolean(perm[action]);
}

export function canModifyAdmin(
  actor: { id: number; admin_role_id: string },
  target: { id: number; admin_role_id: string },
  superAdminCount: number,
  targetNewRole?: string,
  targetNewStatus?: string
): { allowed: boolean; reason?: string } {
  if (actor.admin_role_id !== "super_admin") {
    return { allowed: false, reason: "Only Super Admins can manage administrator accounts." };
  }
  if (actor.id === target.id) {
    if (targetNewRole && targetNewRole !== "super_admin") {
      return { allowed: false, reason: "You cannot demote your own Super Admin role." };
    }
    if (targetNewStatus && targetNewStatus === "suspended") {
      return { allowed: false, reason: "You cannot suspend your own account." };
    }
  }
  if (target.admin_role_id === "super_admin") {
    const isDemoting = targetNewRole && targetNewRole !== "super_admin";
    const isSuspending = targetNewStatus && targetNewStatus === "suspended";
    if ((isDemoting || isSuspending) && superAdminCount <= 1) {
      return { allowed: false, reason: "Cannot demote or suspend the last active Super Admin." };
    }
  }
  return { allowed: true };
}

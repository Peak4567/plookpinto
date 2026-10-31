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
  { key: "dashboard", number: 1, label: "1. แดชบอร์ด" },
  { key: "stores", number: 2, label: "2. จัดการร้านค้า & โปรโมชัน" },
  { key: "products", number: 3, label: "3. Website CMS & ตั้งค่า" },
  { key: "store_audit", number: 4, label: "4. ตรวจรับรองร้านค้า" },
  { key: "finance", number: 5, label: "5. การเงิน & ขนส่ง" },
  { key: "reviews_ai", number: 6, label: "6. รีวิว & AI Assistant" },
  { key: "chat", number: 7, label: "7. ระบบแชท" },
  { key: "slips", number: 8, label: "8. ตรวจสลิป & เติมเงิน" },
  { key: "admins", number: 9, label: "9. จัดการแอดมิน" },
  { key: "issues", number: 10, label: "10. แชทแจ้งปัญหา" },
  { key: "kri", number: 11, label: "11. เกณฑ์ KRI & ขนส่ง" },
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

/**
 * Check if a permission map allows a specific action on a module
 */
export function hasModulePermission(
  permissionsMap: Record<string, ModulePermission>,
  module: ModuleKey,
  action: PermissionAction
): boolean {
  const perm = permissionsMap[module];
  if (!perm) return false;
  return Boolean(perm[action]);
}

/**
 * Safeguard against modifying self or demoting the last Super Admin
 */
export function canModifyAdmin(
  actor: { id: number; admin_role_id: string },
  target: { id: number; admin_role_id: string },
  superAdminCount: number,
  targetNewRole?: string,
  targetNewStatus?: string
): { allowed: boolean; reason?: string } {
  // Super Admin authority check
  if (actor.admin_role_id !== "super_admin") {
    return { allowed: false, reason: "มีเพียง Super Admin เท่านั้นที่สามารถจัดการผู้ดูแลระบบได้" };
  }

  // Self modification safeguard
  if (actor.id === target.id) {
    if (targetNewRole && targetNewRole !== "super_admin") {
      return { allowed: false, reason: "ไม่สามารถลดสิทธิ์บัญชีของตนเองได้" };
    }
    if (targetNewStatus && targetNewStatus === "suspended") {
      return { allowed: false, reason: "ไม่สามารถระงับการใช้งานบัญชีของตนเองได้" };
    }
  }

  // Last Super Admin protection
  if (target.admin_role_id === "super_admin") {
    const isDemoting = targetNewRole && targetNewRole !== "super_admin";
    const isSuspending = targetNewStatus && targetNewStatus === "suspended";

    if ((isDemoting || isSuspending) && superAdminCount <= 1) {
      return { allowed: false, reason: "ไม่สามารถปลดหรือระงับ Super Admin คนสุดท้ายของระบบได้" };
    }
  }

  return { allowed: true };
}

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { 
  hasModulePermission, 
  canModifyAdmin, 
  PLATFORM_MODULES,
  type ModulePermission 
} from "../lib/rbac/permissions.ts";

describe("Granular Matrix RBAC Logic", () => {
  it("verifies all 11 modules are registered", () => {
    assert.equal(PLATFORM_MODULES.length, 11);
    const keys = PLATFORM_MODULES.map(m => m.key);
    assert.ok(keys.includes("dashboard"));
    assert.ok(keys.includes("stores"));
    assert.ok(keys.includes("products"));
    assert.ok(keys.includes("store_audit"));
    assert.ok(keys.includes("finance"));
    assert.ok(keys.includes("reviews_ai"));
    assert.ok(keys.includes("chat"));
    assert.ok(keys.includes("slips"));
    assert.ok(keys.includes("admins"));
    assert.ok(keys.includes("issues"));
    assert.ok(keys.includes("kri"));
  });

  it("checks module permissions correctly", () => {
    const auditPerms: Record<string, ModulePermission> = {
      store_audit: { can_read: true, can_write: true, can_approve: true, can_delete: true },
      finance: { can_read: true, can_write: false, can_approve: false, can_delete: false },
      admins: { can_read: false, can_write: false, can_approve: false, can_delete: false },
    };

    assert.equal(hasModulePermission(auditPerms, "store_audit", "can_approve"), true);
    assert.equal(hasModulePermission(auditPerms, "finance", "can_write"), false);
    assert.equal(hasModulePermission(auditPerms, "finance", "can_read"), true);
    assert.equal(hasModulePermission(auditPerms, "admins", "can_read"), false);
    assert.equal(hasModulePermission(auditPerms, "dashboard", "can_read"), false);
  });

  describe("Admin Modification Safeguards", () => {
    const superAdmin1 = { id: 1, admin_role_id: "super_admin" };
    const superAdmin2 = { id: 2, admin_role_id: "super_admin" };
    const financeStaff = { id: 3, admin_role_id: "finance" };

    it("rejects non-super-admin actors from modifying admins", () => {
      const res = canModifyAdmin(financeStaff, superAdmin1, 1, undefined, "suspended");
      assert.equal(res.allowed, false);
      assert.match(res.reason!, /Super Admin/);
    });

    it("blocks super admin from suspending self", () => {
      const res = canModifyAdmin(superAdmin1, superAdmin1, 1, undefined, "suspended");
      assert.equal(res.allowed, false);
      assert.match(res.reason!, /ระงับการใช้งานบัญชีของตนเอง/);
    });

    it("blocks super admin from demoting self", () => {
      const res = canModifyAdmin(superAdmin1, superAdmin1, 1, "finance", undefined);
      assert.equal(res.allowed, false);
      assert.match(res.reason!, /ลดสิทธิ์บัญชีของตนเอง/);
    });

    it("blocks demoting the last super admin", () => {
      const res = canModifyAdmin(superAdmin1, superAdmin2, 1, "finance", undefined);
      assert.equal(res.allowed, false);
      assert.match(res.reason!, /คนสุดท้าย/);
    });

    it("blocks suspending the last super admin", () => {
      const res = canModifyAdmin(superAdmin1, superAdmin2, 1, undefined, "suspended");
      assert.equal(res.allowed, false);
      assert.match(res.reason!, /คนสุดท้าย/);
    });

    it("allows demoting or modifying a super admin when multiple super admins exist", () => {
      const res = canModifyAdmin(superAdmin1, superAdmin2, 2, "finance", undefined);
      assert.equal(res.allowed, true);
    });

    it("allows modifying normal staff roles and status", () => {
      const resRole = canModifyAdmin(superAdmin1, financeStaff, 1, "support_staff", undefined);
      assert.equal(resRole.allowed, true);

      const resStatus = canModifyAdmin(superAdmin1, financeStaff, 1, undefined, "suspended");
      assert.equal(resStatus.allowed, true);
    });
  });
});

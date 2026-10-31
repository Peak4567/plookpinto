import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type PlatformUserRecord,
  filterPlatformUsers,
  validateNewUserPayload,
} from "../lib/users/types.ts";

const SAMPLE_USERS: PlatformUserRecord[] = [
  {
    id: 1,
    username: "plookpinto_admin",
    email: "plookpinto@admin.com",
    first_name: "PlookPinto",
    last_name: "Admin",
    phone: "081-234-5678",
    level: "admin",
    admin_role_id: "super_admin",
    role_name: "Super Admin",
    department: "ฝ่ายบริหาร",
    status: "active",
    wallet_balance: 50000,
    created_at: "2026-10-20",
    shop_name: null,
  },
  {
    id: 2,
    username: "somchai_farmer",
    email: "somchai@farm.co.th",
    first_name: "สมชาย",
    last_name: "ใจดี",
    phone: "089-999-8888",
    level: "user",
    admin_role_id: null,
    role_name: "เกษตรกร",
    department: null,
    status: "active",
    wallet_balance: 14200,
    created_at: "2026-10-22",
    shop_name: "สวนส้มสายน้ำผึ้ง",
  },
  {
    id: 3,
    username: "kitti_support",
    email: "kitti@pinto.co.th",
    first_name: "กิตติ",
    last_name: "พรหมมา",
    phone: "086-555-4321",
    level: "staff",
    admin_role_id: "support_staff",
    role_name: "Support Staff",
    department: "ศูนย์บริการลูกค้า",
    status: "suspended",
    wallet_balance: 0,
    created_at: "2026-10-23",
    shop_name: null,
  },
  {
    id: 4,
    username: "wawa_buyer",
    email: "wawa@buyer.com",
    first_name: "วาวา",
    last_name: "รักสุขภาพ",
    phone: "092-111-2233",
    level: "user",
    admin_role_id: null,
    role_name: "ผู้ซื้อทั่วไป",
    department: null,
    status: "active",
    wallet_balance: 850,
    created_at: "2026-10-24",
    shop_name: null,
  },
];

describe("Platform User Management Logic", () => {
  it("filters users by query matching name, email, phone, or username", () => {
    const byName = filterPlatformUsers(SAMPLE_USERS, { query: "สมชาย" });
    assert.equal(byName.length, 1);
    assert.equal(byName[0].first_name, "สมชาย");

    const byEmail = filterPlatformUsers(SAMPLE_USERS, { query: "kitti@pinto" });
    assert.equal(byEmail.length, 1);
    assert.equal(byEmail[0].username, "kitti_support");

    const byPhone = filterPlatformUsers(SAMPLE_USERS, { query: "092-111" });
    assert.equal(byPhone.length, 1);
    assert.equal(byPhone[0].username, "wawa_buyer");
  });

  it("filters users by tab category (all, users, admins_staff)", () => {
    const allUsers = filterPlatformUsers(SAMPLE_USERS, { tab: "all" });
    assert.equal(allUsers.length, 4);

    const normalUsers = filterPlatformUsers(SAMPLE_USERS, { tab: "users" });
    assert.equal(normalUsers.length, 2);
    assert.ok(normalUsers.every((u) => u.level === "user"));

    const teamStaff = filterPlatformUsers(SAMPLE_USERS, { tab: "admins_staff" });
    assert.equal(teamStaff.length, 2);
    assert.ok(teamStaff.every((u) => u.level === "admin" || u.level === "staff"));
  });

  it("filters users by status (active vs suspended)", () => {
    const activeOnly = filterPlatformUsers(SAMPLE_USERS, { status: "active" });
    assert.equal(activeOnly.length, 3);

    const suspendedOnly = filterPlatformUsers(SAMPLE_USERS, { status: "suspended" });
    assert.equal(suspendedOnly.length, 1);
    assert.equal(suspendedOnly[0].username, "kitti_support");
  });

  it("validates new user creation payload correctly", () => {
    // Missing email
    const emptyEmail = validateNewUserPayload({
      email: "",
      password: "password123",
      first_name: "Test",
      last_name: "User",
      level: "user",
    });
    assert.equal(emptyEmail.valid, false);
    assert.ok(emptyEmail.error?.includes("อีเมล"));

    // Short password
    const shortPass = validateNewUserPayload({
      email: "test@domain.com",
      password: "123",
      first_name: "Test",
      last_name: "User",
      level: "user",
    });
    assert.equal(shortPass.valid, false);
    assert.ok(shortPass.error?.includes("6 ตัวอักษร"));

    // Valid payload
    const valid = validateNewUserPayload({
      email: "valid@user.com",
      password: "securePassword123",
      first_name: "กฤษณะ",
      last_name: "เจริญสุข",
      level: "staff",
      admin_role_id: "support_staff",
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.error, undefined);
  });

  it("handles empty database state gracefully", () => {
    const emptyResult = filterPlatformUsers([], { tab: "all", query: "test" });
    assert.equal(emptyResult.length, 0);
  });
});


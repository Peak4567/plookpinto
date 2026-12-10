export type AccountLevel = "admin" | "staff" | "user";
export type AccountStatus = "active" | "suspended";

export interface PlatformUserRecord {
  id: number;
  username: string;
  email: string | null;
  first_name: string;
  last_name: string;
  phone: string | null;
  level: AccountLevel;
  admin_role_id: string | null;
  role_name?: string;
  department?: string | null;
  status: AccountStatus;
  wallet_balance: number;
  created_at: string;
  shop_name?: string | null;
  avatar_url?: string | null;
}

export type UserTabFilter = "all" | "users" | "admins_staff";

export interface UserFilterCriteria {
  query?: string;
  tab?: UserTabFilter;
  status?: "all" | AccountStatus;
  level?: "all" | AccountLevel;
}

export interface NewUserPayload {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone?: string;
  username?: string;
  level: AccountLevel;
  admin_role_id?: string | null;
}

export function filterPlatformUsers(
  users: PlatformUserRecord[],
  criteria: UserFilterCriteria
): PlatformUserRecord[] {
  return users.filter((u) => {
    if (criteria.tab === "users" && u.level !== "user") return false;
    if (criteria.tab === "admins_staff" && u.level !== "admin" && u.level !== "staff") return false;
    if (criteria.status && criteria.status !== "all" && u.status !== criteria.status) return false;
    if (criteria.level && criteria.level !== "all" && u.level !== criteria.level) return false;
    if (criteria.query && criteria.query.trim()) {
      const q = criteria.query.trim().toLowerCase();
      const fullName = `${u.first_name} ${u.last_name}`.toLowerCase();
      const email = (u.email || "").toLowerCase();
      const username = (u.username || "").toLowerCase();
      const phone = (u.phone || "").toLowerCase();
      const shop = (u.shop_name || "").toLowerCase();
      return (
        fullName.includes(q) ||
        email.includes(q) ||
        username.includes(q) ||
        phone.includes(q) ||
        shop.includes(q)
      );
    }
    return true;
  });
}

export function validateNewUserPayload(
  payload: Partial<NewUserPayload>
): { valid: boolean; error?: string } {
  if (!payload.email || !payload.email.trim()) {
    return { valid: false, error: "Please enter an email address." };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(payload.email.trim())) {
    return { valid: false, error: "Invalid email address format." };
  }
  if (!payload.password || payload.password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
  }
  if (!payload.first_name || !payload.first_name.trim()) {
    return { valid: false, error: "Please enter a first name." };
  }
  if (!payload.last_name || !payload.last_name.trim()) {
    return { valid: false, error: "Please enter a last name." };
  }
  if (!payload.level) {
    return { valid: false, error: "Please select an account level." };
  }
  return { valid: true };
}

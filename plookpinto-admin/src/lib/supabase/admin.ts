import { createClient as createSupabaseClient } from "@supabase/supabase-js";

export function hasServiceRoleKey(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ppuuyzsyroexgoluabon.supabase.co";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NODE_ENV !== "test") {
    console.warn(
      "[Supabase Admin] Warning: SUPABASE_SERVICE_ROLE_KEY is not configured in .env.local. " +
      "Privileged operations requiring administrative bypass (e.g., auth.admin.createUser) will fail or fall back to anon permissions."
    );
  }

  return createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}


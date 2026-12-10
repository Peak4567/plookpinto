import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "./server";

export function hasServiceRoleKey(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function createAdminClient() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ppuuyzsyroexgoluabon.supabase.co";
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";

  return createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Preferred DB client for Pinto Agri-Hub Server Actions:
 * Uses the Service Role client when configured, otherwise uses the authenticated
 * admin user's Supabase SSR session so RLS admin policies work seamlessly.
 */
export async function getAdminDbClient() {
  if (hasServiceRoleKey()) {
    return createAdminClient();
  }
  return await createClient();
}

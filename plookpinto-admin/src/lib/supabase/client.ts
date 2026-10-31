import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ppuuyzsyroexgoluabon.supabase.co";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q";

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}

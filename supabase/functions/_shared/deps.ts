// _shared/deps.ts
// Owner: BE-1
//
// จุดเดียวที่ import supabase-js เพื่อให้ทุกฟังก์ชัน/โมดูลใช้เวอร์ชันเดียวกัน
// (pin เวอร์ชันไว้ที่นี่ที่เดียว ถ้าต้องอัปเกรดแก้ที่นี่พอ)

export { createClient } from "npm:@supabase/supabase-js@2.45.4";
export type {
  SupabaseClient,
  User,
  Session,
} from "npm:@supabase/supabase-js@2.45.4";

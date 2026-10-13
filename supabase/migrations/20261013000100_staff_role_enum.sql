-- ============================================================================
-- Migration: staff_role_enum (V3, M1)
-- Package: BE-1 (Foundation V3)
-- วันที่: 2026-10-13
--
-- เพิ่มค่า 'staff' ให้ enum public.user_level (บทบาทเจ้าหน้าที่หน้างาน)
--
-- !!! ไฟล์นี้ต้องรันโดดเดี่ยว (ALONE) และ commit ก่อนไฟล์ V3 ลำดับถัดไป !!!
--   - ALTER TYPE ... ADD VALUE ใช้ไม่ได้ในทรานแซกชันเดียวกับคำสั่งที่ใช้ค่าใหม่
--     (PostgreSQL จะคืน error "unsafe use of new value")
--   - จึงไม่มี begin/commit และไม่มีคำสั่งอื่นในไฟล์นี้
--   - วิธีรันบน Supabase SQL Editor: วางไฟล์นี้ → Run → จากนั้นค่อยรัน M2–M12
--   - ตรวจผล: select enum_range(null::public.user_level);  (ต้องเห็น 'staff')
--
-- Idempotent: "add value if not exists" รันซ้ำได้
-- ============================================================================

alter type public.user_level add value if not exists 'staff';

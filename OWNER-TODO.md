# งานที่เจ้าของโปรเจกต์ต้องทำเอง (PlookPinto)

> อัปเดต 20 ต.ค. 2026 · รวมทุกอย่างที่ **แก้ด้วยโค้ดไม่ได้** (ต้องใช้สิทธิ์ Supabase / GitHub / EAS / มือถือจริง)
> โค้ดฝั่งที่แก้ได้ทำเสร็จแล้ว ดูรายละเอียดใน `docs/HANDOFF-2026-10-20.md` และ `docs/CLAUDE-BLOCKERS-2026-10-20.md`

เรียงตามลำดับที่ควรทำ ✅ = ทำแล้ว

---

## 1. 🔴 ความปลอดภัย (ทำก่อนอย่างอื่น)

- [ ] **เปลี่ยนรหัสผ่านฐานข้อมูล** — Supabase Dashboard → Project Settings → Database → Reset database password
  รหัสเดิมหลุดอยู่ในประวัติ git (`plookpinto-backend/.env`, `.env.example` และ `server.tsx` ของ main เวอร์ชันเก่า)
  แล้วแก้ค่าใน `plookpinto-backend/.env` ในเครื่องให้ตรง (ไฟล์นี้ไม่ขึ้น git แล้ว)
- [ ] **ยกเลิก secret key ที่หลุด** — Supabase Dashboard → Project Settings → API Keys → ลบ/หมุน `sb_secret_…` ตัวที่ถูกฝังไว้ใน APK (`download/plookpinto.apk` ของ main เวอร์ชันเก่า) แล้วออกใหม่
  secret key ใช้ได้ที่ payment server เท่านั้น **ห้ามใส่ในแอป** (แอปใช้แค่ publishable key)
- [ ] ลบไฟล์ APK ที่ฝัง secret key ออกจาก Google Drive / ที่แชร์ไว้ (ลิงก์ที่อยู่ใน `system_settings.android_store_url` ตอนนี้)
- [x] ตั้ง repo เป็น Private ✅

## 2. 🔴 แก้ค่าในฐานข้อมูล — ต้นเหตุหน้าต่าง "มีแอปเวอร์ชันใหม่" เด้งทุกครั้ง

ค่าปัจจุบันบนฐานจริง: `latest_version = 1.1.0`, `min_supported_version = 1.0.0`, `android_store_url = ลิงก์ Google Drive`
แต่แอปที่ build ออกไปเป็น `1.0.0` และไฟล์ใน Drive ก็เป็นเวอร์ชันเดิม → กดอัปเดตแล้วก็ยังเป็น 1.0.0 หน้าต่างจึงไม่หาย

ตั้ง `latest_version` ให้ **เท่ากับเวอร์ชันที่ปล่อยจริงล่าสุด** และใช้ลิงก์ Play Store (SQL Editor):

```sql
update public.system_settings
   set latest_version = '1.0.0',          -- เวอร์ชันที่ปล่อยจริงล่าสุด (ตรงกับ app.json "version")
       min_supported_version = '1.0.0',
       android_store_url = 'https://play.google.com/store/apps/details?id=com.peak.plookpinto',
       update_message = null
 where id = 1;
```

กติกาต่อไป: **เพิ่ม `latest_version` หลังจากแอปเวอร์ชันนั้นขึ้นสโตร์แล้วเท่านั้น** และเพิ่ม `min_supported_version` เฉพาะตอนต้องบังคับอัปเดตจริง (ผู้ใช้ที่ต่ำกว่าจะใช้แอปไม่ได้)

> ฝั่งโค้ดแก้แล้วด้วย (branch `fix/post-merge-hardening`): แจ้งเวอร์ชันเดิมซ้ำไม่เกินทุก 3 วัน ไม่ว่าผู้ใช้กดปุ่มไหน, อ่านเวอร์ชันแบบ `beta-v.1.0.0` ได้ (ก่อนหน้านี้ build แบบนี้เข้าข่ายถูกบล็อกให้อัปเดตตลอด), และไม่แสดงบนเว็บ

## 3. 🔴 รัน migration บนฐานข้อมูลจริง

ตรวจแล้ว (20 ต.ค.): ฐานจริง **ยังไม่ได้รัน migration ของระบบใหม่เลยสักไฟล์** → ตอนนี้แอปดูสินค้าได้ แต่ล็อกอินระบบใหม่ / สั่งซื้อ / จ่ายเงินยังใช้ไม่ได้

- [ ] **สำรองฐานข้อมูลก่อน** (Dashboard → Database → Backups)
- [ ] ทำตาม `AUTH-DEPLOY-STEPS.md` ตั้งแต่ขั้นที่ 2: รัน `supabase/migrations/*.sql` ทั้ง **28 ไฟล์** ตามลำดับชื่อ → deploy Edge Functions → ย้ายบัญชีผู้ใช้ → cutover (`supabase/cutover/20261017000900_auth_cutover_rls.sql` หลัง migration ครบเท่านั้น)
- [ ] ทดสอบในเครื่องก่อนทุกครั้ง: `node supabase/tests/pglite/run.mjs --second-pass --smoke --contract` ต้องได้ **283 TEST PASSED**
- หมายเหตุ: คอลัมน์ `gender`/`birth_date` แบบข้อความเก่าบนฐานจริง migration แปลงให้อัตโนมัติแล้ว ค่าที่อ่านไม่ออกจะกลายเป็นค่าว่าง

## 4. 🟠 Payment server + Edge Functions

- [ ] เช่า VPS ที่มี **IP คงที่** แล้วติดตั้ง payment server ตาม `docs/PAYMENT_SERVER_SETUP.md`
- [ ] คุยกับ KBank: ขอ API รับเงิน QR (Open API หรือ K-Payment Gateway) + Corporate Fund Transfer และถามเรื่องกฎหมาย/ใบอนุญาต ธปท. ที่โรงเรียนถือเงินแทนผู้ซื้อ
- [ ] ระหว่างรอ KBank ใช้ `PAYMENT_PROVIDER=mock` ทดลองได้ทั้งระบบ
- [ ] ตั้ง `THAILANDPOST_API_KEY` แล้ว `supabase functions deploy verify-shipment --no-verify-jwt`
- [ ] ตั้ง `EXPO_PUBLIC_PAYMENT_API_URL` ให้แอปชี้ไปที่ payment server

## 5. 🟠 Build แอป + OTA (EAS)

- [ ] `eas login` และ `eas init` แล้วแทน `REPLACE_WITH_EAS_PROJECT_ID` **2 จุด** ใน `plookpinto-frontend/app.json`
- [ ] Build: `eas build -p android --profile preview` (APK ทดสอบ) / `--profile production` (ขึ้น Play Store)
- [ ] ส่ง OTA: `eas update --channel production --message "..."` (ถึงเฉพาะ build ที่ `version` เดียวกัน; แก้ native/เพิ่มแพ็กเกจ native ต้องขึ้นเวอร์ชันและ build ใหม่)
- [ ] ใช้เวอร์ชันแบบตัวเลข `x.y.z` เท่านั้น (อย่าใช้ `beta-v.1.0.0`)

## 6. 🟠 ทดสอบบนมือถือจริง

- [ ] ติดตั้ง dev/preview build บน Android แล้วไล่ทุกหน้าที่เปลี่ยน: ธีมสีเขียว, หน้าแรก/ร้านค้า + หน้าต่างซื้อด่วน, ตะกร้า, หน้าจ่ายเงิน QR, หน้าบัญชี (ทางลัด 4 ปุ่ม + ตรวจสอบอัปเดต), แจ้งเตือน, แก้โปรไฟล์ (เพศ/วันเกิด/แนะนำตัว), เปลี่ยนเบอร์ (OTP), บัญชีธนาคาร, จุดรับสินค้า (Staff), การโอนเงิน (แอดมิน)
- บนเว็บตรวจหน้าตาไม่ได้ (NativeWind ไม่จัด layout บนเว็บ)

## 7. 🟡 GitHub และทีม

- [ ] Merge **PR #3** (`fix/post-merge-hardening`): https://github.com/Peak4567/plookpinto/pull/3
- [ ] ตั้ง branch protection ที่ `main` (Settings → Branches): บังคับ PR, ห้าม push ตรง (ถ้ายังอยากให้ตัวเอง push ได้ ให้ติ๊ก allow bypass ให้บัญชีตัวเอง)
- [ ] แจ้ง Peak / Jett ก่อนทำงานต่อ: `git fetch && git switch main && git reset --hard origin/main`, ทำงานบน branch แยก + ส่ง PR, ข้อความ commit บอกว่าแก้อะไร (ไม่ใช่ "UPDATE"), ห้าม commit `.env` / APK / `.idea`
- [ ] ตัดสินใจเรื่องค้าง: Wallet ไม่เอาแล้ว (ใช้ QR ธนาคาร + TrueMoney สแกน QR เดียวกัน), แท็บ "สิทธิประโยชน์" ในแจ้งเตือน, ราคาลด (`sale_price`), แกลเลอรีหลายรูป, แชทผู้ซื้อ↔ร้าน, ล็อกอิน Google/Facebook จริง, ส่วนลดโปรโมชันใครจ่าย (ตอนนี้โรงเรียนจ่ายส่วนต่าง)

## 8. 🟡 ก่อนเปิดใช้จริง (จาก `docs/DISCUSSION.md`)

- [ ] แทน MOU ทดสอบด้วยฉบับจริงก่อนเปิดให้ร้านสมัคร
- [ ] ตรวจค่าตั้งต้นการรับที่โรงเรียน / ค่าส่ง / วันปิดยอดอัตโนมัติในหน้าแอดมิน
- [ ] การแสดงหลักฐานสินค้าที่ประตู 7 (ยังอยู่ระหว่างหารือ)

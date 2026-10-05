# คู่มือฝั่งหลังบ้าน PlookPinto (สำหรับ Peak4567)

เอกสารนี้เขียนถึงเจ้าของบัญชี Supabase และ Expo (**Peak4567**) เพราะทีมที่กำลัง
พัฒนาแอปต่ออยู่ไม่มีสิทธิ์เข้าถึงบัญชีทั้งสองนี้ ทุกขั้นตอนด้านล่างต้องทำโดย
เจ้าของบัญชีเท่านั้น

---

## a. ภาพรวม

```
plookpinto-frontend (Expo app)  ──────────►  Supabase (Postgres + Auth + Storage)
        │                                          ▲
        │  ใช้ anon key เชื่อมตรง ไม่ผ่าน server    │
        ▼                                          │
plookpinto-backend (Express)  ✗ เลิกใช้แล้ว ไม่ต้องรัน ไม่ต้อง deploy
```

- แอปมือถือ (`plookpinto-frontend`) คุยกับ Supabase โดยตรงด้วย anon key ทุกหน้า
  ไม่มี backend server คั่นกลางแล้ว
- โฟลเดอร์ `plookpinto-backend` (Express) เป็นโค้ดเก่า **ไม่ได้ใช้งานจริง**
  ไม่ต้อง deploy หรือดูแลต่อ (แต่ยังมี `.env` และไฟล์ backup ฐานข้อมูลที่หลุด
  ขึ้น GitHub อยู่ — ดูข้อ HIGH ในหัวข้อ f.)
- สิ่งที่ทีมแอปเตรียมไว้แล้ว (ฝั่ง frontend): หน้าจอ "แจ้งเตือนอัปเดต" /
  "บล็อกเวอร์ชันเก่า" ที่จะอ่านคอลัมน์ 4 ตัวใหม่จากตาราง `system_settings`
  (ดูข้อ b.) และ (จากทีม frontend อีกชุดที่ทำงานคู่กัน) การตั้งค่า
  `expo-updates` / EAS ในโปรเจกต์
- สิ่งที่ "ค้างรอ Peak4567" คือ: (1) รัน migration ใน Supabase, (2) ตั้งค่า
  EAS/Expo ด้วยบัญชีเจ้าของ, (3) สร้างแอปใน Google Play Console แล้วอัปโหลด
  บิลด์แรก, (4) ตัดสินใจ/แก้ไขปัญหาด้านความปลอดภัยที่สรุปไว้ในข้อ f.

---

## b. ขั้นที่ 1 — Supabase: รัน migration คอลัมน์เวอร์ชันแอป

ไฟล์ migration อยู่ที่ `supabase/migrations/20261005000000_app_version_policy.sql`

**ขั้นตอน:**

1. เปิด Supabase Dashboard ของโปรเจกต์ `ppuuyzsyroexgoluabon` → เมนู
   **SQL Editor** → New query
2. เปิดไฟล์ `supabase/migrations/20261005000000_app_version_policy.sql`
   ในเครื่อง copy เนื้อหาทั้งหมด (ตั้งแต่ `begin;` ถึง `commit;` — ส่วนที่เป็น
   comment ตัวอย่าง/rollback ไม่ต้อง copy ไปรันตาม) วางใน SQL Editor แล้วกด
   **Run**
3. รันซ้ำได้โดยไม่มีปัญหา (มี `if not exists` / `drop constraint if exists`
   ครอบไว้ทุกจุด) ถ้ากด Run ซ้ำจะไม่ error
4. ตรวจสอบว่าคอลัมน์ถูกเพิ่มแล้ว รันคำสั่ง:
   ```sql
   select id, latest_version, min_supported_version, android_store_url,
          update_message
   from public.system_settings;
   ```
   ควรเห็น 1 แถว (id = 1) และคอลัมน์ใหม่ทั้ง 4 ตัวเป็น `null` — แบบนี้ถูกต้อง
   แล้ว (หมายความว่าแอปยังไม่แจ้งเตือน/บล็อกใครจนกว่าจะตั้งค่าเอง)
5. **ยังไม่ต้องตั้งค่าเวอร์ชันตอนนี้** จะตั้งค่าก็ต่อเมื่อปล่อยแอปเวอร์ชัน
   แรกที่มีระบบเช็คเวอร์ชันขึ้นสโตร์เรียบร้อยแล้วเท่านั้น (ดูหัวข้อ e.) ตัวอย่าง
   คำสั่งตั้งค่า (มีคอมเมนต์ไว้ในไฟล์ migration ด้วย):
   ```sql
   update public.system_settings
     set latest_version = '1.0.0',
         min_supported_version = '1.0.0'
   where id = 1;
   ```

**เรื่องสิทธิ์การอ่าน:** แอปอ่านตารางนี้ด้วย anon key (`select '*'`) อยู่แล้ว
และใช้งานได้ปัจจุบัน migration นี้ไม่ได้แก้ RLS ใด ๆ จึงไม่กระทบสิทธิ์การอ่านเดิม

---

## c. ขั้นที่ 2 — Expo / EAS (ต้องทำด้วยบัญชี Expo ของเจ้าของ)

1. ติดตั้ง EAS CLI (ครั้งเดียว):
   ```bash
   npm i -g eas-cli
   # หรือใช้ npx eas-cli ... ทุกคำสั่งโดยไม่ต้องติดตั้งแบบ global
   ```
2. ล็อกอินด้วยบัญชี Expo ของเจ้าของโปรเจกต์:
   ```bash
   eas login
   ```
3. เข้าไปที่โฟลเดอร์ `plookpinto-frontend` แล้วผูกโปรเจกต์กับบัญชีนี้:
   ```bash
   cd plookpinto-frontend
   eas init
   ```
   คำสั่งนี้จะเพิ่ม `extra.eas.projectId` ลงใน `app.json` ให้อัตโนมัติ
4. ตั้งค่า EAS Update (ใช้สำหรับส่งแพตช์ JS/asset แบบไม่ต้องขึ้นสโตร์ใหม่):
   ```bash
   eas update:configure
   ```
   คำสั่งนี้จะเพิ่ม `updates.url` ใน `app.json` และติดตั้ง `expo-updates`
   ให้อัตโนมัติ (ถ้ายังไม่มี)
5. เนื่องจากโฟลเดอร์ `android/` ของโปรเจกต์นี้ถูก commit ไว้ในซอร์สแล้ว
   (ไม่ใช่ sync อัตโนมัติจาก `app.json` เสมอ) หลังจากขั้นตอน 3–4 เปลี่ยนค่าใน
   `app.json`/`eas.json` ให้รันคำสั่งนี้เพื่อให้โฟลเดอร์ native sync ตาม แล้ว
   commit diff ที่เกิดขึ้น:
   ```bash
   npx expo prebuild --platform android --no-install
   git add android/
   git commit -m "sync android native project after eas init/update:configure"
   ```
6. สร้างบิลด์แรกสำหรับทดสอบและสำหรับขึ้นสโตร์:
   ```bash
   eas build -p android --profile preview      # ได้ไฟล์ .apk แจกทีมทดสอบ
   eas build -p android --profile production    # ได้ไฟล์ .aab สำหรับอัปโหลด Play Store
   ```
   (`eas.json` เตรียมไว้แล้ว **ไม่ต้องรัน `eas build:configure`** ซ้ำ)
7. Keystore (กุญแจเซ็นแอป Android) ถูกจัดการให้อัตโนมัติโดย EAS ตั้งแต่บิลด์
   แรก **สำคัญมาก: ต้องโหลดไฟล์สำรองเก็บไว้เอง** ด้วยคำสั่ง:
   ```bash
   eas credentials
   ```
   แล้วเลือก Android → Keystore → Download เก็บไฟล์นี้ไว้ในที่ปลอดภัย
   (ถ้าหายและไม่มีสำรอง จะไม่สามารถอัปเดตแอปตัวเดิมบน Play Store ได้อีก
   ต้องขอ Google ช่วยย้าย track ซึ่งยุ่งยากมาก)

### ค่าที่เตรียมไว้ในแอปแล้ว (ไม่ต้องตั้งเอง)

| ไฟล์ | ค่า | ความหมาย |
|---|---|---|
| `package.json` | `expo-updates ~56.0.28`, `expo-application ~56.0.3` | ไลบรารี OTA และอ่านเลขเวอร์ชันของแอปที่ติดตั้ง |
| `app.json` | `"runtimeVersion": "1.0.0"` (ใส่เลขตรง ๆ) | OTA จะส่งไปเฉพาะเครื่องที่ runtimeVersion ตรงกัน — โปรเจกต์นี้มีโฟลเดอร์ `android/` (bare workflow) จึง**ใช้ policy อัตโนมัติไม่ได้** ต้องแก้เลขเองทุกครั้งที่ออกเวอร์ชันผ่านสโตร์ ให้เท่ากับ `version` |
| `app.json` | `"updates": { "checkAutomatically": "ON_LOAD", "fallbackToCacheTimeout": 0 }` | เช็กอัปเดตตอนเปิดแอป โหลดเบื้องหลัง ใช้ครั้งถัดไป (แอปมีแถบ "มีอัปเดตใหม่ แตะเพื่อโหลดใหม่") |
| `app.json` | plugin `"expo-updates"` | — |
| `eas.json` | `cli.appVersionSource: "local"` | เลขเวอร์ชันอ่านจากไฟล์ในโปรเจกต์ (`app.json` + `android/app/build.gradle`) ไม่ใช้ตัวนับบนเซิร์ฟเวอร์ EAS |
| `eas.json` | profile `preview` → APK, channel `preview`, distribution `internal` | ไฟล์ทดสอบแจกทีม รับ OTA จาก channel `preview` |
| `eas.json` | profile `production` → AAB, channel `production`, `autoIncrement` | ไฟล์ขึ้น Play Store รับ OTA จาก channel `production`; `versionCode` เพิ่มเองทุกครั้งที่ build |
| `android/` | meta-data `EXPO_RUNTIME_VERSION` + string `expo_runtime_version = 1.0.0` | sync จาก `app.json` แล้วด้วย prebuild |

ตอนนี้ยังไม่มี `projectId` / `updates.url` ระบบ OTA จึง**ปิดอยู่** (แอปทำงานปกติ) จนกว่าจะทำขั้น 3–5 ข้างบน

> ⚠️ **ทุกครั้งที่เปลี่ยน `version` ใน `app.json`** ต้องแก้ `runtimeVersion` ให้เป็นเลขเดียวกัน แล้วรัน
> `npx expo prebuild --platform android --no-install` ก่อน build เสมอ เพราะโฟลเดอร์
> `android/` ถูก commit ไว้ EAS จะไม่ sync ให้เอง — ถ้าลืม `expo_runtime_version`
> ใน `android/` จะยังเป็นเลขเก่า และ OTA ของเวอร์ชันใหม่จะไปไม่ถึงเครื่อง (หรือไปผิดเครื่อง)

---

## d. ขั้นที่ 3 — Google Play Console

1. สร้าง/ใช้บัญชี Google Play Console (มีค่าธรรมเนียมแรกเข้าจาก Google ครั้งเดียว)
2. สร้างแอปใหม่ ใช้ package name **`com.peak.plookpinto`**
   (ค่านี้ตรงกับ `app.json` อยู่แล้ว — **เปลี่ยนไม่ได้ในอนาคต** ถ้าสร้างผิดต้อง
   สร้างแอปใหม่ทั้งหมดและเริ่มนับผู้ใช้/รีวิวใหม่)
3. อัปโหลดไฟล์ `.aab` จากขั้นที่ c.6 (`production` profile) เข้า track
   **Internal testing** ก่อน (ใช้ทดสอบกับทีมจำนวนน้อยแบบปิด ก่อนเปิด
   Production จริง)
4. กรอกข้อมูล Store listing (ชื่อแอป, คำอธิบาย, ไอคอน, สกรีนช็อต, นโยบาย
   ความเป็นส่วนตัว ฯลฯ) ตามที่ Play Console กำหนดก่อนจะปล่อย track ที่สูงกว่า
   internal testing ได้

> **ย้ำสำคัญที่สุด:** บิลด์แรกที่อัปโหลดขึ้นสโตร์ (แม้จะเป็นแค่ internal
> testing) **ต้องมี `expo-updates` และระบบเช็คเวอร์ชัน (ข้อ b.) ติดมาด้วย**
> ไม่ใช่ทีหลัง เพราะถ้าไม่มีตั้งแต่บิลด์แรก ผู้ใช้ที่โหลดบิลด์นั้นไปแล้วจะไม่มี
> ทางถูก "เข้าถึง" ได้อีกเลย (ไม่มีกลไกแจ้งอัปเดต ไม่มีกลไกรับ OTA update)
> ต้องรอให้เขาลบแอปแล้วโหลดใหม่เองเท่านั้น

---

## e. คู่มือออกเวอร์ชัน (Release Playbook)

### ตารางตัดสินใจ: จะออกแบบไหน

| การเปลี่ยนแปลง | วิธีออก |
|---|---|
| แก้บั๊ก/ปรับ UI/ข้อความ เฉพาะ JS หรือ asset (ไม่แตะโค้ด native, ไม่เพิ่ม library ใหม่ที่มี native module, ไม่เปลี่ยน permission) | ส่งแบบ OTA ด้วย `eas update`: <br>`eas update --channel production --message "อธิบายสิ่งที่แก้"` |
| เพิ่ม/ลบ permission, เพิ่ม native library, อัปเกรด Expo SDK, เปลี่ยนไอคอน/splash ที่ native ต้องใช้ | ต้องออกบิลด์ใหม่ขึ้นสโตร์: <br>1) bump `version` **และ** `runtimeVersion` ใน `app.json` และ `versionName` ใน `android/app/build.gradle` ให้เป็นเลขเดียวกัน (`versionCode` ให้ `autoIncrement` ของ profile production จัดการ) <br>1.1) `npx expo prebuild --platform android --no-install` แล้ว commit <br>2) `eas build -p android --profile production` <br>3) อัปโหลดเข้า Play Console <br>4) **หลังจากบิลด์นี้ปล่อยให้ผู้ใช้จริงแล้วเท่านั้น** ค่อยอัปเดต `latest_version` ในตาราง `system_settings` เป็นเลขเวอร์ชันนี้ |
| มีการเปลี่ยนสคีมาฐานข้อมูลแบบ breaking (ลบ/เปลี่ยนชื่อคอลัมน์ที่แอปเวอร์ชันเก่ายังใช้อยู่) หรือพบช่องโหว่ความปลอดภัยร้ายแรงที่บังคับให้ต้องอัปเดต | ทำตามขั้นข้างบน **และ** อัปเดต `min_supported_version` ด้วย (บังคับผู้ใช้เวอร์ชันเก่าอัปเดตก่อนใช้งานต่อ) |

### Rollback

- ถ้า OTA update (`eas update`) มีปัญหา: ย้อนกลับไปเวอร์ชันก่อนหน้าได้ด้วย
  ```bash
  eas update:rollback
  ```
  หรือ publish update รอบใหม่จากซอร์สโค้ดเวอร์ชันก่อนหน้าทับไปอีกที
- ถ้าบิลด์ใหม่ที่ขึ้นสโตร์มีปัญหา: ใน Play Console กด "Halt rollout" /
  ลด % rollout หรือกลับไปโปรโมต artifact เวอร์ชันก่อนหน้าใน track นั้น
  (Play ไม่มีปุ่ม rollback อัตโนมัติ ต้องอัปโหลด build เก่ากลับขึ้นไปใหม่
  ถ้าจำเป็น)

### หลักความเข้ากันได้แบบย้อนหลังสำหรับฐานข้อมูล (expand-then-contract)

- เพิ่มคอลัมน์ใหม่แบบ nullable ได้เสมอ (แอปเวอร์ชันเก่าจะมองไม่เห็น/ไม่สน
  คอลัมน์ใหม่ ไม่พัง)
- **ห้าม** rename หรือ drop คอลัมน์/ตารางที่แอปเวอร์ชันเก่ายังใช้อยู่ จนกว่า
  `min_supported_version` จะถูกเลื่อนขึ้นจนตัดเวอร์ชันเก่าเหล่านั้นออกไปหมด
  แล้วเท่านั้น
- ถ้าต้องเปลี่ยน behavior ของ RPC ที่มีผลกระทบ (เปลี่ยน signature/ผลลัพธ์)
  ให้สร้างฟังก์ชันใหม่แยกชื่อ เช่น `create_order_v2` แทนการแก้ของเดิมตรง ๆ
  แล้วให้แอปเวอร์ชันใหม่เรียกชื่อใหม่ ส่วนเวอร์ชันเก่ายังเรียกชื่อเดิมได้ต่อไป

### ช่วงเวอร์ชันที่แนะนำให้ดูแล (support window)

แนะนำดูแลแค่ 2 เวอร์ชันล่าสุด (เวอร์ชันปัจจุบัน + เวอร์ชันก่อนหน้า 1 เวอร์ชัน)
เวอร์ชันที่เก่ากว่านั้นให้ตั้ง `min_supported_version` บล็อกไปเลยแทนที่จะพยายาม
ดูแลให้ทำงานต่อ

---

## f. งานหลังบ้านที่ค้าง (จากการตรวจสอบ — ยังไม่ได้แก้ในรอบนี้)

> งานเหล่านี้ไม่ได้อยู่ใน scope ของรอบนี้ (เรื่อง version check) ต้องมีคน
> ไปทำที่ Supabase SQL Editor / RLS policy ต่างหาก สรุปไว้ให้ Peak4567 ตัดสินใจ
> ลำดับความสำคัญ

### CRITICAL

- **ไม่มีระบบยืนยันตัวตนจริง** — แอปใช้ login แบบ homemade (เรียก RPC
  `login_user`) ผ่าน anon key เท่านั้น ยืนยันแล้วว่า anon key อ่านตาราง
  `users`, `shops`, `products` ได้ตรง ๆ โดยไม่ผ่านการเช็คสิทธิ์ใด ๆ
  **แนวทางแก้:** ย้ายไปใช้ Supabase Auth จริง และเปิด RLS (Row Level
  Security) ควบคุมทุกตาราง
- **RPC `adjust_wallet_balance` เรียกได้จาก anon key** — ใครก็เติมเงินเข้า
  wallet ของใครก็ได้ **แนวทางแก้:** จำกัดให้เรียกได้เฉพาะ service role /
  ฟังก์ชันที่เช็คสิทธิ์แอดมินจริง และต้องมี payment gateway จริงรองรับการเติมเงิน
- **`forgot_password_reset` รีเซ็ตรหัสผ่านด้วย username อย่างเดียว แล้วส่ง
  รหัสผ่านใหม่กลับไปให้ client โดยตรง** — เท่ากับใครก็ยึดบัญชีคนอื่นได้ถ้ารู้
  username **แนวทางแก้:** เปลี่ยนเป็น flow ยืนยันทาง email/OTP
- **ไฟล์ `plookpinto-backend/.env` (credential ฐานข้อมูล) และไฟล์
  `plookpinto_db_backup_*.sql` (ข้อมูลผู้ใช้จริง) ถูก commit ขึ้น GitHub**
  **แนวทางแก้:** หมุนรหัสผ่านฐานข้อมูลใหม่ทันที และลบไฟล์เหล่านี้ออกจาก
  ประวัติ git (ไม่ใช่แค่ลบไฟล์ในปัจจุบัน ต้องลบจาก history ด้วย เช่นด้วย
  `git filter-repo`)

### HIGH

- **รูปบัตรประชาชน / เซลฟี่ / เอกสารลงทะเบียนเกษตรกร เก็บใน bucket
  `uploads` ที่เป็น public** **แนวทางแก้:** ย้ายไป private bucket แล้วใช้
  signed URL เวลาต้องแสดงรูป
- **ยกเลิกออเดอร์แล้วไม่คืนเงินผู้ซื้อ ไม่คืนสต๊อกสินค้า** **แนวทางแก้:**
  ทำ RPC `cancel_order` ที่คืนเงิน + คืนสต๊อกในทรานแซกชันเดียว

### MEDIUM

- `system_settings` เขียนได้จาก anon key (หน้าแอดมินพึ่งเช็คสิทธิ์แค่ฝั่ง
  client เท่านั้น ไม่ใช่การป้องกันจริง)
- ไม่มีคอลัมน์ `users.status` จึงยังแบน/ระงับผู้ใช้ไม่ได้
- ยังไม่มีตาราง categories/reviews จริง (หน้าจอที่เกี่ยวข้องตอนนี้เป็น mock
  data)
- การสร้างเลขออเดอร์ (ORD-xxxxx) อาจมี race condition ถ้า `create_order`
  ใช้วิธี count แล้ว +1 — ต้องไปตรวจโค้ด RPC จริงเพื่อยืนยัน และถ้าใช่ควร
  เปลี่ยนไปใช้ sequence/UUID แทน

> หมายเหตุ: ฝั่งแอปมีการเช็คสิทธิ์หน้าแอดมินและนับจำนวนแถวอยู่แล้วในหน้าจอ
> แต่นั่นเป็นแค่ UX ไม่ใช่การป้องกันความปลอดภัยจริง (เพราะ anon key ยังเรียก
> ตรงได้เสมอถ้ามีคนรู้ endpoint/คีย์)

---

## g. Checklist ก่อนเปิดใช้จริง

- [ ] รัน migration `20261005000000_app_version_policy.sql` บน Supabase แล้ว
- [ ] ยืนยันด้วย `select` ว่าคอลัมน์ใหม่ 4 ตัวมีอยู่ (ยังเป็น NULL ได้ ไม่ต้อง
      ตั้งค่าตอนนี้)
- [ ] `eas login` + `eas init` + `eas update:configure` เสร็จแล้ว, ตรวจ
      `app.json`/`eas.json` ว่าตรงกับที่ frontend agent ใส่ไว้
- [ ] รัน `expo prebuild` sync โฟลเดอร์ `android/` แล้ว commit diff
- [ ] ดาวน์โหลดและเก็บสำรอง Android keystore ไว้แล้ว (`eas credentials`)
- [ ] บิลด์ production แรก (มี expo-updates + ระบบเช็คเวอร์ชันแล้ว) อัปโหลด
      เข้า Google Play Console (internal testing) แล้ว
- [ ] ตั้งค่า `latest_version` / `min_supported_version` ใน
      `system_settings` **หลัง** บิลด์แรกถูกผู้ใช้โหลดไปแล้วเท่านั้น
- [ ] อ่านรายการ "งานหลังบ้านที่ค้าง" (ข้อ f.) แล้ว และตัดสินใจลำดับว่าจะแก้
      ข้อไหนก่อน (แนะนำ: CRITICAL ทั้งหมดควรแก้ก่อนเปิดให้ผู้ใช้จริงใช้งาน
      กว้างขึ้น)

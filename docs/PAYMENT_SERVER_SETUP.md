# คู่มือตั้งค่า Payment Server (plookpinto-backend)

## 1. คืออะไร
`plookpinto-backend` ทำหน้าที่เป็น **Payment Server**:
- สร้าง QR ชำระเงิน (Thai QR) เข้าบัญชีโรงเรียนผ่าน API ธนาคาร (หลัก: KBank)
- ยืนยันการชำระเงินอัตโนมัติ: webhook เป็นเพียง "ตัวบอกใบ้" ส่วนการยืนยันจริงต้องเรียก **inquiry** กับธนาคารเสมอ แล้วจึงเรียก `confirm_payment` ด้วยยอดที่ธนาคารรายงาน (ไม่เชื่อยอดจาก webhook)
- รัน worker: โอนเงินให้ร้านค้า/คืนเงินผู้ซื้อ (`payouts`) และตรวจ inquiry สุดท้ายก่อนหมดอายุ + เรียก `expire_payments()` ทุก 60 วินาที
- เชื่อม Postgres (Supabase) ด้วย `DATABASE_URL` และเรียกฟังก์ชัน SQL: `set_payment_qr, confirm_payment, expire_payments, claim_payouts, complete_payout`

## 2. โครงสร้างโค้ด
```
src/
  auth.ts             ตรวจ Supabase JWT + session 2FA (svc_session_user) สำหรับ endpoint ผู้ใช้
  db.ts               connection pool (ค่าเริ่มต้นจาก DATABASE_URL)
  app.ts / config.ts  สร้าง Express app, ตรวจ config ตอนเริ่ม
  __tests__/          node:test (รัน npm test)
src/payments/
  types.ts            interface CollectProvider / PayoutProvider
  registry.ts         เลือก provider จาก PAYMENT_PROVIDER / PAYOUT_PROVIDER
  providers/          kbank-openapi, kbank-kpgw, scb, krungsri, bbl, mock (+ generic.ts)
  payout-providers/   kbank-fund-transfer, manual-bulk, mock
  service.ts          สร้าง QR, inquiry + confirm, rate-limit
  routes.ts           /api/payments/*  (route อื่นทั้งหมดเป็น 404)
  worker.ts           payout worker + expiry job
```

## 3. VPS, Static IP, HTTPS
1. เช่า VPS (Ubuntu) ที่มี **Static IP** (ธนาคารต้องทำ IP allowlist)
2. ติดตั้ง Node.js 20+ แล้ว `npm install` ใน `plookpinto-backend`
3. รันด้วย process manager เช่น pm2: `pm2 start "npx tsx src/server.tsx" --name payment`
4. ใส่ reverse proxy + HTTPS (ใบรับรองที่ถูกต้อง ธนาคาร/แอปต้องใช้ HTTPS) ตัวอย่าง Caddy:
   ```
   pay.example.com {
     reverse_proxy 127.0.0.1:8001
   }
   ```
5. เปิดเฉพาะพอร์ต 80/443 ที่ firewall (พอร์ต 8001 ให้ฟังเฉพาะภายในหรือบล็อกจากภายนอก)
6. เก็บไฟล์ใบรับรอง/คีย์ไว้นอก git (เช่น `/etc/plookpinto/certs/`) สิทธิ์อ่านเฉพาะ user ที่รันแอป (`chmod 600`)
7. ฝั่งแอป Expo ตั้ง `EXPO_PUBLIC_PAYMENT_API_URL=https://pay.example.com/api`

## 4. ตั้งค่า env
คัดลอก `.env.example` เป็น `.env` แล้วแก้ค่า (ดูคำอธิบายในไฟล์) ตัวแปรสำคัญ:

| ตัวแปร | ความหมาย |
|---|---|
| `DATABASE_URL` | Supabase direct connection (role postgres) |
| `PUBLIC_BASE_URL` | URL สาธารณะ HTTPS ของเซิร์ฟเวอร์ |
| `PAYMENT_PROVIDER` | `kbank-openapi` / `kbank-kpgw` / `scb` / `krungsri` / `bbl` / `mock` |
| `PAYOUT_PROVIDER` | `kbank-fund-transfer` / `manual_bulk` / `mock` |
| `PAYMENT_WEBHOOK_TOKEN` | ความลับสุ่มต่อท้าย URL webhook (`?token=`) **บังคับ** ไม่มี = webhook ถูกปฏิเสธ (503) |
| `WEBHOOK_ALLOWED_IPS` | (ไม่บังคับ) IP/CIDR ของธนาคารที่อนุญาตให้เรียก webhook |
| `SUPABASE_URL` | URL โปรเจกต์ Supabase ใช้ตรวจ JWT ของผู้ใช้ (**บังคับใน production**) |
| `SUPABASE_JWT_SECRET` | (ไม่บังคับ) ใช้เฉพาะโปรเจกต์ที่ยังเซ็นด้วย legacy HS256 secret |
| `ALLOW_MOCK_PAY` | `true` เปิดปุ่มจำลองการจ่าย (ใช้ได้เฉพาะ `PAYMENT_PROVIDER=mock` และไม่ใช่ production) |
| `CORS_ORIGINS` | (ไม่บังคับ) origin ของเว็บที่เรียก API ได้ แอป Expo ไม่ต้องใช้ |
| `TRUST_PROXY` | ตั้งเป็นจำนวน hop (เช่น `1`) เมื่ออยู่หลัง Caddy บนเครื่องเดียวกัน เพื่อให้ IP จริงถูกใช้กับ `WEBHOOK_ALLOWED_IPS` |
| `DISABLE_WORKER` | `true` = ไม่เริ่ม worker |

เซิร์ฟเวอร์จะไม่เริ่มทำงานถ้า `NODE_ENV=production` แต่ขาด `SUPABASE_URL`, `PAYMENT_WEBHOOK_TOKEN` หรือ `PUBLIC_BASE_URL`, หรือถ้าตั้ง `ALLOW_MOCK_PAY=true` (ดู log `[config] error`)

**ฐานข้อมูล (Q7):** `DATABASE_URL` ยังเป็น role เจ้าของ (postgres) ซึ่ง bypass RLS เพราะต้องเรียกฟังก์ชัน service เช่น `confirm_payment`, `claim_payouts` การใช้ role นี้หมายความว่าโค้ดฝั่ง Express ต้องถูกควบคุมให้ดีเอง (ทุก endpoint ของผู้ใช้ตรวจ JWT และความเป็นเจ้าของก่อนเรียก SQL) แผนลด privilege ไปใช้ role `payment_server` แยก (ดู docs/AUTH-MIGRATION-DESIGN.md §E.4) ยังไม่ทำ

**การยืนยันตัวตนผู้ใช้:** endpoint ของผู้ใช้ทุกตัวต้องมี `Authorization: Bearer <access_token>` จาก Supabase Auth ระบบตรวจ JWT (JWKS หรือ HS256 secret) และตรวจ session ที่ผ่าน 2FA ด้วย SQL `svc_session_user` ทุกครั้ง `user_id` ใน body/query จะถูกละเว้น ตัวตนมาจาก token เท่านั้น

ห้ามนำ `.env` และไฟล์ใบรับรองขึ้น git ห้าม log secret/เลขบัญชีเต็ม (ระบบ log แสดงเลขบัญชีแค่ 4 ตัวท้าย)

## 5. Checklist ขอใช้งาน KBank
เลือกให้ได้ว่าโรงเรียน/มูลนิธิจะได้ผลิตภัณฑ์ใด (สอบถาม Relationship Manager):

**A. Open API "QR Payment" (`kbank-openapi`)**
- [ ] บัญชีนิติบุคคลสำหรับรับเงิน
- [ ] สมัคร API Portal (apiportal.kasikornbank.com) และสร้างแอปที่ติ๊ก QR Payment
- [ ] ได้ Consumer ID / Consumer Secret, Partner ID / Partner Secret, Merchant ID (+ Terminal ID)
- [ ] สร้างคู่คีย์ + ใบรับรอง X.509 ส่ง public cert ให้ KBank ติดตั้งใน Truststore (mTLS) → ตั้ง `KBANK_CERT_PATH`, `KBANK_KEY_PATH`, `KBANK_CA_PATH`
- [ ] แจ้ง **Static IP** ของ VPS เพื่อ allowlist
- [ ] ลงทะเบียน webhook URL: `PUBLIC_BASE_URL/api/payments/webhook/kbank-openapi?token=<PAYMENT_WEBHOOK_TOKEN>`
- [ ] ขอเอกสาร **Thai QR Inquiry API** (path/fields) → ตั้ง `KBANK_QR_INQUIRY_PATH` และ `KBANK_INQ_*` (ยังไม่ยืนยัน)
- [ ] ทดสอบ sandbox: `KBANK_SANDBOX=true` (ส่งหัว `x-test-mode`), ทดสอบ `https://openapi-test.kasikornbank.com/exercise/ssl`

**B. K-Payment Gateway (`kbank-kpgw`)**
- [ ] ใบสมัครร้านค้า K-Payment Gateway
- [ ] Public/Secret key (test และ prod), QR Merchant ID, Terminal ID, ผู้ใช้ Merchant Portal
- [ ] ให้ KBank ตั้งค่า "QR Notify URL" เป็น `PUBLIC_BASE_URL/api/payments/webhook/kbank-kpgw?token=...`
- [ ] ตั้ง `KPGW_SECRET_KEY`, `KPGW_BASE_URL`, `KPGW_INQUIRY_PATH` (ยังไม่ยืนยัน)
- [ ] ถามเรื่องรอบ settlement (อาจเป็น T+1) ว่าเงินพร้อมโอนต่อให้ร้านค้าเมื่อใด

**C. Corporate Fund Transfer (โอนออก, `kbank-fund-transfer`)**
- [ ] สัญญา Corporate ที่เปิด API โอนเงิน; Consumer ID/Secret ของแอปนี้
- [ ] ยืนยันว่าโอนไปธนาคารอื่นได้ / จำกัดวงเงินต่อรายการและต่อวัน / ค่าธรรมเนียม / อนุญาตโอนให้บุคคลที่สามจำนวนมาก
- [ ] นำ path, request body, response field, status มาใส่ `KBANK_FT_*` (ทั้งหมดยังไม่ยืนยัน)
- [ ] หากยังไม่ได้ ให้ใช้ `PAYOUT_PROVIDER=manual_bulk` ไปก่อน

**ทุกโปรเจกต์** ควรยืนยันกับธนาคาร/ที่ปรึกษากฎหมาย: การถือเงินผู้ซื้อแล้วโอนต่อให้ร้านค้าต้องขออนุญาตหรือไม่ (ดู `PAYMENT_GATEWAY_RESEARCH.md` หัวข้อ 6)

## 6. สลับ provider
แก้ `PAYMENT_PROVIDER` ใน `.env` แล้ว restart (`pm2 restart payment`)
- รายการที่สร้าง QR ไปแล้วจะถูก inquiry ด้วย provider ที่บันทึกไว้ใน `payments.provider` (ถ้ายังมีในระบบ)
- ถ้า provider ที่เลือกยังตั้งค่าไม่ครบ ระบบตอบ HTTP 503 `provider not configured` (ดู log ว่าขาด env ตัวไหน)
- URL webhook ต้องตรงชื่อ provider: `/api/payments/webhook/<kbank-openapi|kbank-kpgw|scb|krungsri|bbl>`

## 7. ทดสอบด้วย mock
ตั้ง `PAYMENT_PROVIDER=mock`, `PAYOUT_PROVIDER=mock` (บัญชีที่ลงท้าย `0000` จะโอนล้มเหลวเพื่อทดสอบ) และ `ALLOW_MOCK_PAY=true` (เฉพาะเครื่องทดสอบ ห้ามตั้งบน production)

ทุก endpoint ของผู้ใช้ต้องใช้ access token ของ Supabase (ได้จากการล็อกอินในแอปหรือ `supabase.auth`) ในตัวอย่างใช้ตัวแปร `$TOKEN` และ `$PAY` แทนค่า:
```bash
# ตรวจ config (ต้องล็อกอิน) -> {"provider":"mock","mock":true}
curl http://localhost:8001/api/payments/config -H "Authorization: Bearer $TOKEN"
# ขอ QR (paymentId ได้จาก create_order; ต้องเป็นของผู้ที่ล็อกอินอยู่ มิฉะนั้นได้ 403)
curl -X POST http://localhost:8001/api/payments/checkout/12/qr -H "Authorization: Bearer $TOKEN"
# สถานะ (จำกัด inquiry อย่างน้อย 5 วินาที/รายการ) — ไม่ต้องส่ง user_id
curl http://localhost:8001/api/payments/checkout/12/status -H "Authorization: Bearer $TOKEN"
# จำลองจ่ายเงิน (ต้องมี ALLOW_MOCK_PAY=true; ไม่ใช่ production; เจ้าของรายการเท่านั้น)
curl -X POST http://localhost:8001/api/payments/mock/12/pay -H "Authorization: Bearer $TOKEN"
# ทดสอบ webhook (mock): ไม่ใช้ Bearer แต่ต้องมี token ของ webhook
curl -X POST "http://localhost:8001/api/payments/webhook/mock?token=$PAY" \
  -H "Content-Type: application/json" -d '{"paymentId": 12}'
```
ผลที่คาดหวัง: ไม่มี token หรือ token/session ไม่ถูกต้อง = 401, รายการของคนอื่น = 403, `mock/pay` เมื่อไม่ได้เปิด flag = 404, webhook ไม่มี token = 401 (หรือ 503 ถ้ายังไม่ได้ตั้ง `PAYMENT_WEBHOOK_TOKEN`)

สถานะ "paid" ของ mock เก็บในหน่วยความจำ (หายเมื่อ restart)

## 8. โอนเงินแบบ manual bulk
ตั้ง `PAYOUT_PROVIDER=manual_bulk` (worker โอนอัตโนมัติถูกปิด):
1. แอดมินเปิดหน้า "Payouts" ในแอป → ปุ่มส่งออก CSV จะทำ 2 ขั้นตอน:
   - `POST /api/payments/admin/payouts/export-link` (Bearer ของแอดมิน, body `{"status":"pending"}`) → ได้ `{url}` ที่ใช้ได้ **ครั้งเดียว** ภายใน 60 วินาที
   - แอปเปิด `url` ด้วยเบราว์เซอร์ (`GET /api/payments/admin/payouts/export.csv?t=<token>`) — ไม่มี admin id ใน URL ทั้งสองขั้นตอนถูกบันทึกใน audit log
   - ลิงก์ต้องใช้ `PUBLIC_BASE_URL` ที่ตั้งไว้ (ระบบไม่สร้างลิงก์จาก Host header)
2. ไฟล์ CSV (UTF-8 มี BOM) คอลัมน์ตาม `PAYOUT_CSV_COLUMNS` (ค่าเริ่มต้น `bank_code,account_no,account_name,amount,reference`; ยอด 2 ทศนิยม, reference = เลขออเดอร์)
3. เจ้าหน้าที่นำไปอัปโหลด **KBiz bulk transfer** (รูปแบบไฟล์ตามที่ KBiz กำหนด อาจต้องปรับคอลัมน์)
4. เมื่อโอนเสร็จ แอดมินกด "บันทึกว่าจ่ายแล้ว" พร้อมเลขอ้างอิงในแอป (`admin_mark_payout_paid`)
   (ระบบไม่เปลี่ยนสถานะตอน export)

## 9. พฤติกรรม payout worker (โอนอัตโนมัติ)
- ทุก `PAYOUT_INTERVAL_MS` (60 วินาที): `claim_payouts(10)` → `transfer` → `complete_payout`
- ผลลัพธ์ `processing` จากธนาคาร: บันทึก `provider/provider_ref` ลงแถว payout แล้ว tick ถัดไป (อย่างน้อย 1 นาที) จะเรียก `getTransferStatus` จนได้ผลสุดท้าย (ต้องตั้ง `KBANK_FT_STATUS_URL_PATH`)
- เกิด network error/timeout ตอนโอน → ถือว่า `processing` (ผลไม่แน่ชัด) **ไม่ส่งซ้ำอัตโนมัติ**
- payout ที่ `failed` จะค้างจนแอดมินกด retry (ไม่ retry อัตโนมัติ เพื่อกันโอนซ้ำ)
- payout ที่ค้าง `processing` โดยไม่มี `provider_ref` เกิน 30 นาที → log เตือน ให้ตรวจกับธนาคารแล้วกด "บันทึกว่าจ่ายแล้ว" หรือแก้ไขเอง

## 10. Troubleshooting
| อาการ | แนวทางแก้ |
|---|---|
| 503 `provider not configured` | ดู log: บอกชื่อ env ที่ขาด |
| KBank token/QR ล้มเหลว (TLS error) | ตรวจ cert/key/CA, IP ของ VPS ถูก allowlist หรือยัง, ใช้ base URL ถูกชุด (sandbox/prod) |
| จ่ายแล้วแต่ยังเป็น pending | ตรวจว่าตั้ง `KBANK_QR_INQUIRY_PATH` และ `*_INQ_PAID_VALUES` ตรงเอกสาร; ดู log `bank says paid but no amount` → ตั้ง `*_INQ_AMOUNT_PATH` (หรือ `PAYMENT_ASSUME_AMOUNT_IF_MISSING=true` ถ้ายืนยันกับธนาคารแล้ว) |
| webhook ไม่เข้า | ตรวจ URL/HTTPS/token, firewall, ดู log `[payments] webhook ...` |
| `confirm_payment rejected` | ยอดที่จ่ายไม่ตรงกับยอดรายการ (status จะเป็น failed) → ตรวจกับธนาคาร/คืนเงินนอกระบบ |
| ปุ่ม mock ไม่ขึ้น/404 | `PAYMENT_PROVIDER=mock`, `ALLOW_MOCK_PAY=true` และ `NODE_ENV` ไม่ใช่ `production` |
| 401 ทุก endpoint ของผู้ใช้ | ตรวจ `SUPABASE_URL` (issuer = `<SUPABASE_URL>/auth/v1`), token หมดอายุ, หรือ session ยังไม่ผ่าน 2FA (`svc_session_user` ไม่คืนแถว) |
| 503 webhook / `PAYMENT_WEBHOOK_TOKEN is not configured` | ตั้ง `PAYMENT_WEBHOOK_TOKEN` แล้ว restart และใส่ token เดียวกันใน URL webhook ที่ลงทะเบียนกับธนาคาร |
| 403 webhook | IP ของผู้เรียกไม่อยู่ใน `WEBHOOK_ALLOWED_IPS` (อยู่หลัง reverse proxy? ตั้ง `TRUST_PROXY=1`) |
| CSV 401 `ลิงก์ดาวน์โหลดไม่ถูกต้องหรือหมดอายุ` | ลิงก์ใช้ได้ครั้งเดียวและหมดอายุใน 60 วินาที ให้กดส่งออกใหม่ |
| CSV 403 | ผู้ที่ขอลิงก์ไม่ใช่ admin (หรือถูกลดระดับระหว่างนั้น) |
| 500 ตอนส่งออกลิงก์/CSV | ฐานข้อมูลยังไม่มีฟังก์ชัน `svc_write_audit` (ต้องรัน migration ของ auth foundation ก่อน) |
| กดสถานะถี่แล้วไม่อัปเดต | ระบบจำกัด inquiry ≥ 5 วินาทีต่อรายการ |

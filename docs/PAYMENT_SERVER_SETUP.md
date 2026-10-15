# คู่มือตั้งค่า Payment Server (plookpinto-backend)

## 1. คืออะไร
`plookpinto-backend` ทำหน้าที่เป็น **Payment Server**:
- สร้าง QR ชำระเงิน (Thai QR) เข้าบัญชีโรงเรียนผ่าน API ธนาคาร (หลัก: KBank)
- ยืนยันการชำระเงินอัตโนมัติ: webhook เป็นเพียง "ตัวบอกใบ้" ส่วนการยืนยันจริงต้องเรียก **inquiry** กับธนาคารเสมอ แล้วจึงเรียก `confirm_payment` ด้วยยอดที่ธนาคารรายงาน (ไม่เชื่อยอดจาก webhook)
- รัน worker: โอนเงินให้ร้านค้า/คืนเงินผู้ซื้อ (`payouts`) และตรวจ inquiry สุดท้ายก่อนหมดอายุ + เรียก `expire_payments()` ทุก 60 วินาที
- เชื่อม Postgres (Supabase) ด้วย `DATABASE_URL` และเรียกฟังก์ชัน SQL: `set_payment_qr, confirm_payment, expire_payments, claim_payouts, complete_payout`

## 2. โครงสร้างโค้ด
```
src/payments/
  types.ts            interface CollectProvider / PayoutProvider
  registry.ts         เลือก provider จาก PAYMENT_PROVIDER / PAYOUT_PROVIDER
  providers/          kbank-openapi, kbank-kpgw, scb, krungsri, bbl, mock (+ generic.ts)
  payout-providers/   kbank-fund-transfer, manual-bulk, mock
  service.ts          สร้าง QR, inquiry + confirm, rate-limit
  routes.ts           /api/payments/*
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
| `PAYMENT_WEBHOOK_TOKEN` | ความลับสุ่มต่อท้าย URL webhook (`?token=`) |
| `DISABLE_WORKER` | `true` = ไม่เริ่ม worker |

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
ตั้ง `PAYMENT_PROVIDER=mock`, `PAYOUT_PROVIDER=mock` (บัญชีที่ลงท้าย `0000` จะโอนล้มเหลวเพื่อทดสอบ)
```bash
# ตรวจ config
curl http://localhost:8001/api/payments/config
# ขอ QR (paymentId ได้จาก create_order, user_id ต้องเป็นเจ้าของ)
curl -X POST http://localhost:8001/api/payments/checkout/12/qr \
  -H "Content-Type: application/json" -d '{"user_id": 5}'
# สถานะ (จำกัด inquiry อย่างน้อย 5 วินาที/รายการ)
curl "http://localhost:8001/api/payments/checkout/12/status?user_id=5"
# จำลองจ่ายเงิน (ใช้ได้เฉพาะ mock)
curl -X POST http://localhost:8001/api/payments/mock/12/pay
# ทดสอบ webhook (mock)
curl -X POST "http://localhost:8001/api/payments/webhook/mock" \
  -H "Content-Type: application/json" -d '{"paymentId": 12}'
```
สถานะ "paid" ของ mock เก็บในหน่วยความจำ (หายเมื่อ restart)

## 8. โอนเงินแบบ manual bulk
ตั้ง `PAYOUT_PROVIDER=manual_bulk` (worker โอนอัตโนมัติถูกปิด):
1. แอดมินเปิดหน้า "Payouts" ในแอป → ปุ่มส่งออก CSV เปิด
   `GET /api/payments/admin/payouts/export.csv?admin_user_id=<id>&status=pending`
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
| ปุ่ม mock ไม่ขึ้น/404 | `PAYMENT_PROVIDER` ต้องเป็น `mock` |
| CSV 403 | `admin_user_id` ต้องเป็น user ที่ `level = admin` |
| กดสถานะถี่แล้วไม่อัปเดต | ระบบจำกัด inquiry ≥ 5 วินาทีต่อรายการ |

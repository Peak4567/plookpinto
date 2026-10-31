---
title: "PlookPinto — Bank Payment, Escrow & Payout Spec"
type: spec
status: active
tags:
  - spec
  - payments
  - escrow
  - banking
created: 2026-10-18
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[ORDER_FLOW_SPEC]]"
  - "[[PORT-V3-PLAN]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# PlookPinto — Bank payment, escrow & payout spec (v2, replaces the wallet design)

Read together with docs/ORDER_FLOW_SPEC.md (statuses, delivery methods, staff role) and docs/PAYMENT_GATEWAY_RESEARCH.md (bank API facts; anything marked UNCONFIRMED must stay configurable).

## Decisions (from the project owner)
1. **No in-app wallet any more.** Remove MyWallet UI (wallet screens, top-up, admin wallet adjust). Keep old DB columns/tables (users.wallet_balance, wallet_transactions) untouched for history, but no code path uses them.
2. Buyer pays **per checkout by Thai QR into the school's bank account** (KBank primary). Payment is confirmed automatically through the bank API (webhook as a hint + mandatory inquiry). No slips.
3. Money stays in the school bank account (escrow) and is **paid out per order** to the seller's bank account.
4. **Refunds go back to the buyer's bank account** (outbound transfer; QR payments are not API-refundable).
5. Payout timing:
   - `home`: NOT on tracking scan. Released when the buyer presses "ได้รับสินค้าแล้ว", or by auto-close: `orders.auto_close_at` (admin can set per order) else `shipped_at + system_settings.home_auto_close_days` (default 7, admin-editable).
   - `school`: released when staff receive & check goods (`staff_receive_order`), unchanged. Auto-complete of ready_for_pickup after `system_settings.school_auto_close_days` (default 3) — no money effect (already released).
6. **Return request ("ขอคืนสินค้า")** button for the buyer: creates a ticket in the existing help-center ticket system (type 'return', linked to the order) and offers a button to the existing admin chat. While a return request is open, auto-close is paused for that order. Admin resolves: `refund` (only possible while escrow held → buyer refund payout, order cancelled, restock) or `reject` (request closed; auto-close resumes; if already past due it closes on the next cron run).
7. Primary provider KBank (both products: Open API QR Payment [OAuth2 + mTLS + IP allowlist] and K-Payment Gateway [x-api-key]); backup adapters SCB, Krungsri, Bangkok Bank; `mock` provider for development. Payout adapters: KBank Corporate Fund Transfer (paths configurable, UNCONFIRMED), `manual_bulk` (admin exports a CSV for KBiz bulk upload, then marks paid), `mock`.

## Architecture
- App (Expo) → Supabase RPCs for order data (as now).
- **Payment server** = plookpinto-backend (Express, Node, runs on a VPS with static IP; holds bank credentials/certificates in env/files). Connects to Postgres with `DATABASE_URL` (Supabase direct connection, role postgres) and calls the service-only SQL functions below. Exposes HTTPS endpoints for the app and bank webhooks, and runs the payout worker + expiry job.
- App reaches it at `EXPO_PUBLIC_PAYMENT_API_URL` (e.g. https://pay.example.com/api).

## Statuses (orders.status) — adds `pending_payment`
pending_payment (รอชำระเงิน) → paid (รอร้านยืนยัน) → preparing → home: shipped → completed | school: to_school → ready_for_pickup → completed. cancelled from pending_payment (expired/unpaid), paid, preparing, to_school, shipped (only via return refund).

## Data model (single consolidated migration: supabase/migrations/20261015000000_order_fulfillment.sql is rewritten; it was never deployed)
- `payments` (one per checkout): id serial, user_id, amount numeric(10,2), status ('pending','paid','expired','failed','cancelled'), provider text, provider_ref text (bank txn id / partnerTxnUid), qr_payload text, expires_at timestamptz, paid_at, paid_amount, raw_last_response jsonb, created_at. Unique (provider, provider_ref) where provider_ref not null.
- `orders.payment_id` → payments.id.
- `user_bank_accounts` (one per user): user_id PK → users, bank_code text (e.g. 'KBANK','SCB','BAY','BBL','KTB','TTB','GSB','BAAC','KKP','UOB','CIMB','LHB'), account_no text (digits only, 10–15), account_name text, updated_at. NO direct table grants to anon/authenticated; access only via RPCs.
- `payouts`: id serial, order_id, kind ('seller_payout','buyer_refund'), recipient_user_id, amount, status ('awaiting_account','pending','processing','succeeded','failed','manual_paid'), bank_code, account_no, account_name (snapshot when moved to pending), provider, provider_ref, attempts int default 0, last_error, created_at, processed_at, completed_at, completed_by (admin username for manual). Unique (order_id, kind).
- `orders` extra columns: auto_close_at timestamptz (admin override), return_status ('open','refunded','rejected' or null), return_ticket_id int.
- `tickets` extra column: order_id int (nullable).
- `system_settings` extra: home_delivery_fee (50), home_auto_close_days int (7), school_auto_close_days int (3), payment_expiry_minutes int (15).
- The guard trigger from the previous version stays (protect status, tracking_number, escrow_status, payout_amount, plus auto_close_at and return_status).

## SQL functions
App-facing (SECURITY DEFINER, granted to anon/authenticated):
| function | notes |
|---|---|
| create_order(p_user_id, p_items jsonb, p_promo_code, p_shipping_address, p_delivery_method) | same validation/splitting/promo/fee/stock logic as before, BUT no wallet. Creates one `payments` row (status pending, amount = grand total, expires_at = now()+payment_expiry_minutes) and orders with status 'pending_payment', escrow_status NULL, payment_id. Stock is reserved (decremented) now and restored on expiry. Returns `{success, payment: {id, amount, expires_at}, order, orders}`. |
| get_payment(p_payment_id, p_user_id) | buyer's own payment: id, amount, status, expires_at, qr_payload, order_nos |
| buyer_confirm_received(p_order_id, p_user_id) | shipped → completed (buyer) + release (home); ready_for_pickup → completed (no money) |
| request_return(p_order_id, p_user_id, p_reason) | buyer only; allowed for status shipped, ready_for_pickup, or completed within 24h of completed_at; one open request per order; inserts ticket (type 'return', subject 'ขอคืนสินค้า ' || order_no, message reason, order_id) via the same ticket_no format the existing create_ticket uses (read it from the backup schema/frontend; if unknown use 'TK-'||lpad(id,5,'0')); sets orders.return_status='open', return_ticket_id. Returns `{success, ticket_id, ticket_no}` |
| admin_resolve_return(p_order_id, p_admin_user_id, p_decision 'refund'|'reject', p_note) | admin only. refund requires escrow 'held' → _refund_order (buyer_refund payout), return_status 'refunded', ticket closed with note. reject → return_status 'rejected', ticket closed. If escrow already released and decision refund → RAISE 'เงินโอนให้ร้านค้าแล้ว ต้องดำเนินการคืนเงินนอกระบบ' |
| admin_set_auto_close(p_order_id, p_admin_user_id, p_close_at timestamptz) | admin only; home orders in shipped; null clears override |
| upsert_my_bank_account(p_user_id, p_bank_code, p_account_no, p_account_name) / get_my_bank_account(p_user_id) | validates bank_code in list, digits; after upsert, move that user's 'awaiting_account' payouts to 'pending' with snapshot |
| admin_list_payouts(p_admin_user_id, p_status text default null) | json array with order_no, recipient name/username, kind, amount, status, bank snapshot (account_no masked except last 4), attempts, last_error, dates |
| admin_retry_payout(p_payout_id, p_admin_user_id) | failed → pending |
| admin_mark_payout_paid(p_payout_id, p_admin_user_id, p_reference) | pending/failed/processing → manual_paid (for KBiz bulk upload done by staff) |
| admin_reconciliation(p_admin_user_id, p_date date) | money in (payments paid that day), money out (payouts succeeded/manual_paid that day), held balance (sum of total_amount of orders with escrow held) |
| seller_* / staff_* / get_seller_orders / get_pickup_orders / cancel_order / admin_set_user_level | as before; get_seller_orders adds `has_bank_account` boolean at top level? — NO: keep array shape; seller screen calls get_my_bank_account separately. Orders in pending_payment are hidden from sellers and staff. cancel_order: pending_payment → cancel payment + restock (no money); held → refund payout. |

Service-only (REVOKE from anon/authenticated; used by the payment server as postgres):
| function | notes |
|---|---|
| set_payment_qr(p_payment_id, p_provider, p_provider_ref, p_qr_payload, p_raw jsonb) | store QR after the bank call |
| confirm_payment(p_payment_id, p_paid_amount, p_provider_ref, p_raw jsonb) | idempotent. pending (even if just expired but bank says paid → still accept) → paid; paid_amount must equal amount else status 'failed' + raise; its orders pending_payment → paid, escrow_status 'held'. If orders were already cancelled by expiry and stock restored, re-reserve stock if possible; if not possible create buyer_refund payouts and keep orders cancelled (document). |
| expire_payments() | pending & expires_at < now() → expired; orders → cancelled (cancel_reason 'หมดเวลาชำระเงิน'), restock. Called by cron every minute AND by the payment server before creating a QR. NOTE: the payment server must do a final inquiry before expiring a payment it created (call inquiry first; the SQL job only expires payments older than expires_at + 10 minutes grace). |
| release_order_payment(p_order_id) | escrow held → released; insert payout (kind seller_payout, amount payout_amount, status pending with bank snapshot, or awaiting_account if seller has no bank account) |
| _refund_order(p_order_id, p_reason) | escrow held → refunded; insert payout buyer_refund amount total_amount (pending or awaiting_account); restock; status cancelled |
| mark_order_handed_to_carrier(p_order_id, p_tracking, p_carrier) | home → shipped (NO release any more); school → to_school |
| claim_payouts(p_limit int) | pending → processing (attempts+1, processed_at) FOR UPDATE SKIP LOCKED; returns rows |
| complete_payout(p_payout_id, p_success bool, p_provider text, p_provider_ref text, p_error text) | processing → succeeded / failed |
| auto_complete_orders() | home shipped: completed + release when now() >= COALESCE(auto_close_at, shipped_at + home_auto_close_days) AND return_status IS DISTINCT FROM 'open'; school ready_for_pickup older than school_auto_close_days → completed |
pg_cron: auto_complete_orders hourly, expire_payments every minute.

Promo discounts: buyer pays total after discount, seller payout stays full price (platform cost) — keep behaviour but note in docs/DISCUSSION.md that with real money the school pays the difference.

## Payment server (plookpinto-backend)
Routes (mounted under /api/payments, JSON):
- `POST /checkout/:paymentId/qr` body {user_id} → verify ownership & pending; if qr exists return it; else provider.createPayment → set_payment_qr → `{qr_payload, amount, expires_at, provider}`
- `GET /checkout/:paymentId/status?user_id=` → if pending, provider.getPaymentStatus (rate limit ≥5 s per payment) → confirm_payment when paid → `{status}`
- `POST /webhook/:provider` → adapter.parseWebhook → ALWAYS provider.getPaymentStatus → confirm_payment; respond 200 quickly; log.
- `POST /mock/:paymentId/pay` (only when PAYMENT_PROVIDER=mock) → simulates bank payment.
- `GET /admin/payouts/export.csv?admin_user_id=&status=pending` → CSV for KBiz bulk transfer (columns configurable; default: bank_code, account_no, account_name, amount, reference=order_no) and optionally mark exported rows processing? NO — leave status; admin marks paid in app after uploading.
Worker (setInterval): every 60 s claim_payouts(10) → payoutProvider.transfer (manual_bulk provider: put back to pending? → manual_bulk means the worker is disabled; admin handles via export/mark-paid) → complete_payout. Retry/backoff: failed stays failed until admin retry (or auto-retry max 3 with backoff — document).
Providers (src/payments/providers/*): interface
```ts
interface CollectProvider { id: string; createPayment(p: {paymentId:number; amount:number; reference:string; expiresAt:Date}): Promise<{providerRef:string; qrPayload:string; raw:unknown}>;
  getPaymentStatus(providerRef:string): Promise<{status:'pending'|'paid'|'failed'|'expired'; paidAmount?:number; raw:unknown}>;
  parseWebhook(headers:Record<string,string>, body:unknown): {providerRef?:string; paymentId?:number} | null; cancel?(providerRef:string):Promise<void>; }
interface PayoutProvider { id: string; lookupAccount?(bankCode:string, accountNo:string): Promise<{accountName:string}>;
  transfer(p:{payoutId:number; bankCode:string; accountNo:string; accountName:string; amount:number; reference:string}): Promise<{providerRef:string; status:'succeeded'|'processing'|'failed'; error?:string; raw:unknown}>;
  getTransferStatus?(providerRef:string): Promise<{status:'succeeded'|'processing'|'failed'; error?:string}>; }
```
Implementations: `kbank-openapi` (OAuth2 client credentials with token cache, mTLS via https.Agent {cert,key,ca} from file paths in env, `x-test-mode` in sandbox, POST /v1/qrpayment/request; inquiry path from env KBANK_QR_INQUIRY_PATH because UNCONFIRMED), `kbank-kpgw` (x-api-key, /qr/v2/order + /qr/v2/qr, inquiry path env), `scb`, `krungsri`, `bbl` (per research; unconfirmed parts env-configurable and clearly marked), `mock`. Payout: `kbank-fund-transfer` (all paths env, UNCONFIRMED), `manual-bulk`, `mock`.
Env: PAYMENT_PROVIDER, PAYOUT_PROVIDER, provider credentials, PUBLIC_BASE_URL (for webhook URL), DATABASE_URL, PORT. Provide `.env.example` and docs/PAYMENT_SERVER_SETUP.md (Thai) incl. VPS/static IP, certificate, KBank onboarding checklist.
Security: never log secrets/full account numbers; CORS; validate ints; user_id ownership checks (same trust model as app); webhook endpoint never trusts payload amounts.
Remove from the Express app the old wallet routes and the old /orders routes (they bypass escrow). Leave other old routes as they are.

## App (Expo)
- `src/lib/payments.ts`: PAYMENT_API_URL from `process.env.EXPO_PUBLIC_PAYMENT_API_URL`; helpers requestQr(paymentId), getStatus(paymentId), mockPay(paymentId).
- Cart: after create_order → `router.replace('/payment/<payment.id>')`.
- New `src/app/(tabs)/payment/[id].tsx`: amount, QR (react-native-qrcode-svg + react-native-svg), countdown to expires_at, "บันทึกรูป QR"/instructions "สแกนจ่ายด้วยแอปธนาคารใดก็ได้", poll status every 4 s, paid → success screen → /history; expired → message + back to cart. Mock mode: show "จำลองการชำระเงิน (ทดสอบ)" button when the server reports provider 'mock'.
- History/track: pending_payment orders show "ชำระเงิน" button → /payment/<payment_id>. Return button "ขอคืนสินค้า" (shipped, ready_for_pickup, completed ≤24h, and no open request) → modal reason → rpc request_return → alert with ticket no + button "แชทกับแอดมิน" (existing chat route). Show "รอแอดมินตรวจสอบคำขอคืนสินค้า" when return_status open.
- New `src/app/(tabs)/account/bank-account.tsx` (buyer & seller): bank picker (list above with Thai names), account no, account name; get/upsert RPCs. Linked from account page. Seller orders page shows a warning banner + link when no bank account.
- Remove wallet: delete wallet screens & links (account page, admin users wallet adjust), any balance display.
- Admin: new `admin/payouts/index.tsx` (tabs by status, retry, mark paid with reference, export CSV link opens browser to export URL, daily reconciliation card); admin orders: show return_status, buttons "คืนเงิน"/"ปฏิเสธคำขอ" when open (admin_resolve_return), "ตั้งวันปิดยอด" for home shipped (admin_set_auto_close; simple date input YYYY-MM-DD); admin settings: home_auto_close_days, school_auto_close_days, payment_expiry_minutes, home_delivery_fee (direct update of system_settings like existing settings screen does).
- Statuses: add pending_payment to lib/shipping.ts labels ('รอชำระเงิน') and colors.

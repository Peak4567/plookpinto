# V3 review fixes — addendum to DESIGN-V3.md (these contracts override DESIGN-V3 where they differ)

All packages: edit the ORIGINAL V3 migration files in place (not deployed yet), keep them idempotent, keep `node run.mjs --second-pass --smoke` green (now 152 PASSED) and add tests for every fix. Frontend: `npx tsc --noEmit` = 0 errors. No `@react-navigation/*`. No git commit.

## Contract changes (backend and frontend MUST match exactly)

C1. `staff_handover_order(p_order_id, p_code)`
- success: same JSON as now plus `"ok": true`.
- wrong code: DO NOT raise. Insert `pickup_events(event='handover_failed', ...)` and return `{"ok": false, "error": "CODE_MISMATCH", "attempts_left": <int>}`.
- 5 failed attempts for the same order within 15 minutes → raise P0001 `HANDOVER_LOCKED` (detail: 'ใส่รหัสผิดเกินกำหนด กรุณารอ 15 นาทีหรือให้แอดมินตรวจสอบ'). Checked before comparing the code.
- FE wrapper `staffHandoverOrder` converts `ok:false` into `throw new ApiError('CODE_MISMATCH', …, {attempts_left})` so screens keep catching CODE_MISMATCH; the screen shows "เหลือ N ครั้ง". Add `HANDOVER_LOCKED` to ERROR_MESSAGES_TH.

C2. `staff_list_pickup_orders`: REMOVE `pickup_code` from each row (searching by code via p_search still works). FE types/screens must not use it.

C3. New admin RPC `admin_list_unscheduled_pickups()` → jsonb array of `{order_id, buyer_name, total_amount, paid_at, created_at}` = pickup orders with status paid/ready_for_pickup and `pickup_date is null`. When `app.assign_pickup_slot` fails to assign (returns null) it enqueues a notification to the buyer (kind = existing order-status kind; body 'ทีมงานจะแจ้งวันรับสินค้าให้ทราบอีกครั้ง') — on every path (promptpay confirm, wallet, free). FE: admin/orders shows a "ยังไม่ได้กำหนดวันรับ (N)" section listing them with the existing "เปลี่ยนวันรับ" action (adminSetPickupDate).

C4. `admin_set_closed_date(...)`: after inserting, immediately reschedule pickup orders already assigned to that date (status paid/ready_for_pickup) via `app.pickup_reschedule_next` (+ notify buyers) and return extra key `"rescheduled_count": int`. FE closed-dates shows 'เลื่อนออเดอร์ N รายการไปรอบถัดไปแล้ว' when > 0.

C5. `staff_record_qc(...)`: new last param `p_client_request_id uuid default null`. Unique per (recorded_by, client_request_id) when not null; a replay returns the original record's result with `"replayed": true` and does NOT touch stock again. FE `staffRecordQc` passes it; staff/qc/new.tsx creates one uuid per form (regenerated after a successful submit / reset) and keeps already-uploaded photo paths in a ref so a retry does not re-upload.

C6. `staff_list_qc_records`: non-admin staff only see records where `recorded_by = caller`; admin sees all.

C7. `seller_list_orders(p_status …)`: `'completed'` → status in ('completed','picked_up'); `'paid'` → status='paid' AND fulfillment_method='shipping'; new value `'pickup_pending'` → fulfillment_method='pickup' AND status in ('paid','ready_for_pickup'). `seller_dashboard_counts.pickup_pending` must count exactly the same set. FE: seller orders screen tabs = ทั้งหมด / รอจัดส่ง(paid) / รอรับที่โรงเรียน(pickup_pending) / จัดส่งแล้ว(shipped) / สำเร็จ(completed) / ยกเลิก…(keep existing others); order-count tile "รอรับที่โรงเรียน" links to `status=pickup_pending`.

C8. Free orders (total_amount = 0, payment_method='free', paid fully by coupon):
- `admin_cancel_order` on such an order: restock, status → cancelled (allow through the guard), issue a replacement coupon to the buyer worth `coupon_discount_amount` (validity = coupon_valid_days), notify; no refund_requests row. Same for buyer `cancel_my_order` if it is allowed in that state.
- `order_refund_open` / `request_refund`: claims allowed for free orders; requested amount ≤ coupon_discount_amount; `admin_decide_refund` approval on a free order forces refund_method='coupon'.
- FE: refund/claim screens must not assume total>0 (amount cap = coupon_discount_amount when total=0); admin refunds screen locks method to coupon for such orders.

## Backend-only
B1. `app.anonymize_user`: also scrub PII in `shops` (shop_name→'ร้านที่ถูกลบ', address/age/member_count etc. nulled where nullable) and `shop_documents` rows of that user (guard with to_regclass/column existence like existing code), set users.level='user'. In `supabase/functions/auth-flow/index.ts` the `auth.legacy_email_set` audit must not store the raw email (store masked e.g. `a***@domain`).
B2. `closed_dates`: anon/authenticated may read only `closed_date, reason` (column grant), not created_by.
B3. `get_my_profile`: also revoke from anon (keep authenticated).
B4. `seller_sales_summary` refund allocation: allocate by each item's share of the order's `sum(subtotal)` (not of total_amount) so it never exceeds the refunded amount; round money to 2 decimals in outputs of seller/admin sales summaries.
B5. `app.gen_pickup_code`: use `extensions.gen_random_bytes` / `gen_random_uuid()`-based randomness instead of random() if pgcrypto is available (check how V2 does it; PGlite stub may need it — keep harness green).

## Frontend-only
F1. ConsentGate: always render children (the Stack); perform `router.replace('/legal/accept')` in a useEffect only when signed in && needs_consent && path not exempt (/legal, /login, /register) && root navigation is ready (`useRootNavigationState()?.key`). No `<Redirect>` replacing the navigator.
F2. labels: add `orderStatusLabel(status, fulfillment_method?)`; pickup + paid → 'กำลังเตรียมสินค้า', ready_for_pickup → 'พร้อมรับที่ประตู 7'; use it wherever fulfillment_method is available (order/track, history, open-shop/orders, admin/orders). History tab named "รอจัดส่ง" → "ที่ต้องได้รับ" or similar covering both.
F3. staff/pickup: replace the inFlight early-return with a request-id ref (ignore stale responses) + queued reload; Thai map for ALL skip reasons (NOT_FOUND, WRONG_FULFILLMENT, NOT_PAID, NOT_TODAY, BUSY, ERROR, NOT_READY, NOT_DUE) used by both mark-ready and unclaimed; skipped `order_id: number | null`; disable/hide "ส่งมอบแล้ว" when pickup_date > today (Bangkok).
F4. MarkdownView perf: no `selectable` on every nested span (only on the outer block Text), memoize parse; legal/accept renders documents collapsed (only expanded one rendered).
F5. AuthContext.signOut: `unregisterCurrentDevice()` raced with a 3 s timeout (never blocks sign-out).
F6. reconciliation: `confirmed_by` typed `'slip_api' | 'admin' | null` → Thai 'ระบบตรวจสลิป' / 'แอดมิน'.
F7. Types: AdminSalesSummaryOutput.totals gains pickup_orders, shipping_orders; KriQcShop.shop_id number | null.
F8. Nice: staff/qc/new searching flag can't get stuck; image picker calls in try/catch; order/track polling has an in-flight guard.

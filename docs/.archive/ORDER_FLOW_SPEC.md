---
title: "PlookPinto — Order Fulfillment & Escrow Spec"
type: spec
status: active
tags:
  - spec
  - orders
  - escrow
  - fulfillment
created: 2026-10-18
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[PAYMENT_SPEC]]"
  - "[[PORT-V3-PLAN]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# PlookPinto — Order fulfillment & escrow spec (shared contract for all agents)

Repo: C:\Users\STEAM\plookpinto
- Frontend: plookpinto-frontend (Expo SDK 57, expo-router, NativeWind, talks to Supabase DIRECTLY via `supabase` from src/lib/supabase.ts using the anon/publishable key; RPCs via `supabase.rpc`). The Express backend in plookpinto-backend is NOT used by the app — ignore it.
- "Auth" = SecureStore keys `userId`, `username`, `userLevel` (no Supabase Auth). RPCs take the acting user's id/username as params (same pattern as existing code).
- Shared constants/types already written: plookpinto-frontend/src/lib/shipping.ts (OrderStatus, ORDER_STATUS_LABEL, ORDER_STATUS_COLOR, DELIVERY_METHOD_LABEL, ESCROW_STATUS_LABEL, BUYER_CAN_CONFIRM, extractTrackingNumber, trackingUrl, CARRIER_LABEL). Import from it; do not redefine labels locally.
- UI language Thai. Match existing style: NativeWind classNames, `font-ibm` / `font-ibm-bold`, brand green #5b8c4d, FontAwesome icons from @expo/vector-icons, header pattern `bg-white px-4 pt-14 pb-4 ... border-b border-slate-100` with back chevron.

## Business rules
1. Buyer chooses delivery method at checkout: `home` (Thailand Post to buyer's house) or `school` (pick up at school gate 7).
2. Shipping fee: `home` → buyer pays `system_settings.home_delivery_fee` (default 50 THB) PER SELLER ORDER, added to total. `school` → buyer pays 0 (seller bears cost of getting goods to school).
3. Checkout splits the cart into ONE ORDER PER SELLER (products.added_by = seller username). Each order has `seller_username`.
4. Escrow: at checkout buyer wallet is debited and the money is credited to the SCHOOL ESCROW wallet (a system user `plookpinto_school`, id stored in system_settings.escrow_user_id). orders.escrow_status = 'held'. Seller is NOT paid at checkout anymore.
5. Release (pay seller) = debit escrow by order.total_amount, credit seller order.payout_amount (= items subtotal at full price + shipping_fee; promo discount is platform cost, same as before). escrow_status='released'.
   - home: released when seller scans QR tracking number and Thailand Post API confirms it exists (Edge Function verify-shipment) → status `shipped`.
   - school: released when STAFF confirms goods arrived at school and match the order → status `ready_for_pickup`.
6. Refund (escrow held → buyer): staff rejects at school (goods wrong/damaged), or admin/staff cancels while held. Debit escrow total_amount, credit buyer total_amount, escrow_status='refunded', status='cancelled', restock products.
7. Buyer presses "ได้รับสินค้าแล้ว" (status shipped or ready_for_pickup) → completed, completion_type='buyer'. Admin no longer completes orders.
8. Auto-close backup (pg_cron, hourly): shipped & shipped_at < now()-7 days → completed (auto); ready_for_pickup & arrived_at < now()-3 days → completed (auto). completion_type='auto'.
9. New role `staff` (user_level enum value). Staff (and admin) operate the school pickup point.
10. Gate-7 proof-of-goods display is OUT OF SCOPE (listed in docs/DISCUSSION.md).

## Statuses
paid (รอร้านยืนยัน) → preparing (seller confirmed) →
- home:   shipped (tracking verified, money released) → completed
- school: to_school (seller handed over: self drop-off OR posted with tracking) → ready_for_pickup (staff received & checked, money released) → completed
cancelled possible from paid / preparing / to_school (while escrow held).
Staff may also receive directly from `preparing` (seller forgot to press drop-off).

## orders columns (new)
delivery_method varchar ('home'|'school') default 'home'; seller_username varchar(50); shipping_fee numeric(10,2) default 0; payout_amount numeric(10,2);
tracking_number varchar(30) (unique when not null); carrier varchar(30); escrow_status varchar(10) ('held'|'released'|'refunded', null for legacy orders);
confirmed_at, shipped_at (handed to carrier/school), arrived_at (staff received), completed_at, released_at timestamptz; completion_type varchar(10) ('buyer'|'auto'); received_by varchar(50) (staff username); cancel_reason text.
A BEFORE UPDATE trigger rejects changes to status/tracking_number/escrow_status/payout_amount unless current_user in (postgres, service_role, supabase_admin) — i.e. only SECURITY DEFINER RPCs / service role can change them. Direct `supabase.from('orders').update(...)` from the app WILL FAIL for these columns — always use the RPCs.

## RPCs (all SECURITY DEFINER, return json `{ success: true, ... }` or RAISE EXCEPTION with Thai message; client reads `error.message`)
| RPC | params | effect | callable by app |
|---|---|---|---|
| create_order | p_user_id int, p_items jsonb [{product_id, qty}], p_promo_code text, p_shipping_address text, p_delivery_method text | splits per seller, debits buyer → escrow. returns `{success, order (first), orders: [...]}` | yes |
| get_seller_orders | p_seller_username text | json array of seller's orders: id, order_no, status, delivery_method, total_amount, shipping_fee, payout_amount, escrow_status, created_at, shipping_address, tracking_number, carrier, buyer_name, buyer_phone, items[{id, product_name, image_url, qty, subtotal}] | yes |
| seller_confirm_order | p_order_id int, p_seller_username text | paid → preparing | yes |
| seller_mark_dropoff | p_order_id int, p_seller_username text | school only, preparing → to_school (seller brought goods to school themself) | yes |
| buyer_confirm_received | p_order_id int, p_user_id int | shipped/ready_for_pickup → completed ('buyer') | yes |
| get_pickup_orders | p_staff_user_id int | staff/admin only. json array of school orders in preparing/to_school/ready_for_pickup (+ completed today), with buyer_name, buyer_phone, seller_username, shop_name, items, tracking_number | yes |
| staff_receive_order | p_order_id int, p_staff_user_id int | staff/admin only, school order in preparing/to_school, escrow held → ready_for_pickup, arrived_at, received_by, releases payment | yes |
| staff_reject_order | p_order_id int, p_staff_user_id int, p_reason text | staff/admin only, refund buyer, cancelled | yes |
| cancel_order | p_order_id int, p_actor_user_id int, p_reason text | admin/staff only; refunds if escrow held; only for paid/preparing/to_school | yes |
| release_order_payment | p_order_id int | internal; used by staff_receive_order and by Edge Function (service_role). EXECUTE revoked from anon/authenticated | no |

## Edge Function `verify-shipment` (supabase/functions/verify-shipment/index.ts)
POST body `{ order_id, seller_username, tracking_number }`. Validates S10 format, order.seller_username matches, order.status='preparing', checks Thailand Post track API (non-empty events). Then:
- delivery_method 'home': set status 'shipped', tracking_number, carrier 'thailandpost', shipped_at → call rpc release_order_payment.
- delivery_method 'school': set status 'to_school', tracking_number, carrier, shipped_at (no release; staff releases on arrival).
Response `{ success, order, latest_event }` or `{ success:false, error }`.

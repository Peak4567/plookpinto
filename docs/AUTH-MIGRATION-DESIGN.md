---
title: "AUTH-MIGRATION-DESIGN — Supabase Auth + Email OTP 2FA + RLS"
type: spec
status: active
tags:
  - spec
  - auth
  - rls
  - security
created: 2026-10-20
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0003-admin-auth-and-interface-standards]]"
  - "[[AUTH-DEPLOY-STEPS]]"
  - "[[OTP]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# AUTH-MIGRATION-DESIGN — พอร์ต Supabase Auth + Email OTP 2FA + RLS เข้า branch escrow
**Decided in:** [[0003-admin-auth-and-interface-standards|ADR 0003: Admin Auth Credentials]]  
**Deployment Runbook:** [[AUTH-DEPLOY-STEPS|AUTH-DEPLOY-STEPS.md]] · **OTP Guide:** [[OTP|OTP.md]]  


Branch: `feature/bank-payment-escrow` (worktree `E:\PlookPinto\plookpinto-escrow`) · เอกสารนี้เป็น **design เท่านั้น** (ไม่มีโค้ดถูกแก้)
แหล่งพอร์ต (read-only): `E:\PlookPinto\plookpinto` branch `feature/school-ops-v3` (V2 auth; V3 มี consent ซึ่งเป็นงานแยกพอร์ตทีหลัง)
สถานะ snapshot: escrow migrations ที่มีตอนเขียน = `20261015000000`, `20261016000100`, `20261016000200`; frontend กำลังถูกแก้พร้อมกันโดย agent อื่น (เลขบรรทัดในหัวข้อ F เป็น snapshot ต้อง `grep` ซ้ำก่อนแก้จริง)

## สรุปสำหรับเจ้าของโปรเจกต์ (ไทย)

เราจะย้ายระบบล็อกอินของ escrow จาก "แอปส่ง user id มาเองแล้วฐานข้อมูลเชื่อ" (ใครรู้ id ก็แอบอ้างเป็นใครก็ได้ รวมถึงเปลี่ยนบัญชีธนาคารรับเงินของร้านค้า และอ่านเบอร์/ชื่อผู้ซื้อของทุกร้าน) ไปใช้ Supabase Auth + รหัสผ่าน + OTP ทางอีเมล + RLS เหมือน V2 โดย **ไม่แตะแนวคิด escrow เลย** (จ่ายด้วย QR ธนาคาร, payment server ยืนยันผ่าน API ธนาคาร, จ่ายร้านรายออเดอร์, คืนเงินเข้าบัญชีผู้ซื้อ, สถานะออเดอร์, staff/จุดรับของ, Expo 57) แนวทางหลักคือ **ไม่เขียน RPC ใหม่ทั้งหมด** แต่เพิ่ม "ตัวห่อ" (wrapper) ชื่อเดิมที่ไม่รับ `p_user_id` แล้วดึงตัวตนจาก JWT (`app.current_user_id()`) ส่งต่อให้ฟังก์ชัน escrow เดิม จากนั้นตอน cutover จึงเพิกถอนสิทธิ์ฟังก์ชันแบบรับ `p_user_id` จาก anon/authenticated และเปิด RLS ทุกตาราง ผู้ใช้เก่าทุกคน (รวม staff/admin) ถูกนำเข้า `auth.users` ด้วย bcrypt เดิม ใครไม่มีอีเมลต้องเพิ่มอีเมลตอนล็อกอินครั้งแรก payment server (Express) จะตรวจ JWT ทุก endpoint ฝั่งผู้ใช้ และเลิกเชื่อ `user_id` ใน body/query ส่วน webhook ธนาคารยังเป็น server-to-server ด้วย token/ลายเซ็นของตัวเอง งานแบ่งเป็น 13 แพ็กเกจเล็ก (Haiku ทำ Sonnet รีวิว) ความเสี่ยงหลักที่ต้องทดสอบกับ Supabase จริง: SMTP สำหรับ OTP, การ import bcrypt เข้า GoTrue, รูปแบบ JWT/JWKS, และ production ยังไม่เคยมี escrow ดังนั้นต้อง **ห้าม deploy `20261015/16` ขึ้น production โดยไม่พร้อม cutover** (ดูหัวข้อ A)

---

## A. Decisions & phased rollout

### A.1 Decisions (binding)

| # | Decision |
|---|---|
| D1 | Identity = Supabase Auth (`auth.users`) linked to `public.users` by `users.auth_user_id`. `public.users.id` (integer) stays the business key (FKs, `orders.user_id`, payouts). `users.username` stays the seller key (`products.added_by`, `orders.seller_username`) and becomes **immutable** (not in any UPDATE grant). |
| D2 | 2FA = V2 "server-bound session elevation": a session is trusted only if `private.auth_sessions_2fa` has its `session_id` and `auth.sessions` still has it. All authorization (RLS, RPC, Edge, Express) resolves identity through `app.current_user_id()` / the service twin `svc_session_user()`. Non-elevated session == anon. |
| D3 | Keep every escrow function body. Add **identity wrappers** with the same name and no identity params; old `p_user_id` overloads stay during expand, are revoked from client roles at cutover, and are kept (renamed `_impl` optionally) forever as internals. No logic duplication. |
| D4 | RLS on every `public` table; column grants; `password_hash` never granted; money tables (`payments`, `payouts`, `user_bank_accounts`, `stock_movements`) have **no client grants at all** (RPC only). |
| D5 | Error convention for new helpers: `RAISE ... USING ERRCODE='28000'` (not authenticated) / `'42501'` (forbidden), **message = Thai text** (escrow screens show `error.message`), `DETAIL` = machine code. Client branches on `error.code` (PostgREST returns SQLSTATE). |
| D6 | Cutover/contract SQL is **not** in `supabase/migrations/` (a `db push` must never apply it by accident). Cutover = `supabase/cutover/20261017000900_auth_cutover_rls.sql`, contract = `supabase/manual/20270101000000_auth_contract.sql`; the PGlite harness applies them in extra stages. (V2 kept cutover in migrations; we deliberately differ.) |
| D7 | Consent (V3) is out of scope: auth-flow is ported from V2 semantics (strip V3 consent blocks) with explicit hook points (J.4). |
| D8 | Express payment server keeps direct Postgres (`DATABASE_URL`, owner role, bypasses RLS) for service functions; it never calls identity wrappers. User-facing Express endpoints require a Supabase JWT. |

### A.2 Key release constraint (read before scheduling)

Production DB today = legacy schema (no escrow objects). `20261015000000` drops/recreates `create_order` etc., so the **legacy app already breaks the moment escrow migrations run** — escrow and auth must therefore ship to production together as one release (R1); the expand/cutover split is exercised on **staging** and in the production window ordering below. Never run `20261015/16` on production alone: it ships `p_user_id` RPCs (payout theft, buyer-PII leak — INTEGRATION-NOTES §5).

### A.3 Phases

| Phase | What | Files | Safe for old escrow-dev app? | Exit criteria |
|---|---|---|---|---|
| **0 Hotfix** (can run on the *current legacy production* today, standalone) | hide `users.password_hash`; revoke `forgot_password_reset`, `adjust_wallet_balance` | `20261017000100_auth_hotfix.sql` | yes (breaks legacy forgot-password, intended) | anon cannot `select password_hash` |
| **E Expand** | auth foundation, helper fns, `auth_user_id` etc., audit/rate-limit/svc fns, identity wrappers (new overloads), shop/user RPCs, storage buckets, cron cleanup | `…000200` … `…000600` | yes: old overloads untouched, existing smoke_00/10/11 still pass | all wrappers tested; `admin-migrate users` dry-run clean |
| **E-users** (data) | import every `public.users` row into `auth.users` (Edge `admin-migrate users`, fallback `supabase/manual/legacy_auth_import.sql`); real emails kept, missing/invalid -> synthetic `legacy-<id>@users.plookpinto.invalid` + `legacy_needs_email=true`; **staff/admin included**; at least one admin completes a full V2 login before cutover | Edge + manual | n/a | `select count(*) from users where auth_user_id is null` = 0 (re-run at cutover for late registrations) |
| **C Cutover** (breaking, by design) | RLS on all tables, column grants, revoke old `p_user_id` overloads + legacy `login_user/register_user/create_ticket` from client roles, restrictive policies on legacy `uploads` bucket, product/order guard triggers, CHECK ranges on `system_settings` | `supabase/cutover/20261017000900_auth_cutover_rls.sql` (+ `rollback_auth_cutover.sql`) | no (needs new app build) | new app build live in store AND `system_settings.min_supported_version` raised (columns exist from `20261016000100`; VERIFY the currently published legacy build actually reads them — otherwise communicate the forced update) |
| **X Contract** (≥1 release later, manual) | drop `users.password_hash`, legacy RPCs, `_assert_*` stay (still used by impl bodies) | `supabase/manual/20270101000000_auth_contract.sql` | — | no old build in the field |

Production window order (R1): hotfix → foundation → user import (dry-run, then real) → identity RPCs → storage → cron → deploy Edge Functions (`auth-flow`, `verify-shipment`, `admin-migrate`) + SMTP/Auth dashboard settings → deploy Express (new auth) → **cutover** → store release / raise `min_supported_version` → re-run `admin-migrate users` for late registrations → smoke checklist (J.5). Rollback: `rollback_auth_cutover.sql` (disable RLS, re-grant old overloads; leaves hotfix).

### A.4 Existing users & email requirement

* Legacy hash: `bcrypt` (`$2a/$2b`; rewrite `$2y$`->`$2b$`). Import via GoTrue admin `createUser({password_hash, email_confirm:true, app_metadata:{legacy_user_id}})`; trigger `app.on_auth_user_created` links `users.auth_user_id` instead of inserting. Users keep their password; first login still requires OTP (proves mailbox).
* No/invalid email -> synthetic email + `legacy_needs_email=true` -> `login_start` returns `{step:'add_email', challenge_id}` -> `legacy_set_email` -> OTP. Applies equally to staff/admin. Break-glass for a locked-out admin: dashboard password reset + `update users set legacy_needs_email=true` (runbook in WP-1 header comment).
* New registrations require a real email + OTP (`register` -> `verifyOtp(type:'email')` -> `signup_complete`).
* Suspended users (`users.status='suspended'`): `app.current_user_id()` returns NULL, sessions revoked by `admin_set_user_status`.

---

## B. Database

### B.1 Migrations to add (all idempotent, `begin/commit`, Thai `comment on`)

| File | Content | Source |
|---|---|---|
| `supabase/migrations/20261017000100_auth_hotfix.sql` | V2 hotfix: `revoke select on users`, column grant list **without** `password_hash` (legacy column list + `wallet_balance`; drop `wallet_balance` at cutover), revoke exec on all overloads of `forgot_password_reset`, `adjust_wallet_balance` | **verbatim** `20261010000100_emergency_hotfix.sql` |
| `…000200_auth_foundation.sql` | schemas `app`,`private`; `users` columns (`auth_user_id`,`status`,`email_verified_at`,`legacy_needs_email`,`signup_bound_at`,`updated_at`), `password_hash` nullable, constraints/indexes, `touch_updated_at`; `private.auth_sessions_2fa`, `auth_challenges`, `rate_limits`; `app.session_id/is_2fa_session/current_user_id/is_admin/owns_shop...`; `app.on_auth_user_created/updated` + triggers; `audit_log`, `app.write_audit`, `svc_write_audit`, `app.audit_row_change` + triggers; `svc_rate_limit_hit`, `svc_rate_limit_cleanup`, `svc_revoke_user_sessions`, `svc_challenge_*`, `svc_2fa_session_*`, `svc_resolve_login_identifier`, `get_my_profile`; **new**: `app.current_username()`, `app.is_staff()`, `app.require_user()/require_staff()/require_admin()`, `svc_session_user()` | V2 foundation §0–7,9–11 + hardening §1 + ratelimit_cleanup, adapted (B.2) |
| `…000300_auth_identity_rpcs.sql` | wrappers: buyer/seller/profile/bank/ticket (C.1 rows 1–14, 24–27), `_restock_order` ledger fix, create_order status check | new |
| `…000400_auth_identity_rpcs_staff_admin.sql` | wrappers: staff/admin/stock/payout/reconciliation (C.1 rows 15–23, 28–29) | new |
| `…000450_auth_shop_user_rpcs.sql` | new RPCs replacing direct table access: `submit_shop_application`, `get_my_shop`, `admin_list_shop_requests`, `admin_review_shop`, `get_my_shop_followers`, `admin_set_user_status` | V2 catalog_stock §shops (adapted: no `shop_documents`) + foundation `admin_set_user_status` |
| `…000500_auth_storage.sql` | buckets `product-images`,`public-media`,`private-docs` + storage policies (2FA-gated, own `<auth.uid()>/…` folder) | **verbatim** V2 `…000300_storage.sql` with hardening §11 merged. Escrow `_apply_product_image_limit` already syncs `product-images` limit |
| `…000600_auth_cron.sql` | pg_cron `plk_cleanup_auth` (03:17) + `plk_rate_limit_cleanup` (hourly :07); guarded `exception when others -> warning` | V2 cron_jobs (auth part only) + ratelimit_cleanup |
| `supabase/cutover/20261017000900_auth_cutover_rls.sql` | D section + revokes + guard triggers | adapted V2 cutover |
| `supabase/cutover/rollback_auth_cutover.sql` | emergency undo | new |
| `supabase/manual/legacy_auth_import.sql` | fallback import | **verbatim** |
| `supabase/manual/20270101000000_auth_contract.sql` | drop `password_hash`, legacy RPCs, `system_settings.max_upload_size` | V2 contract minus `shop_documents` parts |

### B.2 Ported verbatim vs adapted vs NOT ported

| V2 object | Action |
|---|---|
| hotfix, storage policies, `svc_rate_limit_hit`, `svc_revoke_user_sessions`, `svc_challenge_*`, `svc_2fa_session_*`, `svc_resolve_login_identifier`, `app.session_id/is_2fa_session/current_user_id/is_admin`, `on_auth_user_updated`, `write_audit`/`svc_write_audit` | verbatim |
| `app.on_auth_user_created` | verbatim (legacy-link + signup path; username regex `^[A-Za-z0-9_.-]{3,30}$`; escrow `username` is varchar(50) so OK) |
| `app.current_shop_id/my_shop_id_any/owns_shop` | adapt: shops keyed by `shops.user_id`; keep (used by shop_* policies) |
| `app.can_view_order` | adapt: V2 used `order_items.shop_id` (absent here) -> seller test is `orders.seller_username = app.current_username()` |
| `app.audit_row_change` | adapt: drop the `wallet_balance` branch; triggers on `system_settings, users(level/status), shops, products, promo_codes`; **new** `app.audit_bank_change()` on `user_bank_accounts` (log bank_code + last4 old/new, never full number) |
| `get_my_profile` | adapt: remove `wallet_balance`, `needs_consent`; level may be `staff`; add `has_bank_account boolean` |
| `system_settings` V2 columns (`image_*`, `payment_timeout_*`, `topup_*`, `refund_window_days`, `ai_chat_enabled`), `app.apply_image_limit`, `get_public_settings` | **NOT ported** — escrow has its own (`product_image_*`, `payment_expiry_minutes`, `get_upload_limits`) |
| V2 `public.payments` (uuid, slip/PromptPay), `payment_settings`, `svc_confirm_payment`, `admin_resolve_payment`, `svc_expire_stale_orders`, `app.wallet_apply`, `app.apply_refund`, wallet/orders/shipping/AI/secrets(Vault)/push/consent objects, V2 `orders` columns | **NOT ported — would clash with escrow `public.payments` (serial id, bank QR) and the no-wallet decision.** `svc_secret_*` skipped (Thailand Post key stays an Edge env secret) |
| `admin_set_user_level` | escrow DROPs+recreates it in `20261015`; V2 has no equivalent. Wrapper added here (C.1 row 19); do **not** re-create the old body |
| `public.users.wallet_balance`, `wallet_transactions` | kept for history; no client grants after cutover (owner/admin select only) |

### B.3 Clash checklist for implementers
`payments` / `payouts` / `user_bank_accounts` / `stock_movements` exist (escrow) — never `create table if not exists public.payments` from V2. `admin_set_user_level`, `create_order`, `get_payment` etc. are escrow-owned: the new migrations only **add overloads**, they never `drop function` an escrow signature (cutover only revokes; contract only renames/revokes). `_restock_order(integer)` is the single exception: `create or replace` with the same signature (C.3).

### B.4 New helper definitions (exact)

```sql
app.current_username() returns text      -- select username from public.users where id = app.current_user_id()
app.is_staff() returns boolean           -- level::text in ('staff','admin') for current user (NO 'staff' enum literal: ALTER TYPE ADD VALUE rule)
app.require_user()  returns integer      -- v := app.current_user_id(); null -> RAISE ERRCODE '28000' MESSAGE 'กรุณาเข้าสู่ระบบ' DETAIL 'NOT_AUTHENTICATED'
app.require_staff() returns text         -- require_user + level in (staff,admin) else ERRCODE '42501' MESSAGE 'เฉพาะเจ้าหน้าที่หรือผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้'; returns username
app.require_admin() returns text         -- require_user + level='admin' else 42501 'เฉพาะผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้'
public.svc_session_user(p_auth_user_id uuid, p_session_id uuid) returns table(user_id int, username text, level text)
   -- same predicate as app.current_user_id(): users.auth_user_id=p_auth_user_id AND status='active' AND exists(auth_sessions_2fa s join auth.sessions a ... s.session_id=p_session_id AND s.auth_user_id=p_auth_user_id)
   -- service_role/owner only. Used by Express (E.1) and Edge if needed.
```
All `app.*` / `svc_*`: `security definer`, `set search_path = ''`, fully-qualified names. Wrappers: `security definer set search_path = public, pg_temp`. `app.*` helpers granted to `anon, authenticated`; `require_*` granted to `authenticated` only (they are called from definer wrappers, so grants matter only for direct use).

---

## C. RPC conversion table

### C.1 Pattern & table

Wrapper template (same name, no identity param, new overload; the old overload is called with the verified id and re-checks level itself):
```sql
create or replace function public.staff_receive_order(p_order_id integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
begin return public.staff_receive_order(p_order_id, app.require_user()); end $$;
revoke all on function public.staff_receive_order(integer) from public, anon;
grant execute on function public.staff_receive_order(integer) to authenticated;
```
Never use `service_role` grants on wrappers. **SQL callers/tests must use named arguments** (`get_stock_movements(p_product_id => 5)`): positional `(int,int)` calls become ambiguous between old/new overloads during expand. PostgREST resolves by argument-name set and is fine.

| # | Function (escrow / 0200 / legacy) | Old signature | New signature (identity from JWT) | Check replacing old | Grants new / old after cutover | Callers to update |
|---|---|---|---|---|---|---|
| 1 | `create_order` | `(p_user_id, p_items, p_promo_code, p_shipping_address, p_delivery_method)` | `(p_items jsonb, p_promo_code text default null, p_shipping_address text default null, p_delivery_method text default 'school')` | `app.require_user()`; **new** pre-check: every product `status='อนุมัติ'` (else Thai error) after `SELECT … FOR SHARE` on the products — fixes finding (3); delegates to old body | authenticated / old: revoked | `cart/index.tsx` ~267 |
| 2 | `get_payment` | `(p_payment_id, p_user_id)` | `(p_payment_id integer)` | owner = `app.require_user()`; wrapper also adds `order_nos` array to the JSON (frontend reads `order_nos`, SQL returns `orders`) | authenticated | `payment/[id].tsx` ~59 |
| 3 | `get_seller_orders` | `(p_seller_username)` (**anon-callable, no check**) | `()` | seller = `app.current_username()`; wrapper passes it to old body — fixes finding (1). Old `(text)` revoked from **all** client roles at cutover | authenticated only | `open-shop/orders.tsx` ~89 |
| 4 | `seller_confirm_order` | `(p_order_id, p_seller_username)` | `(p_order_id integer)` | username from JWT | authenticated | `orders.tsx` ~113 |
| 5 | `seller_mark_dropoff` | same | `(p_order_id integer)` | idem | authenticated | `orders.tsx` ~113 |
| 6 | `buyer_confirm_received` | `(p_order_id, p_user_id)` | `(p_order_id integer)` | `require_user()` | authenticated | `history/index.tsx` ~123, `order/track/[id].tsx` ~192 |
| 7 | `request_return` | `(p_order_id, p_user_id, p_reason)` | `(p_order_id integer, p_reason text)` | `require_user()` | authenticated | `components/ReturnRequestModal.tsx` ~55 |
| 8 | `get_my_bank_account` | `(p_user_id)` | `()` | `require_user()` | authenticated | `account/bank-account.tsx` ~23, `open-shop/orders.tsx` ~75 |
| 9 | `upsert_my_bank_account` | `(p_user_id, p_bank_code, p_account_no, p_account_name)` (**payout theft**, finding 2) | `(p_bank_code text, p_account_no text, p_account_name text)` | `require_user()`; wrapper adds: rate limit 5 changes/day via `private.rate_limits`, audit `bank_account.changed` (last4 only) via trigger `app.audit_bank_change`; old overload revoked from clients | authenticated | `bank-account.tsx` ~59 |
| 10 | `create_ticket` (legacy, not in repo; live signature **VERIFY**) | `(p_user_id, p_type, p_subject, p_message)` | `(p_type text, p_subject text, p_message text)` | `require_user()`; ticket_no format stays `'TK-'||lpad(id,5,'0')` | authenticated | `help-center/report-problem.tsx` ~39 |
| 11 | `get_my_profile` (new) | — | `()` returns json | `require_user()` | authenticated | AuthContext |
| 12 | `get_upload_limits` (0200) | `()` | unchanged | none (non-sensitive) | **anon + authenticated** (only anon-callable RPC) | unchanged |
| 13 | `get_pickup_orders` | `(p_staff_user_id)` | `()` | `require_staff()` (staff or admin) | authenticated | `staff/index.tsx` ~66 |
| 14 | `staff_receive_order` | `(p_order_id, p_staff_user_id)` | `(p_order_id integer)` | `require_staff()` | authenticated | `staff/index.tsx` ~95 |
| 15 | `staff_reject_order` | `(p_order_id, p_staff_user_id, p_reason)` | `(p_order_id integer, p_reason text)` | `require_staff()` | authenticated | `staff/index.tsx` ~127 |
| 16 | `cancel_order` | `(p_order_id, p_actor_user_id, p_reason)` | `(p_order_id integer, p_reason text default null)` | `require_staff()` | authenticated | `admin/orders/index.tsx` ~142 |
| 17 | `admin_resolve_return` | `(p_order_id, p_admin_user_id, p_decision, p_note)` | `(p_order_id integer, p_decision text, p_note text default null)` | `require_admin()`; wrapper sets GUC `plk.restock_reason='return_restock'` before delegating (ledger, C.3) | authenticated | `admin/orders` ~172 |
| 18 | `admin_set_auto_close` | `(p_order_id, p_admin_user_id, p_close_at)` | `(p_order_id integer, p_close_at timestamptz)` | `require_admin()` | authenticated | `admin/orders` ~198 |
| 19 | `admin_set_user_level` | `(p_admin_user_id, p_target_user_id, p_level)` | `(p_target_user_id integer, p_level text)` | `require_admin()`; wrapper adds: cannot change own level; audit via `audit_row_change` (users.level) | authenticated | `admin/users/index.tsx` ~138 |
| 20 | `admin_list_payouts` | `(p_admin_user_id, p_status)` | `(p_status text default null)` | `require_admin()` | authenticated | `admin/payouts` ~90 |
| 21 | `admin_retry_payout` | `(p_payout_id, p_admin_user_id)` | `(p_payout_id integer)` | `require_admin()`; audit | authenticated | `payouts` ~127 |
| 22 | `admin_mark_payout_paid` | `(p_payout_id, p_admin_user_id, p_reference)` | `(p_payout_id integer, p_reference text default null)` | `require_admin()`; audit (`payout.manual_paid`, amount, order) | authenticated | `payouts` ~158 |
| 23 | `admin_reconciliation` | `(p_admin_user_id, p_date)` | `(p_date date default null)` | `require_admin()` | authenticated | `payouts` ~91 |
| 24 | `seller_adjust_stock` (0200) | `(p_user_id, p_product_id, p_delta, p_reason, p_note)` | `(p_product_id integer, p_delta integer, p_reason text, p_note text default null)` | `require_user()` (old body decides owner/admin from level) | authenticated only; **old `(p_user_id,…)` overload was granted to anon in `…16000200` (guess a seller/admin id => adjust stock or use `admin_adjust`): `…000400` revokes it from `anon` immediately (no frontend caller exists yet), cutover revokes it from authenticated/service_role too** | `product-stock/index.tsx` (none yet — must use new signature when added) |
| 25 | `get_stock_movements` (0200) | `(p_user_id, p_product_id, p_limit)` | `(p_product_id integer, p_limit integer default 50)` | `require_user()` | authenticated only; old overload: anon revoked in `…000400`, rest at cutover (same as row 24) | same |
| 26–29 | new RPCs (file `…000450`) | — | `submit_shop_application(p_shop jsonb)`, `get_my_shop()`, `get_my_shop_followers()`, `admin_list_shop_requests(p_status text default null)`, `admin_review_shop(p_shop_id int, p_decision text, p_reason text default null)`, `admin_set_user_status(p_user_id int, p_status text, p_reason text default null, p_reset_email boolean default false)` | owner / `require_admin()`; suspend revokes sessions via `svc_revoke_user_sessions` | authenticated | apply/index/edit-shop/followers, approve-shops, admin/users (replaces direct `users.delete`) |

### C.2 Internal / service-only functions (no signature change)

| Function | Class | Rule |
|---|---|---|
| `_assert_staff(int)`, `_assert_admin(int)` | internal | **keep** (old impl bodies still call them with the verified id). No client grant (already revoked). Replaced at the *public edge* by `app.require_staff()/require_admin()` |
| `_restock_order`, `_create_payout`, `_refund_order` | internal | no grants; `_restock_order` body fixed (C.3) |
| `_apply_product_image_limit`, `_order_items_stock_context`, `_products_stock_ledger`, `guard_order_protected_columns` | trigger fns | unchanged. The guard's `current_user NOT IN (postgres, service_role, supabase_admin)` is now defense-in-depth: `authenticated` also has **no UPDATE grant** on `orders` |
| `release_order_payment`, `mark_order_handed_to_carrier`, `auto_complete_orders`, `set_payment_qr`, `confirm_payment`, `expire_payments`, `claim_payouts`, `complete_payout` | **service-only** | stay `REVOKE … FROM PUBLIC, anon, authenticated; GRANT … TO service_role`. Callers: Express as DB owner via `DATABASE_URL` (`confirm_payment`, `set_payment_qr`, `expire_payments`, `claim_payouts`, `complete_payout`); Edge `verify-shipment` as service client (`mark_order_handed_to_carrier`); `pg_cron` (`auto_complete_orders`, `expire_payments`); `release_order_payment` only from definer functions. Harness test asserts no client role has EXECUTE |
| new `svc_*` (rate limit, audit, challenge, 2fa bind, revoke sessions, resolve identifier, session_user, cleanup) | service-only | `REVOKE … FROM PUBLIC, anon, authenticated; GRANT … TO service_role` |
| `login_user`, `register_user` (legacy) | legacy | revoked from clients at cutover, dropped at contract; replaced by Edge `auth-flow` |
| `forgot_password_reset`, `adjust_wallet_balance` | legacy | revoked in hotfix; dropped at contract (current frontend `login/forgot-password.tsx` even displays a temporary password in clear text) |

### C.3 Harness findings -> fixes (each has a test)

| Finding | Fix |
|---|---|
| (1) HIGH `get_seller_orders` no permission check, anon-callable | row 3: identity from JWT; old `(text)` revoked from anon/authenticated/service_role at cutover; test: anon -> 42501, seller A sees only A's, buyer PII not returned to other shops |
| (2) HIGH `p_user_id` RPCs, `upsert_my_bank_account` payout theft | rows 1–25 wrappers + cutover revoke; row 9 extra rate-limit/audit; `user_bank_accounts` no table grants; optional P2: require 2FA `verified_at` within 30 min for bank change (open question Q6) |
| (3) MEDIUM `create_order` ignores `products.status` | row 1 pre-check (`status='อนุมัติ'`, share-locked) |
| (4) ledger: `_restock_order` writes `cancel_restock` w/o `order_id` | `create or replace public._restock_order(integer)` (same signature): loop per product, before each `UPDATE products` `set_config('plk.stock_order_id', order_id)` and `set_config('plk.stock_reason', coalesce(nullif(current_setting('plk.restock_reason',true),''),'cancel_restock'))`; `admin_resolve_return` wrapper sets `plk.restock_reason='return_restock'` (transaction-local); cancels/rejects/expiry keep the default `cancel_restock` but now carry `order_id`. Harness asserts `stock_movements.order_id` is non-null for refund/cancel/expire restocks and `reason='return_restock'` for return refunds. Optional: same GUCs in `confirm_payment` revive path (service fn, low priority) |

---

## D. RLS (cutover file)

Common: `alter table … enable row level security`; `revoke all … from anon, authenticated` then grant minimum; policies call `(select app.current_user_id())`, `(select app.current_username())`, `(select app.is_admin())`. Sequences: grant usage only where client inserts.

| Table | Grants (authenticated unless noted) | Policies |
|---|---|---|
| `users` | select cols: `id, username, created_at, level, status, first_name, last_name, address, email, phone, avatar_url, sub_district, district, province, house_number, village, soi, road, postal_code, email_verified_at, legacy_needs_email, updated_at` (**no `password_hash`, no `wallet_balance`, no `auth_user_id`, no `signup_bound_at`**); update cols: `first_name, last_name, phone, avatar_url, address, sub_district, district, province, house_number, village, soi, road, postal_code` (**no `email`, `username`, `level`, `status`**). anon: nothing | select: own row or admin; update: own row or admin (admin edits other users' profile fields; admin email edit removed from UI, Q5). No delete (admin uses `admin_set_user_status`) |
| `products` | anon+auth select; auth insert `(name, price, sale_price, image_url, stock, description?)`, update `(name, price, sale_price, image_url, description, status, is_promoted)` (**no `stock` update** -> `seller_adjust_stock`), delete | select: `status='อนุมัติ'` or `added_by = current_username` or admin. insert/update/delete: own (`added_by = current_username`) or admin; delete only if no `order_items` reference. **Guard trigger** (cutover file): BEFORE INSERT forces `added_by := app.current_username()` (admin may set), forces `status` from `system_settings.auto_approve_products`, BEFORE UPDATE rejects change of `status/is_promoted/added_by/stock` unless `app.is_admin()` |
| `v_products_with_shop` (view) | select anon+auth | re-create as definer view with `where p.status='อนุมัติ' or p.added_by=(select app.current_username()) or (select app.is_admin())`, same columns (**dump live definition first, VERIFY**) |
| `shops` | select cols except `id_card_url, selfie_url, farmer_registration_url, age, reason`; update `(shop_name, category, description, address, member_count)` — status/reason only via `admin_review_shop` | select: `status='approved'` or own or admin (anon allowed for approved); update: own or admin. Insert via `submit_shop_application` |
| `shop_members` / `shop_followers` / `shop_videos` | as V2 §13 | members: shop owner or admin (all); followers: select own/shop owner/admin, insert own to approved shops, delete own (shop owner removing a follower: policy extension `shop owner`); videos: select approved/own/admin, write shop owner or admin. Follower names via `get_my_shop_followers()` (users RLS blocks the join) |
| `orders` | select only (all cols) | select: buyer (`user_id = current_user_id`) or admin or seller (`seller_username = current_username` and `status<>'pending_payment'` and not `(status='cancelled' and escrow_status is null and payment_id is not null)`). Staff via `get_pickup_orders` only. **No insert/update/delete grants** |
| `order_items` | select | via visible parent order (buyer/seller/admin) |
| `payments` | **none** | RLS on, zero policies (RPC `get_payment`; Express as owner) |
| `payouts` | **none** | idem (`admin_list_payouts` masks account no to last 4) |
| `user_bank_accounts` | **none** | idem; account numbers readable only by owner through `get_my_bank_account()` and by admin through masked list / Express CSV (full numbers, admin-only, audited) |
| `stock_movements` | **none** | RPC only (already) |
| `tickets` | select | own or admin; update admin (resolve); insert only via `create_ticket` / `request_return` |
| `conversations`, `messages` | conv: select/insert own, update `(updated_at)` own or admin; msgs: select own-conv or admin; insert `sender_type='user'` in own conv, or `'admin'` by admin; update `(is_read)` | per V2 §9–10 (+ own `updated_at` update because `chat/index.tsx:106` touches it) |
| `promo_codes`, `home_banners`, `popular_products` | select anon+auth (active/non-expired for promos/banners), write admin | per V2 §6,7,14 |
| `system_settings` | select anon+auth (non-secret only: fees, expiry, maintenance, version policy, image limits), update admin | per V2 §8 **plus CHECK ranges** (`home_delivery_fee 0..1000, home_auto_close_days 1..60, school_auto_close_days 1..30, payment_expiry_minutes 5..120`) so a hijacked admin cannot set absurd values |
| `wallet_transactions` | select | own or admin (history only) |
| `audit_log` | select | admin |
| `private.*` | none | schema not exposed |
| notifications / chat-push tables | n/a in this branch | when added follow the `own or admin` pattern |
| `storage.objects` | V2 policies (D.1 of V2) | `private-docs` read: owner folder or admin **and** 2FA; shop ID-card/selfie/farmer docs go to `private-docs` (path stored in the existing `shops.*_url` columns; admin screen uses `createSignedUrl`, TTL 300 s); legacy `uploads`: restrictive policies block insert/update/delete from client roles, public read kept; legacy files copied by `admin-migrate documents` (manual script, WP-7) |

Post-cutover self-check block (V2 §18): `raise warning` listing public tables without RLS; harness asserts the list is empty.

---

## E. Express payment server (`plookpinto-backend`)

### E.1 Auth middleware (`src/auth.ts`, new; DB access via new `src/db.ts` so tests can inject a pool and the `server.js`<->`routes.js` import cycle disappears)

1. `Authorization: Bearer <access_token>` required (else 401 `{success:false,error:'กรุณาเข้าสู่ระบบ'}`).
2. Verify JWT with `jose`: preferred `createRemoteJWKSet(new URL(SUPABASE_URL + '/auth/v1/.well-known/jwks.json'))`, `issuer = SUPABASE_URL + '/auth/v1'`, `audience = 'authenticated'`, reject expired; fallback HS256 with `SUPABASE_JWT_SECRET` if the project still uses the legacy secret (**VERIFY which signing keys the project uses**). Alternative implementation (documented, not default): `supabase.auth.getUser(token)` (adds one network call per request).
3. Resolve the user with **one SQL**: `select * from public.svc_session_user($1::uuid, $2::uuid)` (`sub`, claim `session_id`). Returns nothing => 401 (not 2FA-elevated, session revoked, user suspended/unknown). Because it re-checks `auth.sessions` + `auth_sessions_2fa` on every request, sign-out/suspension is immediate even though the JWT lives 15 min.
4. `req.auth = { userId, username, level }`. `requireAdmin` = `level==='admin'`.
5. Never read `user_id` from body/query/params for authorization (accept and ignore for one release for backward compatibility with old clients, log a warning).
6. Add `express-rate-limit` (per IP 120/min; per user 30/min on QR/status), `cors({origin: allowlist})` (native app needs none), drop `rawBody` only if unused by webhooks (keep if adapters verify signatures). Fail startup in production when `SUPABASE_URL`/JWKS config or `PAYMENT_WEBHOOK_TOKEN` is missing.

### E.2 Endpoint rules

| Endpoint | New rule | Change |
|---|---|---|
| `GET /api/payments/config` | auth required (any user) | returns `{provider, mock}` only |
| `POST /api/payments/checkout/:paymentId/qr` | Bearer; `payment.user_id` must equal `req.auth.userId` else 403 | `userIdOf(req.body.user_id)` -> `req.auth.userId`; `getOrCreateQr(paymentId, String(userId))` signature unchanged |
| `GET /api/payments/checkout/:paymentId/status` | Bearer; same ownership | drop `?user_id=`; per-payment 5 s inquiry throttle kept |
| `POST /api/payments/webhook/:provider` | **no Bearer** (server-to-server). Token **mandatory** (`PAYMENT_WEBHOOK_TOKEN`; today absent token = open), `timingSafeEqual`, optional `WEBHOOK_ALLOWED_IPS`, provider signature check where the adapter supports it (SCB/KPGW **VERIFY**); still hint-only: always inquiry then `confirm_payment` | token required; body size limit |
| `POST /api/payments/mock/:paymentId/pay` | only when `PAYMENT_PROVIDER=mock` **and** `ALLOW_MOCK_PAY=true` **and** `NODE_ENV!=='production'`; Bearer + ownership | was open to anyone |
| `GET /api/payments/admin/payouts/export.csv?admin_user_id=` | replaced by two calls: `POST /admin/payouts/export-link` (Bearer, admin, body `{status}`) -> `{url}` with random 32-byte one-time token valid 60 s (in-memory/`private` table); `GET /admin/payouts/export.csv?t=<token>` consumes it (browser `Linking.openURL` cannot send headers). Both audited (`svc_write_audit`) | admin id no longer in URL |
| Worker (`payoutTick`, `expiryTick`) | internal, no HTTP | unchanged; uses `claim_payouts/complete_payout/expire_payments/confirm_payment` as owner |
| `/uploads` static + `app.use('/api', totalRoutes)` (all legacy controllers: login, register, users, products, shops, tickets, promo, chat, system-settings, banners) | **remove** | see E.3 |

### E.3 Legacy Express controllers
Grep of the frontend shows the only `fetch(` is `lib/payments.ts`; the app already talks to Supabase directly (memory note + `docs/PAYMENT_SPEC.md`). The legacy router runs with the postgres pool (bypasses RLS), uses `bcryptjs` against `password_hash`, lets anyone `PUT /system-settings`, list/delete users, etc. => **delete the mount in `server.tsx`, delete `routes.tsx` and `controllers/*` (incl. dead `orderController`, `walletController`) and `uploads/`, remove `multer`, `bcryptjs`** at cutover. Open question Q4: confirm no other client (web admin) uses them; otherwise secure with the same middleware instead of deleting.

### E.4 DB role
Phase 1: `DATABASE_URL` stays the owner role (RLS-exempt, can run service functions). Hardening (optional P2): dedicated login role `payment_server` with `EXECUTE` on the 8 service functions + `svc_session_user`/`svc_write_audit`, `SELECT` on `payments, payouts, orders, user_bank_accounts`, `UPDATE (provider, provider_ref) ON payouts` (worker.ts:118 does a direct update).

---

## F. Frontend (`plookpinto-frontend`, Expo 57)

### F.1 Files to port / adapt

| New / changed file | Source | Adaptation |
|---|---|---|
| `src/lib/secureStorage.ts` | V2 verbatim (LargeSecureStore, `purgeLegacySessionKeys`) | deps: add `expo-crypto` (`npx expo install expo-crypto` -> SDK 57 version), `aes-js`, `@types/aes-js`; `@react-native-async-storage/async-storage 2.2.0` and `expo-secure-store ~57` already present |
| `src/lib/supabase.ts` | V2 + current | `auth:{storage:LargeSecureStore,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}`, AppState start/stopAutoRefresh; keep `uploadLocalFile(uri, folder, contentType)` as shim -> `uploadPublicFile`; add `uploadPublicFile`, `uploadPrivateFile`, `getSignedUrl`; paths `<auth.uid()>/<category>/<uuid>.<ext>`; keep `import 'react-native-url-polyfill/auto'` and `expo-file-system/legacy` |
| `src/lib/api/core.ts` | V2 (`callRpc`, `callEdge`, `ApiError`) | map RPC errors by `error.code` (`28000`->NOT_AUTHENTICATED, `42501`->FORBIDDEN) and keep Thai `error.message` as message |
| `src/lib/api/auth.ts` | V2 | **strip consent** (`AuthConsentVersions`, `accepted_*` fields) |
| `src/lib/session.ts` | V2 | remove `clearPersistedCart` coupling issues; keep `getSession/clearSession/signOutEverywhere/fetchCurrentUserLevel` |
| `src/context/AuthContext.tsx` | V2 | remove `unregisterCurrentDevice` (push is V3); keep bind-pending/generation guards |
| `src/types/api.ts` | V2 subset | `Profile` (no `wallet_balance`, no `needs_consent`), auth I/O types |
| `src/lib/errors.ts` | V2 subset | `toThaiMessage` for auth codes |
| `src/app/(tabs)/login/{index,verify-otp,add-email,forgot-password}.tsx`, `register/index.tsx` | V2 | strip consent UI/`/legal/*` links; register gets **email** field; forgot-password becomes 2-step OTP (`recover_start`/`recover_complete`) and the temporary-password alert is deleted; keep NativeWind/`font-ibm` styling and existing header pattern; use `expo-router` `useLocalSearchParams` as V2 |
| `src/app/(tabs)/_layout.tsx` | current | wrap `<AuthProvider>` around `<CartProvider>` |
| `src/lib/payments.ts` | current | F.3 |
| `src/context/CartContext.tsx` | current | cart is kept in SecureStore (2 KB limit) -> move to AsyncStorage as V2 |

### F.2 Call sites passing identity (snapshot line numbers; re-grep `getItemAsync\('(userId|username|userLevel|userToken)'\)|p_(user|staff|admin|actor|seller)`)

| File:line | Today | Replacement |
|---|---|---|
| `account/bank-account.tsx:21-23,57-60` | `get_my_bank_account({p_user_id})`, `upsert_my_bank_account({p_user_id,…})` | no id args |
| `account/edit-address.tsx:55-64,103`, `account/manage-account.tsx:31-55,102` | `.eq('username', storedName)` + `SecureStore userId` | `.eq('id', profile.id)` from `useAuth()`; **remove email edit**; drop `setItemAsync('userId')` |
| `account/index.tsx:20-22,28,41,58` | `userToken/username/userId` login check | `useAuth().status/profile` |
| `account/settings.tsx:70-80` | deletes 4 SecureStore keys | `signOut()` / `signOut({everywhere:true})` from `useAuth` |
| `account/open-shop/add-product.tsx:26,32,121,124` | `added_by = storedName`; update incl. `stock` | omit `added_by` (trigger sets it); stock edits via `seller_adjust_stock` |
| `account/open-shop/apply.tsx:72,82,155,168,172-174` | upsert `shops` with `user_id`, `uploadLocalFile('shops')` | `submit_shop_application` RPC; docs via `uploadPrivateFile('shop-docs')` |
| `account/open-shop/edit-shop.tsx:28-38,73-82`, `open-shop/index.tsx:16-25` | `.eq('user_id', storedId)` | `get_my_shop()` / own-row update |
| `account/open-shop/followers.tsx:26-47,78-81` | nested `users(...)` join | `get_my_shop_followers()` RPC |
| `account/open-shop/manage.tsx:55-68,94`, `members.tsx:31-43,67,93`, `videos.tsx:44-49,82,84,108` | username/userId filters | `profile.username/id` (RLS enforces) |
| `account/open-shop/orders.tsx:73-75,86-89,113` | `get_my_bank_account({p_user_id})`, `get_seller_orders({p_seller_username})`, seller RPCs with `p_seller_username` | no identity args |
| `account/open-shop/scan-tracking.tsx:33-36` | invoke `verify-shipment` with `seller_username` | body `{order_id, tracking_number}` only (JWT attached automatically by `functions.invoke`) |
| `admin/_layout.tsx:20-48` | `userToken/userId` + `users.select('level')` + caches level | `useAuth().profile.level === 'admin'` (server-trusted); delete `userLevel` cache |
| `admin/orders/index.tsx:139-142,169-172,195-198` | `p_actor_user_id/p_admin_user_id` | drop |
| `admin/payouts/index.tsx:86-91,124-127,155-158,173-175` | `p_admin_user_id`; CSV `?admin_user_id=` | drop; CSV via `export-link` (F.3) |
| `admin/users/index.tsx:136-139,168,232-238` | `admin_set_user_level({p_admin_user_id,…})`, `users.delete`, update incl. `email` | `admin_set_user_level({p_target_user_id,p_level})`; replace delete with `admin_set_user_status`; drop `email` from payload |
| `admin/approve-shops/index.tsx:62,101` | direct `shops` read/update | `admin_list_shop_requests` / `admin_review_shop`; docs via `getSignedUrl` |
| `cart/index.tsx:132-138,254-267` | `users.select(...).eq('id',userId)`; `create_order({p_user_id,…})` | own-row select via `profile.id`; `create_order` without `p_user_id` |
| `chat/index.tsx:41-51,60-70,101,106` | `conversations.eq('user_id', userId)`, insert `{user_id}` | `profile.id` (RLS enforces own) |
| `help-center/report-problem.tsx:30-39` | `create_ticket({p_user_id,…})` | no `p_user_id` |
| `history/index.tsx:89-94,119-123` | `orders.eq('user_id', userId)`, `buyer_confirm_received({p_user_id})` | RLS returns own orders (keep filter on `profile.id`); RPC w/o id |
| `order/track/[id].tsx:166,188-192` | same | same |
| `payment/[id].tsx:55-61,~84,~99` | `get_payment({p_user_id})`, `requestQr(id,userId)`, `getPaymentStatus(id,userId)` | `get_payment({p_payment_id})`, `requestQr(id)`, `getPaymentStatus(id)` |
| `staff/index.tsx:58-66,93-95,125-127` | `userLevel` cache + `p_staff_user_id` | `profile.level in (staff,admin)` guard; RPCs w/o id |
| `components/ReturnRequestModal.tsx:51-55` | `p_user_id` | drop |
| `login/index.tsx:24-44`, `login/forgot-password.tsx:21`, `register/index.tsx:33` | `login_user/forgot_password_reset/register_user` RPCs + SecureStore | `auth-flow` actions (F.1) |
| `uploadLocalFile` users: `manage-account.tsx:110`, `add-product.tsx:125`, `apply.tsx:172-174`, `videos.tsx:82`, `admin/settings/index.tsx:108`, `admin/users/index.tsx:238` | public `uploads` bucket | shim keeps working; migrate to `uploadPublicFile(bucket,category)`; private docs -> `uploadPrivateFile` |

### F.3 Payment server calls
`lib/payments.ts` `request()` gets the token: `const {data}=await supabase.auth.getSession(); headers.Authorization = 'Bearer '+data.session.access_token` (supabase-js auto-refreshes; on HTTP 401 call `supabase.auth.refreshSession()` once and retry; second 401 -> `signOut` + route `/login`). New signatures: `requestQr(paymentId)`, `getPaymentStatus(paymentId)`, `mockPay(paymentId)`, `getPaymentConfig()` (now authenticated), `exportPayoutsCsvUrl(status)` -> `POST /payments/admin/payouts/export-link` -> `Linking.openURL(url)`. Remove `user_id` from every body/query.

---

## G. Edge Functions

* Port from V2 (use `cp`, then edit): `supabase/functions/_shared/{http,errors,validate,clients,deps,auth,ratelimit,audit}.ts`, `auth-flow/index.ts` (890 lines), `admin-migrate/index.ts`, plus new `supabase/config.toml`:
  `[functions.auth-flow] verify_jwt=false`, `[functions.admin-migrate] verify_jwt=false` (own checks), `[functions.verify-shipment] verify_jwt=true`; keep `project_id` from V2.
* `auth-flow` edits: delete V3 consent code (helpers `getCurrentLegalVersions/readAcceptedVersions/assertAcceptedCurrent`, consent branches in `doRegister`, `doSignupComplete` (`svc_record_consents`), `doLoginComplete`, `needs_consent`); leave comments `// CONSENT HOOK:` at those three places. `_shared/auth.ts` `Profile`: remove `needs_consent`, `wallet_balance`; `level: 'user'|'staff'|'admin'`. Add `max_upload`-style maintenance check unchanged (`system_settings.is_maintenance_mode`).
* `admin-migrate`: keep `users` (+ `dry_run` default true) and a trimmed `backfill_check` (users without `auth_user_id`, duplicate `lower(username)`/`lower(email)`, orders whose `seller_username` has no user, `password_hash` prefix histogram); `documents` becomes "copy `shops.*_url` files from `uploads` to `private-docs` and rewrite the columns to paths" (V2 `shop_documents` table does not exist here).
* `verify-shipment` changes (keeps its `{success,error,...}` response shape which `scan-tracking.tsx` reads):
  1. `verify_jwt=true` (deploy without `--no-verify-jwt`; update `docs/DISCUSSION.md` "การนำขึ้นระบบจริง" line);
  2. build a user client from the `Authorization` header and call `get_my_profile` (this enforces 2FA elevation); 401 on failure;
  3. ownership: `order.seller_username === profile.username` (case-sensitive, from DB) — **ignore** `body.seller_username`; admin override not allowed;
  4. rate limit via `svc_rate_limit_hit('ship:user:<id>', 60, 10)` fail-closed; audit `shipment.verified` (order_id, tracking last4);
  5. service client only for the order read and `mark_order_handed_to_carrier` (service_role grant unchanged); keep TRACKING_PATTERN and Thailand Post call.

---

## H. Tests

Harness extension (`supabase/tests/pglite/run.mjs`, owner WP-6): stages `migrations -> smoke_0*/1*` (pre-cutover; existing 34 tests must still pass, proving expand compatibility) `-> apply supabase/cutover/*.sql -> smoke_2*` `-> (--contract) apply supabase/manual/20270101*.sql -> smoke_3*`; `--second-pass` also re-applies cutover; stubs already provide `auth.users/sessions/jwt()/uid()`; add helper `pg_temp`/permanent test fn `test_login_as(username, elevated boolean default true)` that inserts `auth.users` + `auth.sessions` (+ `private.auth_sessions_2fa` when elevated), sets `request.jwt.claims` `{sub, role:'authenticated', session_id}` and `set local role authenticated`; `test_logout()` resets.

| File | Cases (each `TESTn PASSED`) |
|---|---|
| `smoke_20_auth_helpers.sql` | non-elevated session => `app.current_user_id()` NULL and `get_my_profile` raises 28000; elevated => id; deleting the `auth.sessions` row revokes at once; suspended user => NULL; `require_staff/admin` matrix (user/staff/admin); trigger `on_auth_user_created`: legacy link via `app_metadata.legacy_user_id`, new signup row, invalid/duplicate username raises; `svc_resolve_login_identifier` exact match only (`%`/`_` do not wildcard); `svc_session_user` same answers as `app.current_user_id()`; rate limit counts/cleanup |
| `smoke_21_identity_rpcs.sql` (pre-cutover, wrappers) | **identity spoofing impossible**: user A calls every wrapper while owning data of B — acts only on A; calling wrapper without session => 28000; `create_order` for status≠'อนุมัติ' product rejected; `get_payment` of other's payment rejected; seller S2 cannot confirm S1's order; `get_seller_orders()` only own; bank account upsert affects caller only + audit row + rate limit; staff gate (`get_pickup_orders` as user => 42501, staff ok, admin ok); admin gate (`admin_list_payouts` as staff => 42501); `admin_set_user_level` self-change blocked; `admin_resolve_return(refund)` writes `stock_movements.reason='return_restock'` with `order_id`; escrow flows (smoke_00 scenarios) re-run through wrappers end to end |
| `smoke_22_rls_cutover.sql` (post-cutover) | `has_function_privilege`: authenticated/anon have **no** EXECUTE on all old `p_user_id` overloads, legacy `login_user/register_user/create_ticket`, and on every service function (loop over a list); old `get_seller_orders(text)` as anon => 42501; anon `select * from users` => 42501; authenticated `select password_hash` => 42501 (column) and `select *` returns only own row (admin: all); `payments/payouts/user_bank_accounts/stock_movements` select/insert as authenticated => 42501; orders: buyer sees own only, seller sees own non-pending, other seller none, staff none (RPC only), `update orders set status` => 42501; `order_items` follow; products: insert with foreign `added_by` is rewritten to own, seller cannot set `status/is_promoted/stock`, admin can; `v_products_with_shop` hides unapproved from anon; `promo_codes/system_settings/home_banners` writes denied to non-admin; tickets own only; conversations/messages cross-user denied; storage `private-docs` foreign folder denied, own allowed, only with elevated session; self-check function lists zero tables without RLS |
| `smoke_23_pii_money.sql` | `password_hash` never appears in any grant (`information_schema.column_privileges` for anon/authenticated); bank account numbers: authenticated cannot read table, `get_my_bank_account` owner only, `admin_list_payouts` masks; `audit_log` select admin only |
| `smoke_30_contract.sql` (`--contract`) | contract script runs; wrappers still work; `password_hash` column gone; second run idempotent |

Express unit tests (`node --test` via `tsx --test`, no network): `jose` local JWKS + injected stub pool: no header/garbage/wrong signature/expired/wrong `aud`/wrong `iss` => 401; valid JWT but `svc_session_user` returns 0 rows => 401; valid => `req.auth`; QR/status ignore body/query `user_id` and return 403 for another user's payment; webhook: works without Bearer, 401 without/with wrong token, still calls inquiry (provider stub) before `confirm_payment`; mock-pay 404 unless flags set; export-link admin only and token one-time/expiring; legacy route paths return 404. Edge: Deno test for `verify-shipment` ownership using a stubbed client (optional).

---

## I. Work packages (each ≤ ~800 output lines; implementer Haiku, reviewer Sonnet — security-critical WP-1/5/8 recommend Sonnet-high review; **copy V2 files with `cp`/`sed` and apply listed edits instead of retyping**)

Source read-only: `E:\PlookPinto\plookpinto` (branch `feature/school-ops-v3`). Ownership is disjoint by file. Dependencies: WP-1 -> {2,3,4,7,8}; {2,3,4} -> 5 -> 6; WP-9 -> {10,11,12}; frontend WPs must start from the tree **after** the concurrent frontend bug-fix agents merge.

| WP | Owner area | Files (exclusive) | Depends | Acceptance |
|---|---|---|---|---|
| **1 SQL-A** | hotfix + foundation | `migrations/20261017000100_auth_hotfix.sql`, `…000200_auth_foundation.sql` | — | applies after `…16000200`, idempotent (`--second-pass`), no clash (B.3), helper/require/session_user as B.4, svc fns grants service_role only, `password_hash` ungranted, smoke_00/10/11 still green |
| **2 SQL-B1** | buyer/seller wrappers | `…000300_auth_identity_rpcs.sql` | 1 | rows 1–12 of C.1 present with exact signatures/grants, `_restock_order` fix + `create_order` status check, tests of WP-6 pass |
| **3 SQL-B2** | staff/admin/stock wrappers | `…000400_auth_identity_rpcs_staff_admin.sql` | 1 | rows 13–25 incl. self-demotion guard, audits, GUC for return restock |
| **4 SQL-B3** | shop/user RPCs, storage, cron | `…000450_auth_shop_user_rpcs.sql`, `…000500_auth_storage.sql`, `…000600_auth_cron.sql` | 1 | rows 26–29, buckets+policies verbatim, cron guarded |
| **5 SQL-C** | cutover/rollback/contract | `supabase/cutover/20261017000900_auth_cutover_rls.sql`, `supabase/cutover/rollback_auth_cutover.sql`, `supabase/manual/20270101000000_auth_contract.sql`, `supabase/manual/legacy_auth_import.sql` | 2,3,4 | every D row implemented, guard triggers, revokes loop over old overloads (by `pg_proc`, signature-agnostic like V2 hotfix), self-check lists no table without RLS, idempotent |
| **6 Tests** | harness | `supabase/tests/pglite/run.mjs` (stages), `smoke_20..23,30_*.sql`, helper SQL | 5 | `node run.mjs --second-pass --smoke --cutover --contract` exit 0; all H cases present; counts reported |
| **7a Edge-shared** | `supabase/functions/_shared/*` (8 files), `supabase/config.toml`, `verify-shipment/index.ts` | `cp` + edits G | 1 | verify-shipment rejects missing/foreign JWT & foreign seller (manual curl notes in header) |
| **7b Edge-auth** | `auth-flow/index.ts`, `admin-migrate/index.ts` | `cp` + consent strip + trimmed actions | 1,7a | `deno check` passes, no `consent`/`legal` token left except `CONSENT HOOK` comments |
| **8 Express** | `plookpinto-backend/src/{auth.ts,db.ts,server.tsx,payments/routes.ts,payments/service.ts,payments/worker.ts}` (import `pool` from `db.ts`), delete `routes.tsx`, `controllers/*`, `uploads/`; `package.json` (+`jose`,`express-rate-limit`, tests, −`bcryptjs`,`multer`), `src/__tests__/*`, `docs/PAYMENT_SERVER_SETUP.md` §7–8 + `.env.example` (`SUPABASE_URL`, `SUPABASE_JWT_SECRET?`, `ALLOW_MOCK_PAY`, `WEBHOOK_ALLOWED_IPS`, `CORS_ORIGINS`) | 1 | E.2 table implemented; tests green; `npm run typecheck` clean |
| **9 FE-lib** | `src/lib/{secureStorage,supabase,session,payments,errors}.ts`, `src/lib/api/{core,auth}.ts`, `src/types/api.ts`, `src/context/{AuthContext,CartContext}.tsx`, `src/app/(tabs)/_layout.tsx`, `package.json` deps | — | app boots signed-out; `typecheck` clean; payments requests carry Bearer |
| **10 FE-auth** | `login/{index,verify-otp,add-email,forgot-password}.tsx`, `register/index.tsx` | 9 | full login/register/recover flows against staging; no `userToken`/`SecureStore userId` writes |
| **11 FE-user** | buyer/seller screens: `account/*` (except settings handled here too), `open-shop/*`, `cart`, `chat`, `history`, `order/track`, `payment`, `help-center`, `ReturnRequestModal`, `product-stock` | 9 | F.2 rows for these files; grep for `p_user_id|p_seller_username|getItemAsync('userId')` finds nothing in them |
| **12 FE-admin** | `admin/*` (all incl. `_layout`, `approve-shops`, `payouts`, `users`, `orders`, `settings`), `staff/index.tsx`, `components/BottomNavigation.tsx` if it reads SecureStore | 9 | F.2 rows; admin/staff guards use `useAuth().profile.level` |
| (13) Docs | folded into WP-8/6: update `docs/DISCUSSION.md` (remove the two "ความปลอดภัย [ยังไม่แก้]" items when done), `docs/INTEGRATION-NOTES.md` §2 contract table | — | — |

---

## J. Risks / VERIFY / open questions

### J.1 VERIFY on the real Supabase project (cannot be tested here)
1. **Custom SMTP** (built-in sender is heavily rate limited) + Thai templates showing `{{ .Token }}`; OTP length 6, expiry 600 s; "Confirm email" ON; Magic Link template used for login OTP.
2. GoTrue admin `createUser({password_hash})` accepts the legacy bcrypt (`$2a/$2b`; `$2y$` rewritten) and `.invalid` synthetic domain (fallback domain `@legacy.plookpinto.local`, or `supabase/manual/legacy_auth_import.sql`). Run `select left(password_hash,4),count(*) from users group by 1` first; also count users with null/invalid/duplicate emails and `lower(username)` duplicates (unique index falls back to non-unique with a warning).
3. JWT: asymmetric signing keys (JWKS URL, `iss`, `aud`) vs legacy HS256 secret; presence of `session_id` claim; `amr` shape (`[{method:'otp'}]`) used by `login_complete`; JWT expiry 900 s, refresh rotation ON, reuse interval 10 s.
4. Migration role may create triggers on `auth.users` and delete from `auth.sessions` (used by `svc_revoke_user_sessions`); `storage.buckets` update permission (limit sync only warns).
5. Auth Hook/claims are **not** used (immediate revocation relies on table lookup); no dashboard hook needed.
6. Live legacy objects not in the repo: exact signatures of `login_user`, `register_user`, `create_ticket`, `forgot_password_reset`, `adjust_wallet_balance`; current definition of `v_products_with_shop`; existing RLS/policies on legacy tables and on `storage.objects` for `uploads` (policy names unknown -> restrictive policies used).
7. Express `DATABASE_URL` role bypasses RLS and can execute service functions (owner/postgres) and read `auth.sessions` through `svc_session_user`.
8. pg_cron/pg_net availability; Realtime not used by the app (grep: no `.channel(`) — if added later it needs RLS-aware policies.
9. Whether the **published legacy app reads** `min_supported_version`; Play review lead time before cutover.
10. Bank-API specifics remain as in `PAYMENT_SPEC` (UNCONFIRMED parts) — unaffected by this port.

### J.2 Risks
* Cutover is intentionally breaking (needs new build). Mitigation: staged window A.3, `rollback_auth_cutover.sql`, version gate.
* Admin/staff lockout (synthetic email + OTP): at least one admin completes V2 login pre-cutover; break-glass runbook.
* Wrapper-over-old-body means old overloads remain callable until cutover: never expose the expand state to production users (A.2).
* Overload ambiguity for positional SQL calls (use named args); PostgREST schema cache reload after migrations.
* `users.email` is the login identity: direct edits removed from screens; an email-change flow is future work (Q5).
* Frontend concurrent edits -> conflicts: frontend WPs must start after the bug-fix agents are merged; line numbers drift.
* `get_payment` JSON key mismatch (`orders` vs frontend `order_nos`) fixed in wrapper (row 2); the frontend should read one agreed key.

### J.3 Open questions for the owner
Q1 Is a forced update acceptable for the legacy app (see A.2/J.1-9)? Q2 OTP on every login (V2 default) or a "trusted device" window? Q3 Do admin/staff accounts need extra approval rules (e.g. staff creation only by admin — already true via `admin_set_user_level`)? Q4 Is any non-app client using the legacy Express routes? Q5 Email change policy (self-service via OTP vs admin only)? Q6 Step-up (fresh OTP within 30 min) before changing the payout bank account? Q7 Dedicated least-privilege DB role for the payment server now or later? Q8 Keep `wallet_transactions` readable by owners or admin-only?

### J.4 Consent (V3) later
Single choke points exist for a later consent gate: `get_my_profile` (add `needs_consent`), `app.require_user()` (optionally also `app.require_consent()` for money/order wrappers), and the three `// CONSENT HOOK:` markers in `auth-flow` (`register`, `signup_complete`, `login_complete`). No schema in this design blocks adding `legal_documents/user_consents` plus `svc_record_consents` later.

### J.5 Staging smoke checklist (after cutover on staging, before production)
register -> OTP -> signed in; legacy user login (password + OTP, add-email path); recover password; buyer checkout -> QR (Bearer) -> mock pay -> paid; seller confirm / scan tracking (JWT + ownership); staff receive; admin payouts + CSV one-time link; request_return -> refund; anon cannot call any RPC except `get_upload_limits`; tampering tests from H run against the real API (replace `user_id` in body, foreign `payment_id`).

---

## K. Owner decisions (2026-10-16) — BINDING, override anything above that conflicts

- **Q1 Forced update:** YES. After cutover the legacy app must be blocked via the store-only update gate (`min_supported_version`, migration `20261016000100_app_version_policy.sql`).
- **Q2 OTP policy:** "trusted device" window of **30 days**. Rules:
  - First login on a device → password + email OTP (as V2). On success the server issues a random device secret (≥ 32 bytes, stored only as SHA-256 hash in a new private table `private.trusted_devices(user_id, device_hash, label, created_at, last_used_at, expires_at, revoked_at)`), returned once to the app and kept in secure storage.
  - Later logins on that device within 30 days → password + device secret binds 2FA without OTP (server verifies hash, not revoked, not expired, same user; sliding `last_used_at` but hard expiry 30 days from creation).
  - Always require OTP: new device, expired/revoked device, after password reset, after "ออกจากระบบทุกอุปกรณ์" (revokes all trusted devices), and for step-up actions (Q6).
  - User can see & revoke trusted devices (account settings). Admin/staff accounts: same rules.
  - Owner: SQL in WP-1 (table + svc functions), `auth-flow` in WP-7b (`login_complete` accepts `device_secret`; new actions `list_devices`, `revoke_device`), frontend in WP-9/10/11.
- **Q3 Staff/admin approval:** as designed (only admins change levels; no self-promotion/demotion of the last admin).
- **Q4 Other Express clients:** verified — the only client is `plookpinto-frontend/src/lib/payments.ts` (payments routes). **Delete the legacy `/api/*` routes and controllers** as designed (WP-8).
- **Q5 Email change:** self-service: OTP sent to the NEW email must be verified; a notice is sent to the OLD email; requires a fresh step-up (Q6). `auth-flow` actions `change_email_start` / `change_email_complete` (WP-7b), screen in account settings (WP-11). Admins cannot silently change a user's email (admin path also audited and notifies the old address).
- **Q6 Step-up:** YES — changing the payout bank account (`upsert_my_bank_account`) and changing email require an OTP verified within the last **10 minutes** (new `private.step_up_grants(user_id, purpose, granted_at, used_at)` or a timestamp on the 2FA session; one-time use). Error `STEP_UP_REQUIRED` → app runs the OTP step-up flow (`auth-flow` actions `step_up_start` / `step_up_complete`) and retries.
- **Q7 Payment-server DB role:** later. Keep the current privileged connection for now; document it in VERIFY.
- **Q8 `wallet_transactions`:** admin-only (history kept, no owner access; wallet is discontinued).

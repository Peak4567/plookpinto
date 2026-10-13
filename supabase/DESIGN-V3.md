# PlookPinto — V3 "School Operations": Design Document

Status: DESIGN FOR IMPLEMENTATION (source of truth for V3 implementers)
Branch: `feature/school-ops-v3` (on top of V2) · Date: 2026-10-13
Audience: backend-dev / frontend-dev agents (Haiku-level: follow literally, do not invent), code-reviewer, Peak4567 (owner of Supabase project `ppuuyzsyroexgoluabon`).
Business source: school risk plan (pilot at โรงเรียนชลประทานวิทยา, pickup at "ประตู 7", students run ops before/after class, nutrition dept QC 09:00–15:00).

**Read `supabase/DESIGN-V2.md` first.** Every convention there still applies and is NOT repeated here:
`app.current_user_id()` is NULL unless the session is 2FA-bound; all SQL functions are `SECURITY DEFINER` + `set search_path = ''` + fully schema-qualified names; audit via `app.write_audit(actor, kind, action, entity_type, entity_id, details)`; errors via `raise exception using errcode='P0001', message='<CODE>', detail='<Thai>'`; `revoke all … from public, anon` + explicit `grant execute … to authenticated`; `svc_*` = service_role only; migrations idempotent + `begin; … commit;`; Thai `COMMENT ON` for every new object; Edge Functions use `Deno.serve` + `_shared/*`; "VERIFY" = cannot be tested locally.

Additional V3 conventions

- **Time zone**: every business date/time rule is evaluated in `Asia/Bangkok` (`(ts at time zone 'Asia/Bangkok')::date`). Server/pg_cron run in UTC — never compare raw `now()::time`. Helper: `app.bkk_today()` (`(now() at time zone 'Asia/Bangkok')::date`) and `app.bkk_now_time()` (`(now() at time zone 'Asia/Bangkok')::time`), both `stable`, created in M4.
- **One function, one migration**: each replaced or new function is defined in exactly ONE V3 migration (table in §F). Later migrations must not redefine it (prevents merge conflicts between parallel packages). A function replaced in V3 keeps the same name and, unless stated, the same signature; if the signature changes the migration first runs `drop function if exists <old signature>` (PostgREST cannot disambiguate overloads that differ only by defaulted params).
- **Tables**: RLS `enable row level security` in the same migration that creates the table (V2 cutover migration 20261010000900 only covers V2 tables). `revoke all … from anon, authenticated` then explicit grants. Writes happen only through definer RPCs unless stated.
- **Money** `numeric(12,2)`; **ids** follow the table they reference (`integer` for users/orders/products/shops; `uuid` for refund_requests/coupons/payments).
- **Frontend**: no `@react-navigation/*` imports (expo-router only), NativeWind classes + `font-ibm`/`font-ibm-bold`, Thai UI text, palette green `#5b8c4d` (see existing screens). Per-area API types live next to their wrapper in `src/lib/api/<area>.ts` (deviation from V2's single `types/api.ts`, to keep parallel packages from editing the same file); shared types (Profile, OrderStatus, PublicSettings, StockReason) are edited only by FE-1.

---

## A. Decisions and assumptions

| # | Decision (default) | Where enforced |
|---|---|---|
| A1 | New role `staff` = `public.user_level` enum value. Staff can ONLY use `staff_*` RPCs, `list_qc_criteria`, signed upload to their own `qc/` folder. No table SELECT on orders/users. Admin passes every staff check (`app.is_onsite_staff()` = level in ('staff','admin')). Staff is a normal 2FA user (own email/OTP) — shared accounts are forbidden by policy (VERIFY in SETUP). | M1, M4, M9 |
| A2 | Legal docs: current doc = row with highest `version` per `doc_type` (all rows are published; no drafts). 200 KB cap = `octet_length(content_md) <= 204800`. History is append-only (no edit/delete). Terms + privacy are mandatory for everyone; `seller_mou` only to open a shop. A newly published terms/privacy version sets `needs_consent=true` for every user who has not accepted it; a new MOU version does NOT lock existing shops (admin sees each shop's `mou_version`). | M2 |
| A3 | Signup requires explicit acceptance of the CURRENT terms+privacy: `auth-flow register` rejects without matching versions, `signup_complete` re-validates and writes `user_consents` through `svc_record_consents` (a client cannot bind a session without it). `create_order_v2` and `submit_shop_application` also refuse (`CONSENT_REQUIRED`) while `needs_consent` is true. | M2, M7b, auth-flow |
| A4 | Account deletion = request → admin approval → anonymize (soft delete). `users` row is kept (FK integrity for orders/audit/wallet history) with PII wiped and `status='deleted'`; `auth.users` row + `shop-docs`/`refunds` files are removed by Edge `admin-account-cleanup`. Orders, payments, wallet transactions, refund records, audit log and `user_consents` are RETAINED (accounting/legal evidence); only PII inside them is redacted. Retention periods are a legal decision — see I (VERIFY). | M3 |
| A5 | `orders.fulfillment_method` ∈ ('shipping','pickup'), default 'shipping' (back-compat: old builds that omit it keep working while shipping is enabled). Admin toggles `system_settings.pickup_enabled` / `shipping_enabled` (at least one must be true). `create_order_v2` with a disabled method ⇒ `FULFILLMENT_DISABLED`. Parcel shipping logic (`upsert_shipment`, tracking) is unchanged and applies to shipping orders only. | M4, M7 |
| A6 | Order statuses added: `ready_for_pickup`, `picked_up`, `unclaimed` (pickup orders only). `completed` remains the terminal success state of SHIPPING orders; `picked_up` is the terminal success state of PICKUP orders. Every revenue/summary query that lists `('paid','shipped','completed','refunded')` must also list the 3 new statuses (M7c, M8). | M7, M7c, M8 |
| A7 | Cut-off default 20:00, pickup window start 15:30, pickup deadline 17:30 (Asia/Bangkok), all in `system_settings`. Weekends closed by default (`weekends_closed=true`) plus admin-managed `closed_dates` (school holidays). Daily cap `daily_order_cap` (NULL = unlimited) counts ORDERS (not items) per pickup day. | M4, M7 |
| A8 | Pickup date is assigned at **payment confirmation** inside `svc_mark_order_paid` (PromptPay path) and inside `create_order_v2` (wallet / zero-total path) via one function `app.assign_pickup_slot()` under a global advisory lock (transaction-safe). Rule: if the paying day is an open day and time < cut-off ⇒ next open day after today; if ≥ cut-off ⇒ the open day after that; if paying day is a closed day ⇒ next open day after today (cut-off does not apply on closed days). Full days (cap) are skipped. Payment time = `payments.paid_at` (confirmation time, not slip transfer time) — a slip approved by admin after 20:00 therefore rolls a day; admin can correct with `admin_set_pickup_date`. | M7 |
| A9 | Cart preview (`preview_pickup_date`) is an ESTIMATE computed at call time. If it differs from the final date, the final date wins; it is shown on the order screen and in the "payment confirmed" push. No auto-cancel; the buyer may use the normal refund flow. Final assignment never fails once money is received (it searches up to 366 days; only if nothing is found does it leave `pickup_date` NULL and write audit `pickup.slot_failed` — admin fixes via `admin_set_pickup_date`). Creating a pickup order is blocked up-front (`PICKUP_FULL`) when the preview finds no slot within `pickup_max_advance_days` (default 14). | M7 |
| A10 | `pickup_code`: 4 digits, unique per `pickup_date`, regenerated whenever the date changes. Shown only to the buyer (and admin); never sent in push text. Handover requires the code typed by staff to match (`CODE_MISMATCH` otherwise, attempt logged). | M7, M9 |
| A11 | QC reject deducts stock by `min(stock, rejected_qty)` through the existing ledger (new reason `qc_reject`). If rejected_qty exceeds current stock (goods were already reserved by orders) the rest is recorded as `shortfall_qty` and surfaced to admin, who resolves affected orders manually (refund/coupon). Goods *receipt* (accepted qty) is a log only — it does not add stock (sellers keep managing availability). Photos: 1–5 required per rejection. | M10 |
| A12 | `refund_window_hours` (default 24) replaces `refund_window_days`; the old column stays (deprecated, comment only). Clock: `picked_up_at` for pickup orders; `completed_at` for shipping orders. Before pick-up/delivery a refund request is allowed (statuses below) with no clock. | M4, M8 |
| A13 | Coupons are separate from `promo_codes`. One coupon per order; consumed atomically in `create_order_v2`; value above the payable amount is forfeited (no change); unpaid-order cancel/expiry releases the coupon, a refund of a paid order does not. Coupon from refund approval = `refund_method='coupon'`, expiry `coupon_valid_days` (default 30). | M6, M7, M8 |
| A14 | Push: Android/FCM only for the pilot (`getDevicePushTokenAsync` returns an FCM token on Android; on iOS it returns an APNs token that FCM v1 cannot use without extra setup — out of scope). Missing `FCM_SERVICE_ACCOUNT` ⇒ dispatcher no-ops and leaves rows `queued`. Push text never contains pickup codes or amounts beyond order number. | M5, push-dispatch |
| A15 | Reconciliation compares Σ `payments.status='paid'` (PromptPay orders + wallet top-ups) by Bangkok day of `paid_at` with the bank-statement **inflow** total typed by admin. Wallet-paid orders are internal and excluded. | M11 |
| A16 | KRI definitions: handover time = `picked_up_at − arrived_at` only when `arrived_at` set (target ≤ 120 s); unclaimed rate = unclaimed events ÷ (picked_up + unclaimed events) per pickup_date (target < 5 %); QC reject rate = Σrejected ÷ Σ(accepted+rejected). | M11 |
| A17 | `orders_paused` (plus optional message) stops NEW orders (`ORDERS_PAUSED`, admins exempt); existing orders continue. | M4, M7 |

### A.2 End-to-end flows (reference for implementers; each step names the function that owns it)
**Order → pickup**: cart (`preview_pickup_date`, pick coupon from `list_my_coupons`) → `create_order_v2(pickup)` → pay (wallet/free: slot assigned inside `create_order_v2`; PromptPay: `payment-qr` → slip → `svc_confirm_payment` → `svc_mark_order_paid` assigns slot + push `payment_confirmed`) → pickup day, morning: staff open `staff_pack_list` and pack → `staff_mark_ready` (push `order_ready`) → ~17:15 `svc_enqueue_pickup_reminders` (push if not arrived) → parent taps "ถึงแล้ว" (`mark_order_arrived`) → staff `staff_handover_order(code)` → `picked_up` → claim window `refund_window_hours` starts → 17:30 `svc_close_pickup_day` turns leftover `ready_for_pickup` into `unclaimed` and auto-postpones unprepared `paid` orders.
**Refund/compensation**: buyer `request_refund` (inside window) → admin `admin_decide_refund(method coupon|wallet|manual_transfer)` → push `refund_decided` (+ `coupon_issued`) → coupon used once in `create_order_v2`.
**Goods receipt (09:00–15:00)**: nutrition staff `staff_record_qc` with photos → stock deducted via ledger (`qc_reject`) → admin reviews `admin_list_qc_records` / `admin_qc_shop_stats` and acknowledges shortfalls.
**Consent**: signup (`register` + `signup_complete` with versions) → profile `needs_consent=false`; admin publishes a new terms version → every client sees `needs_consent=true` on next profile load (foreground) → `ConsentGate` → `/legal/accept` → `accept_legal_documents`.
**Day close (finance)**: admin `admin_get_daily_payments` → enters bank inflow → `admin_save_reconciliation`; KRI via `admin_kri_dashboard`.

Order statuses after V3 (text + CHECK `orders_status_chk`):
`awaiting_payment, paid, shipped, completed, cancelled, refunded, ready_for_pickup, picked_up, unclaimed`.

---

## B. Data model

All new objects below are created by the migration shown in the "Mig" column (numbering in §F).

### B.1 Role (M1)
`alter type public.user_level add value if not exists 'staff';` in its OWN file with NO `begin/commit` and NO other statements (a new enum value cannot be used in the transaction that adds it). M4 helpers reference `'staff'` only inside function bodies (runtime), which is safe.

### B.2 `public.legal_documents` (M2)
| column | type | notes |
|---|---|---|
| id | bigint identity pk | |
| doc_type | text not null check in ('terms','privacy','seller_mou') | |
| version | integer not null check (version >= 1) | unique `(doc_type, version)` |
| title | text not null check (char_length between 3 and 200) | |
| content_md | text not null check (char_length(content_md) >= 1 and octet_length(content_md) <= 204800) | 200 KB cap |
| content_sha256 | text not null | `encode(sha256(convert_to(content_md,'UTF8')),'hex')` (built-in `sha256`, no pgcrypto) |
| published_at | timestamptz not null default now() | |
| published_by | integer null FK users(id) on delete set null | NULL for seeds |
Index `(doc_type, version desc)`. RLS enabled, **no grants and no policies for anon/authenticated** (RPC-only; admin policy `legal_documents_select_admin` using `app.is_admin()` for dashboards). Trigger `app.legal_documents_immutable()` BEFORE UPDATE OR DELETE ⇒ raise `FORBIDDEN` (append-only) except when `current_setting('plk.allow_legal_edit', true) = 'on'` (reserved for hotfix SQL by owner).
Seeds (idempotent `insert … on conflict (doc_type, version) do nothing`): `terms` v1, `privacy` v1 = Thai drafts in Appendix 1 (title prefixed "ฉบับร่าง"); `seller_mou` v1 = `# MOU (ค่าทดสอบ)` placeholder in Appendix 1. Do NOT write real MOU content.

### B.3 `public.user_consents` (M2)
`id bigint identity pk`, `user_id integer not null FK users(id)` (no cascade — retained after anonymization), `doc_type text not null`, `version integer not null`, `content_sha256 text not null` (hash of the exact text accepted), `accepted_at timestamptz not null default now()`, `source text not null check in ('signup','reaccept','shop_apply','privacy_screen')`, `ip inet null` (only when accepted through an Edge Function; RPC path stores NULL), `user_agent text null` (max 200 chars, Edge only). Unique `(user_id, doc_type, version)`. FK `(doc_type, version)` → `legal_documents(doc_type, version)`. RLS: select own (`user_id = (select app.current_user_id())`) + admin; grant `select` to authenticated; writes RPC/service only. Comment: IP and UA are PDPA personal data, kept only as proof of consent.
Helpers (M2, `stable`, definer): `app.current_legal_version(p_doc_type text) returns integer` (max version), `app.consents_ok(p_user_id integer) returns boolean` (true iff user accepted current terms AND privacy), `app.pending_consents(p_user_id integer) returns jsonb` (`[{"doc_type","version","title"}]` for terms/privacy not yet accepted at current version).

### B.4 `public.shops` additions (M2)
`mou_version integer null`, `mou_accepted_at timestamptz null` (set by `submit_shop_application`). Not granted to anon (cutover grants are column-based) — read by admin through `admin_list_shop_applications` (`to_jsonb(s)` already includes new columns) and by owner through `get_my_shop`.

### B.5 `public.account_deletion_requests` (M3) + users columns
users: `deleted_at timestamptz null`; widen `users_status_chk` to `('active','suspended','deleted')` (drop+add). `app.current_user_id()` already requires `status='active'`, so deleted users cannot act.
`account_deletion_requests`: `id uuid pk default gen_random_uuid()`, `user_id integer not null FK users(id)`, `auth_user_id uuid null` (snapshot for cleanup), `status text not null default 'pending' check in ('pending','approved','rejected','cancelled')`, `reason text null (≤ 500)`, `blockers jsonb not null default '[]'` (snapshot of what blocked/was noted at request time), `requested_at timestamptz default now()`, `decided_by integer null FK users`, `decided_at`, `admin_note text`, `anonymized_at timestamptz null`, `cleanup_done_at timestamptz null`. Unique partial `(user_id) where status = 'pending'`. RLS: select own + admin; no direct writes.
`app.anonymize_user(p_user_id integer)` (definer, internal, revoked from all) — what it does (each statement guarded by `to_regclass`/column existence because legacy tables vary):
1. `users`: `username='deleted-'||id`, `email=null`, `first_name=null`, `last_name=null`, `phone=null`, `avatar_url=null`, `address=null`, `house_number,village,soi,road,sub_district,district,province,postal_code=null`, `password_hash=null`, `legacy_needs_email=false`, `auth_user_id=null`, `status='deleted'`, `deleted_at=now()`.
2. `orders`: `shipping_address='[ลบตามคำขอเจ้าของข้อมูล]'` for all of the user's orders (active orders were a blocker).
3. delete: `push_tokens`, `notification_outbox`, `shop_followers`, `ai_chat_sessions` (cascade), `conversations` + `messages` of the user, `refund_requests.evidence_paths := '{}'`.
4. `tickets`: `subject='[ลบ]'`, `message='[ลบตามคำขอเจ้าของข้อมูล]'`; `payment_slips`: `sender_name=null`, `sender_account_masked=null`.
5. Keep: `orders` amounts/items, `payments`, `wallet_transactions`, `refund_requests`, `audit_log`, `user_consents`, `coupons`.
Blockers evaluated by `request_account_deletion` and again by `admin_process_deletion(approve)`: active orders (`awaiting_payment, paid, ready_for_pickup, unclaimed, shipped`), pending refund request, owns a shop with status `approved` or `pending` (`SHOP_ACTIVE`), `wallet_balance > 0` (only checked at approval: `WALLET_NOT_EMPTY`; admin first pays out off-system and debits with `admin_adjust_wallet`).

### B.6 `system_settings` additions (M4) — row id=1, all `not null` unless noted
| column | type | default | check |
|---|---|---|---|
| pickup_enabled | boolean | true | |
| shipping_enabled | boolean | true | `check (pickup_enabled or shipping_enabled)` |
| order_cutoff_time | time | '20:00' | |
| pickup_start_time | time | '15:30' | |
| pickup_deadline_time | time | '17:30' | `> pickup_start_time` |
| pickup_reminder_minutes | integer | 15 | 1..120 |
| pickup_location_text | text | 'ประตู 7 โรงเรียนชลประทานวิทยา' | length ≤ 120 |
| daily_order_cap | integer null | null | null or 1..5000 |
| weekends_closed | boolean | true | |
| pickup_max_advance_days | integer | 14 | 1..60 |
| orders_paused | boolean | false | |
| orders_paused_message | text null | null | length ≤ 200 |
| refund_window_hours | integer | 24 | 1..720 |
| coupon_valid_days | integer | 30 | 1..365 |
`refund_window_days` stays, comment "เลิกใช้ ใช้ refund_window_hours แทน". Whole-table grants from V2 cutover already cover new columns (select anon/auth; update authenticated + admin-only policy). Existing `audit_system_settings` trigger covers changes.

### B.7 `public.closed_dates` (M4)
`closed_date date primary key`, `reason text not null (≤ 120)`, `created_by integer FK users on delete set null`, `created_at`. RLS: select for anon+authenticated `using (true)` (public holiday info); no direct writes (RPC). Helper `app.is_open_day(p_date date) returns boolean`: `not exists(closed_dates) and (not weekends_closed or extract(isodow from p_date) < 6)`.

### B.8 Push (M5)
`public.push_tokens`: `id bigint identity pk`, `user_id integer not null FK users on delete cascade`, `token text not null unique`, `platform text not null check in ('android','ios')`, `created_at`, `updated_at`, `last_seen_at timestamptz default now()`. Index `(user_id)`. RLS enabled, no grants (RPC only).
`public.notification_outbox`: `id bigint identity pk`, `user_id integer not null FK users on delete cascade`, `kind text not null check in ('payment_confirmed','order_ready','pickup_reminder','pickup_postponed','refund_decided','shipment_update','coupon_issued')`, `title text not null`, `body text not null`, `data jsonb not null default '{}'` (string values only; always `{"route": "/order/track/12"}` style), `status text not null default 'queued' check in ('queued','sending','sent','failed','skipped')`, `attempts integer not null default 0`, `next_attempt_at timestamptz not null default now()`, `last_error text null`, `dedupe_key text null`, `created_at`, `sent_at`. Indexes: `(status, next_attempt_at)`, unique partial `(dedupe_key) where dedupe_key is not null`. RLS: select own (`user_id = current_user_id`) + admin; grant select to authenticated.
Internal `app.enqueue_notification(p_user_id integer, p_kind text, p_title text, p_body text, p_data jsonb default '{}', p_dedupe_key text default null) returns void` (definer, revoked from all; `insert … on conflict (dedupe_key) do nothing`; swallows its own errors with `exception when others then null` so a notification problem never breaks payment/order transactions).
Trigger `app.on_shipment_notify()` AFTER INSERT OR UPDATE OF status ON `public.shipments`: INSERT ⇒ kind `shipment_update` "พัสดุของคุณถูกจัดส่งแล้ว"; UPDATE where `new.status` in ('in_transit','out_for_delivery','delivered','failed_attempt','returned','exception') and differs from old ⇒ message per status (Thai table in §C.4). Recipient = `orders.user_id`; dedupe key `shipment:<id>:<status>`.

### B.9 Coupons (M6)
`public.coupons`: `id uuid pk default gen_random_uuid()`, `code text not null` (unique index on `upper(code)`; format `CP-` + 8 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), `owner_user_id integer not null FK users`, `amount numeric(12,2) not null check (amount > 0 and amount <= 100000)`, `expires_at timestamptz not null`, `used_order_id integer null FK orders(id)`, `used_at timestamptz null`, `issued_by integer null FK users` (NULL = system), `refund_request_id uuid null FK refund_requests(id)`, `note text null`, `voided_at timestamptz null`, `void_reason text null`, `created_at`. Check `(used_order_id is null) = (used_at is null)`. Unique partial `(used_order_id) where used_order_id is not null`. Index `(owner_user_id, created_at desc)`. RLS: select own + admin. Derived status in RPC output: `used` (used_order_id not null) > `void` > `expired` (expires_at ≤ now()) > `active`.
`refund_requests.refund_method` CHECK widened to `('wallet','manual_transfer','coupon')` (find & drop the existing column check by catalog lookup, as V2 did for `orders.status`, then add `refund_requests_method_chk`). `orders.payment_method` CHECK widened with `'free'` (M7).
Helpers (M6): `app.issue_coupon(p_user_id integer, p_amount numeric, p_valid_days integer, p_issued_by integer, p_refund_request_id uuid, p_note text) returns uuid` (generates unique code, retries on unique violation up to 10×), `app.release_coupon(p_order_id integer) returns void` (`update coupons set used_order_id=null, used_at=null where used_order_id = p_order_id and voided_at is null` — used by unpaid cancel/expiry; also nulls `orders.coupon_id`? NO: keep `orders.coupon_id` and `coupon_discount_amount` for history; only the coupon row is freed).

### B.10 Orders / pickup (M7)
`public.orders` new columns: `fulfillment_method text not null default 'shipping' check in ('shipping','pickup')`; `pickup_date date null`; `pickup_code text null check (pickup_code ~ '^[0-9]{4}$')`; `ready_at, arrived_at, picked_up_at, unclaimed_at timestamptz null`; `handed_over_by integer null FK users`; `postponed_count integer not null default 0`; `coupon_id uuid null FK coupons(id)`; `coupon_discount_amount numeric(12,2) not null default 0 check (>= 0)`. Constraints: `orders_pickup_fields_chk check (fulfillment_method = 'pickup' or (pickup_date is null and pickup_code is null))`; status CHECK widened (drop all CHECKs on the status column by catalog lookup as V2 did, add `orders_status_chk` with the 9 statuses); `orders_payment_method_chk` widened with 'free'. Indexes: unique `(pickup_date, pickup_code) where pickup_code is not null`; `(pickup_date, status) where fulfillment_method = 'pickup'`.
`public.pickup_events` (append-only log, also the postponement record): `id bigint identity pk`, `order_id integer not null FK orders on delete cascade`, `event text not null check in ('assigned','ready','arrived','picked_up','unclaimed','postponed','auto_postponed','admin_set','handover_failed')`, `pickup_date date null` (the day the event belongs to), `from_date date null`, `to_date date null`, `actor_user_id integer null FK users on delete set null` (NULL = system), `reason text null`, `created_at`. Indexes `(order_id, created_at)`, `(event, pickup_date)`. RLS: select admin only (staff via RPC).
`orders_guard_transition` (replaced in M7) — full allowed table:

| from → to | actor | RPC |
|---|---|---|
| awaiting_payment → paid / cancelled | system, buyer(cancel) | `svc_mark_order_paid`, `create_order_v2`, `cancel_my_order`, `svc_expire_stale_orders` |
| paid → shipped | seller/admin, **only if fulfillment_method='shipping'** | `upsert_shipment` |
| shipped → completed | buyer/admin/system | existing |
| paid → ready_for_pickup | staff/admin | `staff_mark_ready` |
| paid / ready_for_pickup / unclaimed → picked_up | staff/admin | `staff_handover_order` |
| ready_for_pickup → unclaimed | system (cron) or staff/admin | `svc_close_pickup_day`, `staff_mark_unclaimed` |
| ready_for_pickup / unclaimed → paid (= postponed to next open day) | staff/admin, system | `staff_postpone_order`, `svc_close_pickup_day` |
| paid / ready_for_pickup / unclaimed / picked_up / shipped / completed → refunded | admin | `admin_decide_refund`, `admin_cancel_order` (via `app.apply_refund`) |
| paid → cancelled (legacy edge) | admin | unchanged |
The guard raises `INVALID_STATE` for anything else, and for the 4 pickup-only transitions when `new.fulfillment_method <> 'pickup'`.
Slot functions (internal, definer, revoked from all):
- `app.next_pickup_slot(p_at timestamptz, p_ignore_cap boolean default false) returns date` — pure read (no lock), implements A8/A9 loop (max 366 iterations): `d := bkk_date(p_at)`; `candidate := next open day strictly after d`; if `app.is_open_day(d)` and `bkk_time(p_at) >= order_cutoff_time` then `candidate := next open day strictly after candidate`; then while cap not null and `count(orders where fulfillment_method='pickup' and pickup_date=candidate and status in ('paid','ready_for_pickup','picked_up','unclaimed')) >= cap` (skipped when `p_ignore_cap`) ⇒ `candidate := next open day after candidate`. Returns NULL if none found.
- `app.assign_pickup_slot(p_order_id integer, p_at timestamptz default now()) returns date` — `perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'))` first; calls `next_pickup_slot`; generates code (`app.gen_pickup_code(p_date)`: 200 random tries `lpad(floor(random()*10000)::int::text,4,'0')` not used on that date, then a deterministic scan 0000–9999; none ⇒ treat as full day and move to next day); updates the order; inserts `pickup_events('assigned')`; on NULL date writes audit `pickup.slot_failed` and returns NULL.

### B.11 QC (M10)
`public.qc_criteria`: `id integer generated always as identity pk`, `category text not null (≤ 60)`, `title text not null (≤ 120)`, `description text null (≤ 1000)`, `example_image_url text null` (public URL in `public-media/<admin uid>/qc-criteria/…`), `sort_order integer not null default 0`, `is_active boolean not null default true`, `created_by integer FK`, `updated_at`. RLS: select for authenticated where `is_active` (admin sees all via RPC); writes RPC only. Seed 5 starter rows (ผักใบ, ผลไม้, เนื้อสัตว์/อาหารทะเล, ไข่/นม, ทั่วไป) with text "เกณฑ์ตัวอย่าง — แอดมินแก้ไข".
`public.qc_records`: `id bigint identity pk`, `product_id integer not null FK products`, `shop_id integer null FK shops` (copied from product), `accepted_qty integer not null default 0 check (>= 0)`, `rejected_qty integer not null default 0 check (>= 0)`, `reason text null check in ('bruised','rotten','wrong_spec','short_weight','bad_temperature','packaging','expired','other')`, `note text null (≤ 500)`, `photo_paths text[] not null default '{}'` (private-docs: `<auth.uid()>/qc/<uuid>.jpg`), `criteria_id integer null FK qc_criteria on delete set null`, `stock_deducted integer not null default 0`, `shortfall_qty integer not null default 0`, `shortfall_ack_at timestamptz null`, `shortfall_ack_by integer null FK users`, `shortfall_note text null`, `recorded_by integer not null FK users`, `recorded_at timestamptz not null default now()`. Checks: `accepted_qty + rejected_qty > 0`; `rejected_qty = 0 → reason is null`; `rejected_qty > 0 → reason is not null and cardinality(photo_paths) between 1 and 5`. Indexes `(recorded_at desc)`, `(shop_id, recorded_at desc)`, partial `(recorded_at) where shortfall_qty > 0 and shortfall_ack_at is null`. RLS: select admin + seller of that shop (`shop_id = (select app.my_shop_id_any())`); grant select to authenticated; staff read via RPC.
`stock_movements.reason` CHECK widened with `'qc_reject'` (drop & re-add by catalog lookup in M10). Frontend `StockReason` gets `'qc_reject'`.

### B.12 Reconciliation (M11)
`public.payment_reconciliations`: `id bigint identity pk`, `recon_date date not null unique`, `system_total numeric(12,2) not null`, `system_count integer not null`, `bank_total numeric(12,2) not null check (>= 0)`, `diff numeric(12,2) not null` (= bank_total − system_total, computed by RPC), `note text null (≤ 1000)`, `recorded_by integer not null FK users`, `created_at`, `updated_at` (touch trigger `app.touch_updated_at`). RLS: select admin only. Audit trigger `app.audit_row_change()` (generic branch) on insert/update.

### B.13 RLS / grant summary (new tables)
| Table | anon | authenticated user | staff | admin | notes |
|---|---|---|---|---|---|
| legal_documents | – | RPC only | RPC only | S + RPC | |
| user_consents | – | S own | S own | S all | writes RPC/service |
| account_deletion_requests | – | S own | S own | S all | writes RPC |
| closed_dates | S | S | S | S | writes RPC (admin) |
| push_tokens | – | RPC only | RPC only | – | |
| notification_outbox | – | S own | S own | S all | |
| coupons | – | S own | S own | S all | writes RPC |
| pickup_events | – | – | RPC only | S | |
| qc_criteria | – | S active | S active | S + RPC | |
| qc_records | – | S own-shop rows (seller) | RPC only | S | |
| payment_reconciliations | – | – | – | S | writes RPC |

---

## C. RPC contracts

Conventions: "auth" = who passes the in-function check (every function first does `v_uid := app.current_user_id(); if null → NOT_AUTHENTICATED`, unless marked *anon*). `staff` = `app.is_onsite_staff()` (else `FORBIDDEN` / "เฉพาะเจ้าหน้าที่หน้างาน"). `admin` = `app.is_admin()` (else `FORBIDDEN` / "ไม่มีสิทธิ์เข้าถึง"). Dates in JSON are `'YYYY-MM-DD'` strings, times `'HH:MI'`, timestamps ISO-8601. All functions are granted `execute … to authenticated` (and `anon` only when marked *anon*), except `svc_*` (service_role only) and `app.*` internals (revoked from all). Every mutating RPC writes an audit row (action names given or `<area>.<verb>`).

### C.0 New error codes (add to `ERROR_MESSAGES_TH` in `src/lib/errors.ts` — FE-1A; the Thai text below is the message)
| CODE | Thai message | raised by |
|---|---|---|
| CONSENT_REQUIRED | กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ | create_order_v2, submit_shop_application, auth-flow |
| CONSENT_OUTDATED | เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด | accept_legal_documents, svc_record_consents, auth-flow |
| CONTENT_TOO_LARGE | ไฟล์ใหญ่เกิน 200 KB | admin_publish_legal_document |
| DELETION_PENDING | มีคำขอลบบัญชีที่รอดำเนินการอยู่แล้ว | request_account_deletion |
| DELETION_BLOCKED | ยังลบบัญชีไม่ได้ เพราะมีรายการที่ยังไม่เสร็จสิ้น | request_account_deletion, admin_process_deletion |
| WALLET_NOT_EMPTY | ผู้ใช้ยังมียอดเงินคงเหลือในกระเป๋า ต้องจัดการยอดก่อนลบบัญชี | admin_process_deletion |
| SHOP_ACTIVE | ผู้ใช้ยังมีร้านค้าที่เปิดอยู่หรือรออนุมัติ | request_account_deletion, admin_process_deletion |
| ORDERS_PAUSED | ขณะนี้ปิดรับออเดอร์ใหม่ชั่วคราว | create_order_v2 |
| FULFILLMENT_DISABLED | วิธีรับสินค้านี้ยังไม่เปิดให้บริการ | create_order_v2 |
| PICKUP_FULL | ขณะนี้ไม่มีรอบรับสินค้าว่างในช่วงที่เปิดให้จอง | create_order_v2 |
| WRONG_FULFILLMENT | ออเดอร์นี้ไม่ใช่วิธีรับสินค้าแบบนี้ | upsert_shipment, staff_*, mark_order_arrived |
| NOT_PICKUP_DAY | ยังไม่ถึงวันรับสินค้าของออเดอร์นี้ | mark_order_arrived |
| CODE_MISMATCH | รหัสรับของไม่ถูกต้อง | staff_handover_order |
| COUPON_INVALID | ไม่พบคูปองนี้ | create_order_v2 (also wrong owner / voided) |
| COUPON_EXPIRED | คูปองหมดอายุแล้ว | create_order_v2 |
| COUPON_USED | คูปองนี้ถูกใช้ไปแล้ว | create_order_v2 |
| QC_PHOTO_REQUIRED | ต้องแนบรูปหลักฐาน 1–5 รูปเมื่อตีกลับสินค้า | staff_record_qc |
| QC_REASON_REQUIRED | กรุณาเลือกเหตุผลที่ตีกลับ | staff_record_qc |
| QC_QTY_INVALID | จำนวนไม่ถูกต้อง | staff_record_qc |
| DATE_INVALID | วันที่ไม่ถูกต้อง | closed dates, admin_set_pickup_date, reconciliation, KRI |
| TOKEN_INVALID | โทเคนแจ้งเตือนไม่ถูกต้อง | register_push_token |
Existing codes reused as-is: `NOT_AUTHENTICATED, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR, INVALID_STATE, INVALID_PATH, AMOUNT_INVALID, SHOP_EXISTS, ADDRESS_REQUIRED, OUT_OF_STOCK, CANNOT_DEMOTE_SELF, …`.

### C.1 Legal documents & consent (M2, BE-2)

| function | auth | params | returns / errors / side effects |
|---|---|---|---|
| `get_current_legal_documents(p_doc_types text[] default null)` | *anon* | null = all 3 types | `[{doc_type, version, title, content_md, content_sha256, published_at}]` ordered by doc_type; only the latest version per type. |
| `get_legal_document(p_doc_type text, p_version integer default null)` | *anon* | null version = current | one object with the same keys; `NOT_FOUND`. Any published version is readable (transparency). |
| `admin_list_legal_versions(p_doc_type text)` | admin | | `[{version, title, published_at, published_by:{id,username}\|null, size_bytes, content_sha256, is_current}]` newest first. |
| `admin_publish_legal_document(p_doc_type text, p_title text, p_content_md text)` | admin | | `{doc_type, version, published_at, size_bytes}`. Steps: validate type + title (3..200 chars) → `VALIDATION_ERROR`; normalise content (strip leading U+FEFF, `\r\n`→`\n`, trim trailing whitespace); empty or < 20 chars ⇒ `VALIDATION_ERROR`; `octet_length > 204800` ⇒ `CONTENT_TOO_LARGE`; `pg_advisory_xact_lock(hashtext('plk.legal.'||p_doc_type))`; version = max+1; sha256; insert; audit `legal.published` `{doc_type, version, size_bytes, sha256}`. Publishing terms/privacy makes every user without that version `needs_consent=true` immediately (derived, no data copy). |
| `accept_legal_documents(p_items jsonb, p_source text default 'reaccept')` | user | items `[{doc_type, version}]` (1–3, no duplicate type); source ∈ reaccept / shop_apply / privacy_screen | `{accepted:[{doc_type,version}], needs_consent:boolean}`. Each version must equal `app.current_legal_version(type)` else `CONSENT_OUTDATED` (nothing written). `insert … on conflict (user_id,doc_type,version) do nothing`. Audit `consent.accepted`. |
| `get_my_consents()` | user | | `{accepted:[{doc_type,version,title,accepted_at,is_current}], pending:[{doc_type,version,title}]}` (accepted newest first; `pending` = `app.pending_consents`). |
| `svc_get_current_legal_versions()` | service | | `{terms:int, privacy:int, seller_mou:int}` |
| `svc_record_consents(p_user_id integer, p_items jsonb, p_source text, p_ip inet, p_user_agent text)` | service | source ∈ signup / reaccept | `{accepted:int}`. For `signup` both terms and privacy must be present (`CONSENT_REQUIRED`) and current (`CONSENT_OUTDATED`). Same insert rule as above; stores ip and user_agent (truncated to 200). |

**`get_my_profile()` (replaced in M2)** — V2 body plus two keys: `needs_consent boolean` (= `not app.consents_ok(uid)`) and `pending_consents` (`app.pending_consents(uid)`, `[]` when none). `level` may now be `'staff'`. No other key changes.

**`submit_shop_application(p_shop jsonb, p_documents jsonb)` (replaced in M2; signature unchanged)** — diff vs V2: after the `SHOP_EXISTS` check: `v_mou := app.current_legal_version('seller_mou')`; if the caller has no `user_consents` row `(user,'seller_mou',v_mou)` ⇒ `CONSENT_REQUIRED` with detail 'กรุณายอมรับบันทึกข้อตกลง (MOU) ผู้ขายก่อนสมัครเปิดร้าน'; also `CONSENT_REQUIRED` when `not app.consents_ok(v_uid)`. In both the UPDATE and INSERT branches set `mou_version = v_mou, mou_accepted_at = <accepted_at of that consent row>`. Documents/audit unchanged (audit details gain `mou_version`).

**Edge `auth-flow` changes (BE-2)**
- `register`: body gains required `accepted_terms_version:int`, `accepted_privacy_version:int`. Server calls `svc_get_current_legal_versions`; missing ⇒ `CONSENT_REQUIRED` (400); not equal to current ⇒ `CONSENT_OUTDATED` (409, `extra:{current:{terms,privacy}}`). Nothing is stored at this step (client metadata is never trusted).
- `signup_complete`: body gains the same two fields (the app carries them from the register screen). Validated again BEFORE `svc_2fa_session_bind`; then `svc_record_consents(userId, [{terms,v},{privacy,v}], 'signup', ip, user-agent header)`; if either fails nothing is bound. The idempotent "already bound" path skips recording.
- `login_complete` unchanged: migrated/old users simply get `needs_consent=true` from the profile and are routed to the re-accept screen.
- `_shared/auth.ts` (BE-1): `Profile.level` becomes `'user'|'staff'|'admin'`, `Profile` gains `needs_consent:boolean`, new `requireStaff(req)` (level staff or admin).

### C.2 Account deletion (M3, BE-2)

| function | auth | params | returns / errors / side effects |
|---|---|---|---|
| `request_account_deletion(p_reason text default null)` | user | reason ≤ 500 | `{request_id, status:'pending', warnings:[text]}`. `DELETION_PENDING` (409) if one is pending. Blockers (active orders / pending refund / `SHOP_ACTIVE`) ⇒ `DELETION_BLOCKED` with a Thai detail listing them (e.g. "มีออเดอร์ที่ยังไม่เสร็จสิ้น 2 รายการ"). `warnings` = non-blocking notes (wallet > 0 ⇒ "ยอดเงินในกระเป๋า ฿X จะถูกจัดการโดยผู้ดูแลก่อนลบบัญชี"). Snapshots `auth_user_id`. Audit `account.deletion_requested`. |
| `cancel_account_deletion_request()` | user | | `{status:'cancelled'}`; `NOT_FOUND` if none pending. Audit. |
| `get_my_deletion_request()` | user | | latest request `{id, status, reason, requested_at, decided_at, admin_note}` or `null`. |
| `admin_list_deletion_requests(p_status text default 'pending', p_limit int default 50, p_offset int default 0)` | admin | | `[{id, status, reason, requested_at, decided_at, admin_note, anonymized_at, cleanup_done_at, user:{id, username, first_name, last_name, email, wallet_balance}, blockers:[{code, text}]}]` — `blockers` re-evaluated live for pending rows. |
| `admin_process_deletion(p_request_id uuid, p_decision text, p_note text default null)` | admin | approve / reject | reject needs a note (`VALIDATION_ERROR`) → `{status:'rejected'}`. approve: `INVALID_STATE` if not pending; re-check blockers (`DELETION_BLOCKED`, `SHOP_ACTIVE`, `WALLET_NOT_EMPTY`); `public.svc_revoke_user_sessions(auth_user_id)`; `app.anonymize_user(user_id)`; request → `approved`, `decided_*`, `anonymized_at`; audit `account.deleted`. Returns `{status:'approved', auth_user_id, cleanup_pending:true}`; the admin app then calls Edge `admin-account-cleanup`. |
| `svc_mark_deletion_cleanup_done(p_request_id uuid)` | service | | sets `cleanup_done_at`. |
A BEFORE UPDATE trigger `app.users_block_deleted_change()` on `users` raises `INVALID_STATE` when `old.status = 'deleted'` and `new.status <> 'deleted'` (so `admin_set_user_status` cannot resurrect a deleted user).

**Edge `admin-account-cleanup`** (verify_jwt true, `requireAdmin`): input `{request_id:uuid}`; loads the request with the service client (must be `approved` with `cleanup_done_at is null`, else 409); removes storage objects under `private-docs/<auth_user_id>/shop-docs/` and `…/refunds/` (list + remove; `slips/` and `qc/` are kept as accounting/operational evidence); `auth.admin.deleteUser(auth_user_id)` (ignore "not found"); `svc_mark_deletion_cleanup_done`; audit `account.cleanup_done`; output `{removed_files:int}`. Idempotent; the admin screen shows "ลองลบไฟล์อีกครั้ง" while `cleanup_done_at` is null.

### C.3 Roles, settings, closed dates (M4, BE-1)

| function | auth | notes |
|---|---|---|
| `admin_set_user_level(p_user_id int, p_level text)` **replaced** | admin | accepts `'user'`,`'staff'`,`'admin'` (`VALIDATION_ERROR` otherwise); `CANNOT_DEMOTE_SELF` if the caller lowers their own level; target `deleted` ⇒ `INVALID_STATE`. Returns `{id, level}`. Audit `user.level_changed`. Level is read live, so no session revocation is needed. |
| `app.is_onsite_staff() returns boolean` | helper | `exists(select 1 from public.users where id = app.current_user_id() and level in ('staff','admin'))`; `grant execute … to anon, authenticated` like the other `app.*` RLS helpers. |
| `app.bkk_today()`, `app.bkk_now_time()`, `app.is_open_day(date)` | helpers | `grant execute … to authenticated`. |
| `get_public_settings()` **replaced** (*anon*) | – | V2 keys unchanged except `refund_window_days` = `ceil(refund_window_hours / 24.0)` (compat). NEW keys: `refund_window_hours:int`, `orders_paused:boolean`, `orders_paused_message:string\|null`, `coupon_valid_days:int`, `fulfillment:{pickup_enabled, shipping_enabled, pickup_location, order_cutoff_time:'HH:MI', pickup_start_time:'HH:MI', pickup_deadline_time:'HH:MI', daily_order_cap:int\|null, weekends_closed:boolean}`, `legal:{terms:int, privacy:int, seller_mou:int}`. (Reads `legal_documents` via `app.current_legal_version`.) |
| `list_closed_dates(p_from date default null, p_to date default null)` (*anon*) | – | default window today..today+120 d; max 366 d (`DATE_INVALID`); `[{closed_date, reason}]`. Weekends are NOT rows — UI derives them from `fulfillment.weekends_closed`. |
| `admin_set_closed_date(p_date date, p_reason text)` | admin | upsert; reason 1..120 chars; past dates ⇒ `DATE_INVALID`; audit `closed_date.set`; returns `{closed_date, reason}`. |
| `admin_remove_closed_date(p_date date)` | admin | delete; audit; returns `{removed:boolean}`. |
Admin edits all other settings with the existing direct `update system_settings …` (admin RLS); the CHECK constraints are the server-side validation.

### C.4 Push (M5, BE-10)

| function | auth | params | returns / notes |
|---|---|---|---|
| `register_push_token(p_token text, p_platform text)` | user | token 20..4096 chars, no whitespace (`TOKEN_INVALID`); platform android/ios | `{registered:true}`. `insert … on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now(), last_seen_at = now()` (a token that moves between accounts on one phone follows the logged-in user). Max 10 tokens per user (oldest `last_seen_at` deleted). |
| `unregister_push_token(p_token text)` | user | | `{removed:boolean}` (only the caller's own row). |
| `svc_outbox_claim(p_limit integer default 50)` | service | 1..200 | Atomically: reset `sending` rows older than 5 min to `queued`; then `update … set status='sending', attempts = attempts+1 where id in (select id from notification_outbox where status='queued' and next_attempt_at <= now() order by id limit p_limit for update skip locked) returning …`; rows whose user has no token are set `skipped` (`last_error='NO_TOKEN'`) in the same call and not returned. Result `[{outbox_id, user_id, kind, title, body, data, attempts, tokens:[{id, token}]}]`. |
| `svc_outbox_report(p_results jsonb)` | service | `[{outbox_id, status:'sent'\|'failed'\|'retry', error?:text, invalid_token_ids?:[bigint]}]` | `sent` ⇒ `sent_at=now()`; `retry` ⇒ `queued` with `next_attempt_at = now() + attempts*2 min` (attempts ≥ 5 ⇒ `failed`); `failed` ⇒ `failed`; deletes `invalid_token_ids` from `push_tokens`. Returns `{updated:int}`. |
| `svc_outbox_cleanup()` | service | | `queued` older than 3 d → `skipped` (`EXPIRED`); delete `sent/skipped` older than 14 d and `failed` older than 30 d; delete tokens with `last_seen_at` older than 180 d. Returns counts. Called by cron `plk_cleanup_v3`. |

Notification producers (all via `app.enqueue_notification`; `data` always `{"route":"<app path>","order_id":"<id>"}` with string values):
| kind | producer (migration) | title / body (Thai) | route | dedupe_key |
|---|---|---|---|---|
| payment_confirmed | `svc_mark_order_paid` (M7) | "ชำระเงินสำเร็จ" / pickup: "ออเดอร์ {order_no} นัดรับวันที่ {d MMM yyyy} ที่ประตู 7 (ดูรหัสรับของในแอป)"; shipping: "ออเดอร์ {order_no} ชำระเงินแล้ว ร้านค้ากำลังเตรียมจัดส่ง" | `/order/track/{id}` | `paid:{order_id}` |
| order_ready | `staff_mark_ready` (M9) | "สินค้าพร้อมรับแล้ว" / "ออเดอร์ {order_no} พร้อมรับที่ประตู 7 ภายใน {deadline} น." | `/order/track/{id}` | `ready:{order_id}:{pickup_date}` |
| pickup_reminder | `svc_enqueue_pickup_reminders` (M9) | "ใกล้หมดเวลารับสินค้า" / "ออเดอร์ {order_no} ต้องรับภายใน {deadline} น." | `/order/track/{id}` | `remind:{order_id}:{pickup_date}` |
| pickup_postponed | `staff_postpone_order`, `svc_close_pickup_day` (M9), `admin_set_pickup_date` (M7) | "เลื่อนวันรับสินค้า" / "ออเดอร์ {order_no} เลื่อนเป็นวันที่ {date}" | `/order/track/{id}` | `postpone:{order_id}:{to_date}` |
| refund_decided | `admin_decide_refund` (M6) | approve: "อนุมัติคืนเงินแล้ว" / "ออเดอร์ {order_no} ได้รับ{เครดิตกระเป๋า\|คูปอง\|เงินโอน} ฿{amount}"; reject: "ไม่อนุมัติคำขอคืนเงิน" / "ออเดอร์ {order_no} — ดูเหตุผลในแอป" | `/order/track/{id}` | `refund:{refund_id}` |
| shipment_update | trigger `app.on_shipment_notify` (M5) | INSERT "พัสดุถูกจัดส่งแล้ว"; in_transit "พัสดุอยู่ระหว่างขนส่ง"; out_for_delivery "พัสดุกำลังนำส่ง"; delivered "พัสดุนำส่งสำเร็จ"; failed_attempt "นำส่งไม่สำเร็จ"; returned "พัสดุถูกตีกลับ"; exception "พัสดุมีปัญหาระหว่างขนส่ง" / body "ออเดอร์ {order_no} เลขพัสดุ {tracking_no}" | `/order/track/{id}` | `shipment:{shipment_id}:{status}` |
| coupon_issued | `admin_decide_refund`, `admin_issue_coupon` (M6) | "คุณได้รับคูปองส่วนลด" / "คูปอง ฿{amount} ใช้ได้ถึง {date}" | `/coupons` | `coupon:{coupon_id}` |
M5 creates the shipment trigger; the trigger function guards with `to_regclass('public.shipments')`.

### C.5 Coupons & refunds (M6, BE-3)

| function | auth | params | returns / errors / side effects |
|---|---|---|---|
| `list_my_coupons()` | user | | `[{id, code, amount, expires_at, used_at, status:'active'\|'used'\|'expired'\|'void', note, created_at}]` newest first, limit 100. |
| `admin_issue_coupon(p_user_id int, p_amount numeric, p_note text, p_valid_days int default null)` | admin | amount 1..100000; days default `coupon_valid_days` | `{coupon_id, code, amount, expires_at}`; `NOT_FOUND`; enqueue `coupon_issued`; audit `coupon.issued`. |
| `admin_list_coupons(p_status text default null, p_search text default null, p_limit int default 50, p_offset int default 0)` | admin | search by code / username | `[{id, code, amount, expires_at, used_order_id, used_at, status, owner:{id,username}, issued_by_username, refund_request_id, note}]` |
| `admin_void_coupon(p_coupon_id uuid, p_reason text)` | admin | reason ≥ 3 | `{status:'void'}`; `INVALID_STATE` if already used. Audit `coupon.voided`. |
| `app.apply_refund(...)` **replaced** | internal | same signature | `p_method` may be `'coupon'`: behaves like `'manual_transfer'` (no wallet credit); restock, `refunded_qty`, `orders.refunded_amount` and the `refunded` status flip unchanged. |
| `admin_decide_refund(...)` **replaced** | admin | signature as V2; `p_method` ∈ wallet / manual_transfer / coupon | Diff: validation accepts `'coupon'`; approve+coupon ⇒ after `apply_refund`, `app.issue_coupon(refund.user_id, v_amount, coupon_valid_days, admin, refund_id, 'คูปองชดเชยจากคำขอคืนเงิน')`; response gains `coupon:{id, code, amount, expires_at}\|null`; `refund_requests.refund_method='coupon'`. Both decisions enqueue `refund_decided`. |
The customer never chooses the method; admin does (business default per plan: coupon or in-app credit; cash transfer only as an exception).

### C.6 Orders core — pickup, slots, checkout (M7 `pickup_core` = BE-4; M7b `checkout_v3` = BE-5)
Rows marked **[M7b]** (only `create_order_v2`) live in `20261013000710_checkout_v3.sql`; every other row in this section is in `20261013000700_pickup_core.sql`.

| function | auth | params | returns / errors / side effects |
|---|---|---|---|
| `preview_pickup_date()` | user | – | `{enabled:boolean, pickup_date:string\|null, is_after_cutoff:boolean, order_cutoff_time:'HH:MI', pickup_start_time:'HH:MI', pickup_deadline_time:'HH:MI', location:string, cap_remaining:int\|null, is_estimate:true}`. `enabled=false` when `pickup_enabled=false`. `pickup_date=null` ⇒ no slot within `pickup_max_advance_days`. Uses `app.next_pickup_slot(now())`; no locks, no writes. `is_after_cutoff` = today is an open day and now ≥ cut-off. |
| `mark_order_arrived(p_order_id int)` | buyer | | `{order_id, arrived_at}`. Own pickup order (`NOT_FOUND`, `WRONG_FULFILLMENT`); status `paid`/`ready_for_pickup` with `pickup_date = app.bkk_today()` (else `NOT_PICKUP_DAY`), or `unclaimed` (any date); other statuses ⇒ `INVALID_STATE`. Idempotent (keeps the first `arrived_at`); inserts `pickup_events('arrived')`. |
| `admin_set_pickup_date(p_order_id int, p_date date, p_reason text)` | admin | `p_date` an open day ≥ today (`DATE_INVALID`); reason ≥ 3 | `{order_id, pickup_date, pickup_code}`. Pickup order in paid / ready_for_pickup / unclaimed (`INVALID_STATE`; also allowed when `pickup_date is null` after `pickup.slot_failed`). Ignores the cap; status back to `paid` and `ready_at/arrived_at` cleared; new code under the advisory lock; `pickup_events('admin_set')`; enqueue `pickup_postponed`; audit `pickup.admin_set`. |
| **[M7b]** `create_order_v2(p_items jsonb, p_promo_code text default null, p_payment_method text default 'wallet', p_client_request_id uuid default null, p_coupon_code text default null, p_fulfillment_method text default null)` **replaced** | user | M7 first runs `drop function if exists public.create_order_v2(jsonb, text, text, uuid);` | Returns `{order:{id, order_no, status, subtotal, discount_amount, coupon_discount_amount, total_amount, payment_method, payment_due_at, fulfillment_method, pickup_date, pickup_code}}` (`pickup_*` non-null only when already paid). Diff vs V2, in execution order: (1) idempotent replay unchanged (response now includes the new keys). (2) after auth: `not app.consents_ok(uid)` ⇒ `CONSENT_REQUIRED`. (3) after the maintenance check: `orders_paused` and not admin ⇒ `ORDERS_PAUSED` (detail = `orders_paused_message` when set). (4) method: null ⇒ `'shipping'` if `shipping_enabled` else `'pickup'`; value not in (shipping, pickup) ⇒ `VALIDATION_ERROR`; disabled ⇒ `FULFILLMENT_DISABLED`. (5) `ADDRESS_REQUIRED` check and the address text apply to `shipping` only; for `pickup` `shipping_address := pickup_location_text`. (6) pickup: `app.next_pickup_slot(now())` null or later than `bkk_today + pickup_max_advance_days` ⇒ `PICKUP_FULL`. (7) after the promo discount: coupon — `select … where upper(code) = upper(trim(p_coupon_code)) for update`; not found / other owner / voided ⇒ `COUPON_INVALID`; `used_order_id is not null` ⇒ `COUPON_USED`; `expires_at <= now()` ⇒ `COUPON_EXPIRED`; `coupon_discount := least(coupon.amount, subtotal − discount)`; `total := subtotal − discount − coupon_discount`. (8) order insert sets the new columns; if `total = 0` ⇒ `payment_method := 'free'` (no wallet debit, no QR) and the order goes straight to `paid`. (9) after insert: `update coupons set used_order_id = <order>, used_at = now() where id = … and used_order_id is null and voided_at is null`; 0 rows ⇒ raise `COUPON_USED` (whole transaction rolls back). (10) wallet or free path: after status `paid` and `sold += qty` as in V2, for pickup `perform app.assign_pickup_slot(v_order_id)`; the response is built from a refetch. (11) PromptPay path unchanged (`awaiting_payment` + `payment_due_at`); the QR amount is the post-coupon total. Audit `order.created` details add `fulfillment_method`, `coupon_discount`. |
| `svc_mark_order_paid(p_order_id int, p_payment_id uuid default null)` **replaced** | service | | Diff: after `paid` + `sold += qty`: if `fulfillment_method='pickup'` ⇒ `app.assign_pickup_slot(p_order_id, now())`; then enqueue `payment_confirmed` (C.4). Return adds `pickup_date`. The already-paid early return is unchanged (no second notification). |

### C.7 Orders integration (M8 `orders_integration` = BE-6; the rows `seller_list_orders`, `seller_dashboard_counts` and `seller_sales_summary`/`admin_sales_summary` are in M7c `20261013000720_sales_v3.sql` = BE-5) — replaced functions, behaviour diffs only
New helpers `app.order_refund_deadline(p_order_id integer) returns timestamptz` (status `picked_up`: `picked_up_at + refund_window_hours`; status `completed`: `completed_at + refund_window_hours`; else NULL) and `app.order_refund_open(p_order_id integer) returns boolean`:
- shipping: status in (`paid`,`shipped`) OR (`completed` and `now() <= deadline`);
- pickup: status in (`paid`,`ready_for_pickup`,`unclaimed`) OR (`picked_up` and `now() <= deadline`);
- AND `refunded_amount < total_amount` AND no `pending` refund_request.

| function | change |
|---|---|
| `get_order_detail(p_order_id int)` | `order` object adds: `fulfillment_method, pickup_date, pickup_code (buyer or admin only, else null), ready_at, arrived_at, picked_up_at, unclaimed_at, postponed_count, coupon_discount_amount, refund_deadline_at`; new top-level `pickup`: `{location, start_time:'HH:MI', deadline_time:'HH:MI', can_mark_arrived:boolean}` or `null` for shipping orders; `can_request_refund` = `app.order_refund_open(id)` for the buyer. Items/payment/shipments/refunds parts unchanged. |
| `request_refund(...)` | the day-window logic is replaced by `app.order_refund_open`; failure ⇒ `INVALID_STATE` with detail "เกินเวลาขอเคลมที่กำหนด ({hours} ชั่วโมงหลังรับสินค้า)" when the order is picked_up/completed past the deadline, otherwise the existing message. Rest unchanged. |
| `cancel_my_order(...)`, `svc_expire_stale_orders()` | after each cancellation `perform app.release_coupon(order_id)`. `svc_expire_stale_orders` must start from the **security-hardening version** (20261010001100, includes the `verifying` reset), not the original. |
| `admin_cancel_order(...)` | awaiting_payment branch: also `release_coupon`; refund branch allowed from `ready_for_pickup` and `unclaimed` too; `picked_up` joins `completed/refunded/cancelled` as `INVALID_STATE` (after pick-up use the refund flow). |
| `upsert_shipment(...)` | after loading the order: `fulfillment_method <> 'shipping'` ⇒ `WRONG_FULFILLMENT`. Rest unchanged. |
| `seller_list_orders(...)` | each row adds `fulfillment_method`, `pickup_date` (default status filter unchanged — pickup statuses appear because they are not awaiting_payment/cancelled). |
| `seller_dashboard_counts()` | `to_ship` = paid AND shipping; `completed` = completed + picked_up; new key `pickup_pending` = pickup orders in paid/ready_for_pickup/unclaimed; other keys unchanged. |
| `seller_sales_summary`, `admin_sales_summary` | status list becomes `('paid','shipped','completed','refunded','ready_for_pickup','picked_up','unclaimed')`. Admin `totals.discount` = Σ(discount_amount + coupon_discount_amount); `totals` adds `pickup_orders`, `shipping_orders`. |
After M8, grep for `refund_window_days` in SQL must find only comments / `get_public_settings` compat.

### C.8 Staff pickup operations (M9, BE-7) — all `staff`
Staff sees the buyer's **first/last name only** (no phone, no address). Items come from `order_items` joined to `products`/`shops`.

| function | params | returns / errors / side effects |
|---|---|---|
| `staff_list_pickup_orders(p_date date default null, p_status text default null, p_search text default null, p_limit int default 200, p_offset int default 0)` | date default `bkk_today`; status ∈ paid / ready_for_pickup / picked_up / unclaimed; search ≤ 50 chars matches exact `pickup_code`, `order_no ilike`, buyer first/last name `ilike` | `{date, counts:{total, paid, ready_for_pickup, picked_up, unclaimed, arrived}, orders:[{order_id, order_no, pickup_code, status, buyer_name, item_count, items:[{product_name, qty, shop_name}], arrived_at, ready_at, picked_up_at, unclaimed_at, postponed_count, pickup_date, is_late_pickup}]}`. Order: arrived-and-not-picked-up first (by `arrived_at`), then ready, paid, unclaimed, picked_up. `counts` ignore status/search filters. Row set: `pickup_date = d` OR (`status='unclaimed'` AND `d = bkk_today`) so late pickers can be served. `is_late_pickup` = picked_up with `unclaimed_at is not null`. |
| `staff_pack_list(p_date date default null)` | | `{date, total_orders, by_product:[{product_id, product_name, shop_id, shop_name, total_qty, order_count}], by_shop:[{shop_id, shop_name, total_qty}]}` over pickup orders in paid / ready_for_pickup with `pickup_date = d`. |
| `staff_mark_ready(p_order_ids int[])` | 1..100 ids | `{updated:[int], skipped:[{order_id, reason:'NOT_PAID'\|'NOT_TODAY'\|'WRONG_FULFILLMENT'\|'NOT_FOUND'}]}`. Per order (`for update skip locked`): pickup + `paid` + `pickup_date = bkk_today` ⇒ `ready_for_pickup`, `ready_at = now()`, `pickup_events('ready')`, enqueue `order_ready`. Never raises per order. One audit row `pickup.marked_ready` with the id list. |
| `staff_handover_order(p_order_id int, p_code text)` | code = 4 digits (`VALIDATION_ERROR`) | `{order_id, picked_up_at, handover_seconds:int\|null, was_unclaimed:boolean}`. Errors: `NOT_FOUND`, `WRONG_FULFILLMENT`, `INVALID_STATE` (status not paid / ready_for_pickup / unclaimed; `paid` additionally needs `pickup_date <= bkk_today`), `CODE_MISMATCH`. Success: `status='picked_up'`, `picked_up_at = now()`, `handed_over_by = staff`; `pickup_events('picked_up')` with the order's current `pickup_date`; audit `pickup.handed_over`. Failed attempts are NOT persisted (the raise rolls the transaction back); the `handover_failed` enum value is reserved. `handover_seconds` = `picked_up_at − arrived_at` or null. |
| `staff_mark_unclaimed(p_order_ids int[])` | 1..100 | `{updated:[int], skipped:[…]}` — pickup + `ready_for_pickup` + (`pickup_date < bkk_today` OR today and now ≥ deadline) ⇒ `unclaimed`, `unclaimed_at = now()`, `pickup_events('unclaimed')`. |
| `staff_postpone_order(p_order_id int, p_reason text default null)` | | `{order_id, pickup_date, pickup_code}`. Pickup + status paid / ready_for_pickup / unclaimed else `INVALID_STATE`. New date = first open, non-full day strictly after `greatest(bkk_today, current pickup_date)` (call `app.next_pickup_slot` with `p_at := (greatest(app.bkk_today(), pickup_date)::timestamp + interval '1 hour') at time zone 'Asia/Bangkok'`, i.e. a time before cut-off, so the cut-off rule is neutral). Sets status `paid`, `pickup_date`, new code (advisory lock + `app.gen_pickup_code`), clears `ready_at/arrived_at`, `postponed_count + 1`; `pickup_events('postponed', from_date, to_date, reason)`; enqueue `pickup_postponed`; audit `pickup.postponed`. |
| `svc_close_pickup_day()` | service (cron) | `{unclaimed:int, auto_postponed:int}`. (a) `ready_for_pickup` pickup orders with `pickup_date < bkk_today`, or `pickup_date = bkk_today` and `bkk_now_time() >= pickup_deadline_time` ⇒ `unclaimed` (+event, +`unclaimed_at`). (b) `paid` pickup orders with `pickup_date < bkk_today`, or today past the deadline ⇒ auto-postponed exactly like `staff_postpone_order` (event `auto_postponed`, actor NULL, reason 'ไม่ได้เตรียมของทันภายในวันรับ') + notification. Idempotent (`for update skip locked`). Audit one `pickup.day_closed` summary only when something changed. |
| `svc_enqueue_pickup_reminders()` | service (cron) | Pickup orders `ready_for_pickup`, `pickup_date = bkk_today`, `arrived_at is null`, and `bkk_now_time()` between `pickup_deadline_time − pickup_reminder_minutes` and `pickup_deadline_time` ⇒ enqueue `pickup_reminder` (dedupe key makes repeated cron runs harmless). Returns `{enqueued:int}`. |

### C.9 QC (M10, BE-8)

| function | auth | params | returns / errors / side effects |
|---|---|---|---|
| `list_qc_criteria(p_include_inactive boolean default false)` | any authenticated | `include_inactive` honoured for admin only | `[{id, category, title, description, example_image_url, sort_order, is_active}]` by `sort_order, id`. |
| `admin_upsert_qc_criteria(p_id int default null, p_category text, p_title text, p_description text default null, p_example_image_url text default null, p_sort_order int default 0, p_is_active boolean default true)` | admin | url null or `https://…/storage/v1/object/public/public-media/…` (`VALIDATION_ERROR`) | `{id}`; audit `qc.criteria_saved`. |
| `staff_record_qc(p_product_id int, p_accepted_qty int, p_rejected_qty int, p_reason text default null, p_note text default null, p_photo_paths text[] default '{}', p_criteria_id int default null)` | staff | qty 0..100000 each, sum > 0 (`QC_QTY_INVALID`); rejected > 0 needs reason (`QC_REASON_REQUIRED`) and 1–5 photos (`QC_PHOTO_REQUIRED`); each photo path must start with `auth.uid()::text || '/qc/'` (`INVALID_PATH`) | `{qc_id, product_id, shop_id, stock_before, stock_after, stock_deducted, shortfall_qty, warning:string\|null}`. Steps: product exists (`NOT_FOUND`) and is locked (`select … for update`); insert `qc_records`; `applied := least(stock, rejected)`; if `applied > 0`: `set_config('plk.stock_reason','qc_reject',true)`, `set_config('plk.stock_note','QC #'||qc_id,true)`, `update public.products set stock = stock - applied where id = p` (ONLY `stock` changes ⇒ passes the `products_before_write` early-return branch; never touch `sold`/`status`/other columns), then reset both GUCs to `''`; store `stock_deducted`, `shortfall_qty = rejected − applied`; `warning` = 'จำนวนที่ตีกลับมากกว่าสต็อกคงเหลือ {n} ชิ้น — ต้องแจ้งแอดมินจัดการออเดอร์ที่ได้รับผลกระทบ' when shortfall > 0. Audit `qc.recorded`. |
| `staff_list_qc_records(p_from date default null, p_to date default null, p_limit int default 50, p_offset int default 0)` | staff | default last 7 days | `[{id, product_id, product_name, shop_id, shop_name, accepted_qty, rejected_qty, reason, note, photo_paths, stock_deducted, shortfall_qty, recorded_by_name, recorded_at}]` |
| `admin_list_qc_records(p_from date, p_to date, p_shop_id int default null, p_only_shortfall boolean default false, p_limit int default 50, p_offset int default 0)` | admin | range ≤ 366 d | same row shape plus `shortfall_ack_at, shortfall_note, criteria_title`. |
| `admin_ack_qc_shortfall(p_qc_id bigint, p_note text)` | admin | note ≥ 3 | `{qc_id, shortfall_ack_at}`; `INVALID_STATE` when shortfall = 0. Audit `qc.shortfall_acked`. |
| `admin_qc_shop_stats(p_from date, p_to date)` | admin | | `[{shop_id, shop_name, records, accepted_qty, rejected_qty, reject_rate:number\|null, shortfall_qty, top_reason:string\|null}]` sorted by reject_rate desc (rate = rejected ÷ (accepted + rejected), 4 decimals, null when the denominator is 0). |

### C.10 Reconciliation & KRI (M11, BE-9) — all admin

| function | params | returns / errors / side effects |
|---|---|---|
| `admin_get_daily_payments(p_date date)` | not in the future (`DATE_INVALID`) | `{date, system_total, system_count, by_purpose:{order:{total,count}, wallet_topup:{total,count}}, manual_refund_total, payments:[{id, purpose, order_id, order_no, user:{id,username}, amount, paid_at, confirmed_by, slip_trans_ref}], reconciliation:{id, bank_total, system_total, system_count, diff, note, recorded_by_username, updated_at}\|null}`. Source: `payments where status='paid' and (paid_at at time zone 'Asia/Bangkok')::date = p_date`. `manual_refund_total` = Σ approved `refund_requests` with `refund_method='manual_transfer'` decided that Bangkok day (information only). |
| `admin_save_reconciliation(p_date date, p_bank_total numeric, p_note text default null)` | bank_total 0..100000000; note ≤ 1000 | Recomputes system totals NOW (snapshot) and upserts by `recon_date`; `diff = bank_total − system_total`. Returns `{recon_date, system_total, system_count, bank_total, diff, matched:boolean}` (`matched` = `diff = 0`). Audit `reconciliation.saved` `{date, system_total, bank_total, diff}`. |
| `admin_list_reconciliations(p_from date, p_to date)` | ≤ 366 d | `[{recon_date, system_total, system_count, bank_total, diff, note, recorded_by_username, updated_at}]` newest first. |
| `admin_kri_dashboard(p_from date, p_to date, p_group text default 'day')` | group day / week; range ≤ 366 d (`DATE_INVALID`) | JSON below. |

`admin_kri_dashboard` return shape (numbers are `null` when there is no data; rates are fractions 0..1 rounded to 4 decimals; seconds rounded to integers):
```json
{
  "range": {"from": "2026-10-13", "to": "2026-10-19", "group": "day"},
  "handover": {"avg_seconds": 95, "median_seconds": 80, "samples": 42, "target_seconds": 120, "meets_target": true},
  "unclaimed": {"unclaimed": 2, "handled": 60, "rate": 0.0333, "target_rate": 0.05, "meets_target": true},
  "qc": {"accepted_qty": 480, "rejected_qty": 12, "reject_rate": 0.0244,
         "by_shop": [{"shop_id": 3, "shop_name": "…", "accepted_qty": 100, "rejected_qty": 5, "reject_rate": 0.0476, "records": 4}]},
  "series": [{"period": "2026-10-13", "handover_avg_seconds": 90, "handover_samples": 8,
              "unclaimed": 0, "handled": 12, "unclaimed_rate": 0, "qc_accepted": 100, "qc_rejected": 2, "qc_reject_rate": 0.0196}]
}
```
SQL rules: handover = orders with `arrived_at is not null and picked_up_at >= arrived_at` and Bangkok date of `picked_up_at` in range (`extract(epoch from picked_up_at - arrived_at)`; median via `percentile_cont(0.5)`); unclaimed / handled from `pickup_events` where `event = 'unclaimed'` / `event in ('picked_up','unclaimed')` and `pickup_date` in range, counted as distinct `(order_id, pickup_date)`; QC from `qc_records` by Bangkok date of `recorded_at`; `period` = the day, or the Monday date (`date_trunc('week', …)`) for `week`. `meets_target`: handover `avg_seconds <= 120`; unclaimed `rate < 0.05`.

---

## D. Cron jobs and Edge Functions

### D.1 Cron (migration M12 `20261013001200_cron_jobs_v3.sql`, BE-1; same idempotent pattern as `20261010001000_cron_jobs.sql`: `cron.unschedule` if exists → `cron.schedule`, each in a `do $$ … exception when others then raise warning` block). pg_cron runs in **UTC**; every function below converts to Asia/Bangkok internally, so the schedule needs no timezone math.

| job | schedule | command |
|---|---|---|
| `plk_close_pickup_day` | `*/5 * * * *` | `select public.svc_close_pickup_day();` (marks ready orders `unclaimed` after the deadline, auto-postpones unprepared `paid` orders) |
| `plk_pickup_reminders` | `*/5 * * * *` | `select public.svc_enqueue_pickup_reminders();` |
| `plk_push_dispatch` | `* * * * *` | the `plk_poll_shipments` pattern: `do $job$ … select decrypted_secret from vault.decrypted_secrets where name='plk.project_url' / 'plk.cron.secret'; if either is null → raise notice + return; perform net.http_post(url := v_url || '/functions/v1/push-dispatch', headers := jsonb_build_object('x-cron-secret', v_secret, 'Content-Type','application/json'), body := '{}'::jsonb); $job$` |
| `plk_cleanup_v3` | `37 3 * * *` | `select public.svc_outbox_cleanup();` |

### D.2 Edge Functions
| Function | verify_jwt | Owner | Purpose |
|---|---|---|---|
| `push-dispatch/index.ts` | false (checks `x-cron-secret` = `CRON_SECRET`, like `shipment-poll`) | BE-10 | FCM sender, below |
| `admin-account-cleanup/index.ts` | true (+`requireAdmin`) | BE-2 | C.2 |
| `auth-flow/index.ts` | false | BE-2 | consent changes (C.1) |
| `_shared/fcm.ts` (new) | – | BE-10 | FCM helpers |
| `_shared/auth.ts` (edit) | – | BE-1 | `Profile.level` union + `needs_consent`, `requireStaff` |
`supabase/config.toml` (BE-1) adds `[functions.push-dispatch] verify_jwt = false` and `[functions.admin-account-cleanup] verify_jwt = true`.

**`push-dispatch`** (secrets: `CRON_SECRET`, `FCM_SERVICE_ACCOUNT` — an **Edge secret** holding the whole Firebase service-account JSON, same class as `ANTHROPIC_API_KEY`; `supabase secrets set FCM_SERVICE_ACCOUNT="$(cat service-account.json)"`).
1. Verify header `x-cron-secret` (constant-time compare) else 401 envelope `FORBIDDEN`.
2. `loadServiceAccount()` reads `Deno.env.get('FCM_SERVICE_ACCOUNT')`, `JSON.parse`, requires `project_id`, `client_email`, `private_key`. If missing/invalid ⇒ respond `ok({configured:false, claimed:0})` **without claiming** (rows stay `queued`; `svc_outbox_cleanup` expires them after 3 days). Log one warning line, never the secret.
3. `svc_outbox_claim(50)`; process with concurrency 10 and a 50 s total budget (rows not processed in time are returned to `queued` by the 5-minute stale-`sending` reset).
4. Per token call `sendFcm`; a row is `sent` if at least one token succeeded; `retry` if every failure was retryable; `failed` otherwise; collect `invalid_token_ids`.
5. `svc_outbox_report(results)`; respond `ok({configured:true, claimed, sent, failed, retried, skipped})`.

**`_shared/fcm.ts`** exports (fixed signatures):
```ts
export interface FcmServiceAccount { project_id: string; client_email: string; private_key: string }
export function loadServiceAccount(): FcmServiceAccount | null
export async function getAccessToken(sa: FcmServiceAccount): Promise<string>   // cached in module scope until exp-60s
export type FcmResult = { ok: true } | { ok: false; retry: boolean; invalidToken: boolean; error: string }
export async function sendFcm(sa: FcmServiceAccount, token: string,
  msg: { title: string; body: string; data: Record<string, string> }): Promise<FcmResult>
```
- Access token (VERIFY against Google docs): build JWT `{iss: client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat+3600}` signed RS256 with WebCrypto (`crypto.subtle.importKey('pkcs8', pem→DER, {name:'RSASSA-PKCS1-v1_5', hash:'SHA-256'}, false, ['sign'])`); `POST https://oauth2.googleapis.com/token` form `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=<jwt>` → `access_token`.
- Send: `POST https://fcm.googleapis.com/v1/projects/{project_id}/messages:send`, `Authorization: Bearer <access_token>`, body `{"message":{"token":"…","notification":{"title","body"},"data":{…strings},"android":{"priority":"HIGH","notification":{"channel_id":"default"}}}}`.
- Mapping: 200 ⇒ ok; HTTP 404 or error `status` `NOT_FOUND`/`UNREGISTERED`, or 400 `INVALID_ARGUMENT` mentioning "token" ⇒ `invalidToken`; 401/403 ⇒ drop cached token, `retry:true`; 429/5xx/network ⇒ `retry:true`; other 4xx ⇒ `retry:false`. 10 s timeout per call.

**Secrets summary (V3)**: new Edge secret `FCM_SERVICE_ACCOUNT`; no new Vault entries (`plk.cron.secret`, `plk.project_url` reused). `google-services.json` (Firebase Android app `com.peak.plookpinto`) goes to `plookpinto-frontend/` and is referenced by `app.json` — it is a client config file, not a server secret.

---

## E. Frontend

### E.1 Dependencies and native config (FE-1B)
- `npx expo install expo-document-picker expo-notifications` (versions pinned by Expo SDK 56; run in `plookpinto-frontend`, commit `package.json` + lockfile). No markdown npm package.
- `app.json`: `plugins` += `["expo-notifications", {"color": "#5b8c4d"}]` (add `"expo-document-picker"` only if its docs for SDK 56 require the config plugin — VERIFY). FE-1B does NOT add `android.googleServicesFile`: the owner adds that key together with the real `google-services.json` (SETUP-BACKEND step, I.4) — never commit a fake file.
- New native modules ⇒ a new Android build is required (the `android/` folder exists in the repo; build with `npx expo run:android`; whether `expo prebuild` is needed to apply the notifications plugin and `google-services.json` is a VERIFY item — DOC package records the outcome). Expo Go cannot receive remote push.

### E.2 API module map (FE-1A owns **all** files under `src/lib/api/`, `src/types/api.ts`, `src/lib/errors.ts`, `src/lib/labels.ts`)
Wrapper style = V2: `export function fn(input: XInput): Promise<XOutput> { return callRpc<XOutput>('rpc_name', { ...input }); }`, input keys are the SQL parameter names (`p_*`). Edge wrappers use `callEdge`. Output types mirror the JSON in §C exactly (camel-free: keep snake_case keys).

| file | exports (TS name → backend) |
|---|---|
| `legal.ts` | `getCurrentLegalDocuments(input?)`→`get_current_legal_documents`; `getLegalDocument`; `adminListLegalVersions`; `adminPublishLegalDocument`; `acceptLegalDocuments`; `getMyConsents`; `requestAccountDeletion`; `cancelAccountDeletionRequest`; `getMyDeletionRequest`; `adminListDeletionRequests`; `adminProcessDeletion`; `adminAccountCleanup(requestId)`→Edge `admin-account-cleanup`. Types: `LegalDocType = 'terms'\|'privacy'\|'seller_mou'`, `LegalDocument`, `LegalVersionRow`, `MyConsents`, `DeletionRequest`, … |
| `pickup.ts` | `previewPickupDate`; `markOrderArrived`; `adminSetPickupDate`; `listClosedDates`; `adminSetClosedDate`; `adminRemoveClosedDate` |
| `staff.ts` | `staffListPickupOrders`; `staffPackList`; `staffMarkReady`; `staffHandoverOrder`; `staffMarkUnclaimed`; `staffPostponeOrder` |
| `qc.ts` | `listQcCriteria`; `adminUpsertQcCriteria`; `staffRecordQc`; `staffListQcRecords`; `adminListQcRecords`; `adminAckQcShortfall`; `adminQcShopStats`; const `QC_REASONS` (value list) |
| `coupons.ts` | `listMyCoupons`; `adminIssueCoupon`; `adminListCoupons`; `adminVoidCoupon` |
| `push.ts` | `registerPushToken`; `unregisterPushToken` |
| `finance.ts` | `adminGetDailyPayments`; `adminSaveReconciliation`; `adminListReconciliations`; `adminKriDashboard` |
| `orders.ts` (edit) | `createOrderV2` input gains optional `p_coupon_code`, `p_fulfillment_method` |
| `auth.ts` (edit by **FE-2**, not FE-1A) | `register` / `signupComplete` inputs gain `accepted_terms_version`, `accepted_privacy_version` |

`src/types/api.ts` edits (FE-1A): `Profile.level: 'user'|'staff'|'admin'`; `Profile.needs_consent: boolean`; `Profile.pending_consents: {doc_type, version, title}[]`; `OrderStatus` += `ready_for_pickup|picked_up|unclaimed`; `StockReason` += `qc_reject`; `PublicSettings` gains the keys in C.3 (`fulfillment`, `legal`, `orders_paused`, `orders_paused_message`, `refund_window_hours`, `coupon_valid_days`); order detail types gain the C.7 keys; `CreateOrderV2Input/Output` per C.6; `AdminSetUserLevelInput.p_level: 'user'|'staff'|'admin'`; refund method union += `'coupon'`; `AdminDecideRefundOutput.coupon`; `SellerDashboardCounts.pickup_pending`.
`src/lib/labels.ts` (new, FE-1A): `ORDER_STATUS_LABEL` (adds `ready_for_pickup: 'พร้อมรับที่ประตู 7'`, `picked_up: 'รับสินค้าแล้ว'`, `unclaimed: 'ไม่ได้มารับ'`), `ORDER_STATUS_COLOR`, `QC_REASON_LABEL` (`bruised` ช้ำ, `rotten` เน่าเสีย, `wrong_spec` สเปกไม่ตรง, `short_weight` ปริมาณไม่ครบ, `bad_temperature` อุณหภูมิไม่ผ่าน, `packaging` บรรจุภัณฑ์เสียหาย, `expired` หมดอายุ, `other` อื่น ๆ), `LEGAL_DOC_LABEL` (`terms` ข้อกำหนดการใช้งาน, `privacy` นโยบายความเป็นส่วนตัว, `seller_mou` บันทึกข้อตกลง (MOU) ผู้ขาย), `formatThaiDateLong(iso: string)` (e.g. `พฤหัสบดีที่ 15 ตุลาคม 2569`, Buddhist year), `formatThaiDateShort` (`15 ต.ค. 69`), `formatTimeHM`.

### E.3 Shared components and infrastructure (FE-1B)
- `src/lib/markdown.ts` + `src/components/MarkdownView.tsx` — **in-house renderer, no dependency.**
  ```ts
  export type MdSpan = { text: string; bold?: boolean; italic?: boolean };
  export type MdBlock =
    | { type: 'heading'; level: 1 | 2 | 3; spans: MdSpan[] }
    | { type: 'paragraph'; spans: MdSpan[] }
    | { type: 'ul'; items: MdSpan[][] }
    | { type: 'ol'; start: number; items: MdSpan[][] }
    | { type: 'quote'; spans: MdSpan[] }
    | { type: 'hr' };
  export function parseMarkdown(src: string): MdBlock[];   // pure, never throws
  export function parseInline(text: string): MdSpan[];     // pure
  ```
  Block rules (line based; normalise `\r\n`/`\r`→`\n`, strip leading BOM, tabs→2 spaces): blank line ends the current block; `^#{1,6}\s+(.+)$` → heading (level capped at 3); `^\s*([-*_])(\s*\1){2,}\s*$` → hr; `^\s*[-*+]\s+(.+)` → ul item (a following line indented ≥ 2 spaces that is not itself a list marker is appended to the previous item with a space); `^\s*(\d+)[.)]\s+(.+)` → ol item (`start` = first number); `^>\s?(.*)` → quote (consecutive lines joined with `\n`); fenced code (```` ``` ````) lines are emitted as paragraph blocks with raw text and no inline parsing; any other line → paragraph (consecutive non-blank lines joined with a single space). Nested lists are flattened to one level. Tables/images/HTML are shown as plain paragraph text.
  Inline rules: `***x***` bold+italic; `**x**` / `__x__` bold; `*x*` / `_x_` italic (underscore form only when surrounded by non-word chars); `[label](url)` → `label` only (link is NOT clickable and the URL is dropped); `` `x` `` → plain `x`; `\*` style escapes for `\ ` * _ { } [ ] ( ) # + - . ! > `` ` ``; unmatched markers stay literal.
  `MarkdownView` props: `{ source: string }` (memoised parse). Renders nested `<Text>` inside `<View>`: h1 `text-xl font-ibm-bold`, h2 `text-lg font-ibm-bold`, h3 `text-base font-ibm-bold`, paragraph `text-sm leading-6 text-slate-700`, list item row = fixed-width marker (`•` or `n.`) + text, quote `border-l-4 border-[#b1c2a3] bg-slate-50 pl-3 py-1`, hr `h-px bg-slate-200 my-3`; bold = `font-ibm-bold` (never `fontWeight`, fonts are family-based), italic = `fontStyle: 'italic'`; `selectable`. It is rendered inside the caller's `ScrollView` (VERIFY performance with a 200 KB document; if slow, switch to a `FlatList` over blocks).
- `src/components/ConsentGate.tsx`: inside `<AppUpdateGate>` in `(tabs)/_layout.tsx`: `const {status, profile} = useAuth(); const path = usePathname();` — when `status==='signedIn' && profile?.needs_consent` and `path` does not start with `/legal`, `/login`, `/register` ⇒ `return <Redirect href="/legal/accept" />`, else `children`. Server-side enforcement exists independently (C.1/C.6).
- `src/lib/push.ts` and `src/components/PushRegistrar.tsx` (mounted once in `_layout.tsx` inside `AuthProvider`, renders `null`): `push.ts` exports
  ```ts
  export type PushPermission = 'granted' | 'denied' | 'undetermined';
  export interface PushState { supported: boolean; permission: PushPermission; enabled: boolean; token: string | null }
  export function getPushState(): Promise<PushState>;
  export function enablePush(): Promise<{ ok: boolean; reason?: 'UNSUPPORTED' | 'DENIED' | 'NO_TOKEN' | 'ERROR' }>;
  export function disablePush(): Promise<void>;
  export function refreshPushTokenIfEnabled(): Promise<void>;     // silent; no permission prompt
  export function unregisterCurrentDevice(): Promise<void>;       // best effort, never throws
  export function installNotificationHandlers(onRoute: (route: string) => void): () => void;
  ```
  Behaviour: preference stored in AsyncStorage key `plk_push_pref` (`'on'|'off'`, absent = off until the user enables). `supported` = Android && not Expo Go (`Constants.appOwnership !== 'expo'`, VERIFY). `enablePush`: `Notifications.requestPermissionsAsync()` → on grant `Notifications.setNotificationChannelAsync('default', {name:'การแจ้งเตือน', importance: HIGH})` → `Notifications.getDevicePushTokenAsync()` (`.data` string = FCM token on Android) → `registerPushToken({p_token, p_platform:'android'})` → pref `on`. `disablePush`: `unregisterPushToken` for the stored token, pref `off`. `PushRegistrar`: on `status==='signedIn'` and pref `on` and permission granted ⇒ `refreshPushTokenIfEnabled()` (once per app start/login); `installNotificationHandlers` sets `Notifications.setNotificationHandler` (show banner/list + sound in foreground) and a response listener that calls `router.push(data.route)` for routes beginning with `/order/`, `/coupons`, `/account/` only (whitelist). The app never prompts for permission automatically; the prompt is the Settings switch (E.4 FE-2).
- `AuthContext.signOut` (FE-1B edit): call `unregisterCurrentDevice()` (await, try/catch) BEFORE `supabase.auth.signOut` so the token is detached while the session is still valid.
- `src/lib/supabase.ts` (FE-1B edit): `PrivateCategory` += `'qc'`.
- `src/app/(tabs)/_layout.tsx` (FE-1B edit): wrap order = `AuthProvider > CartProvider > AppUpdateGate > ConsentGate > (PushRegistrar + Stack)`.

### E.4 Screens by package (route = file path under `src/app/(tabs)/`; Thai labels are literal)

**FE-2 — Auth consent, legal, privacy, notifications (settings), admin legal & deletion**
| file | change |
|---|---|
| `register/index.tsx` (edit) | loads `getCurrentLegalDocuments(['terms','privacy'])` (anon); checkbox row "ฉันได้อ่านและยอมรับ ข้อกำหนดการใช้งาน และ นโยบายความเป็นส่วนตัว" (the two names are links to `/legal/terms`, `/legal/privacy`); submit button stays disabled until checked; sends both versions in `register` and forwards them as route params to verify-otp. |
| `login/verify-otp.tsx` (edit) | signup mode passes the versions to `signupComplete`; on `CONSENT_OUTDATED` read `error.extra.current`, show "เอกสารมีการอัปเดต" + button "ยอมรับเวอร์ชันล่าสุด" and retry with the new numbers. |
| `lib/api/auth.ts` (edit) | the two new fields on register/signup_complete inputs. |
| `legal/[docType].tsx` (new) | viewer for `terms`/`privacy`/`seller_mou`; query `?version=N` optional; title, "เวอร์ชัน {n} · เผยแพร่ {formatThaiDateShort}", `MarkdownView`; works signed-out. |
| `legal/accept.tsx` (new) | re-accept gate: shows each pending doc (title + `MarkdownView`, collapsible, newest version) → one checkbox "ฉันได้อ่านและยอมรับเอกสารข้างต้น" → button "ยอมรับและดำเนินการต่อ" ⇒ `acceptLegalDocuments(items,'reaccept')` → `refreshProfile()` → `router.replace('/home')`; secondary link "ออกจากระบบ"; Android back button disabled (`BackHandler`). |
| `account/privacy.tsx` (new) | sections: เอกสารที่ใช้บังคับ (links), ประวัติการยอมรับ (`getMyConsents`: title · เวอร์ชัน · วันที่), "ขอลบบัญชี" card (explains: ข้อมูลส่วนบุคคลจะถูกลบ/ทำให้ไม่สามารถระบุตัวตนได้; ประวัติคำสั่งซื้อและการเงินที่กฎหมายกำหนดจะถูกเก็บโดยไม่ระบุตัวตน); button "ขอลบบัญชี" → Alert confirm → reason input → `requestAccountDeletion`; shows existing request status (รอตรวจสอบ / อนุมัติแล้ว / ไม่อนุมัติ + admin_note) and "ยกเลิกคำขอ"; `DELETION_BLOCKED` detail shown in a red box. |
| `account/notifications.tsx` (new) | `Switch` "รับการแจ้งเตือน" (⇒ `enablePush`/`disablePush`); states: unsupported (Expo Go/iOS) text "อุปกรณ์นี้ยังไม่รองรับการแจ้งเตือน"; permission denied ⇒ text + button "เปิดในการตั้งค่าเครื่อง" (`Linking.openSettings()`); lists the 5 notification types. |
| `account/settings.tsx` (edit) | `notifications` item → `href '/account/notifications'`; `privacy` → `'/account/privacy'`; `rules` → `'/legal/terms'`; `policy` → `'/legal/privacy'`. (FE-2 is the only editor of this file.) |
| `account/open-shop/apply.tsx` (edit) | MOU checkbox "ฉันยอมรับบันทึกข้อตกลง (MOU) สำหรับผู้ขาย (เวอร์ชัน {n})" + link "อ่าน MOU" → `/legal/seller_mou`; on submit first `acceptLegalDocuments([{doc_type:'seller_mou',version}],'shop_apply')` then the existing `submit_shop_application`. `CONSENT_REQUIRED` shown inline. |
| `admin/legal/index.tsx` (new) | three cards (one per `LEGAL_DOC_LABEL`) with current version + date; buttons "ดูฉบับปัจจุบัน", "ประวัติเวอร์ชัน" (modal list from `adminListLegalVersions`, tap ⇒ `/legal/<type>?version=N`), "อัปโหลดไฟล์ .md". **Upload flow (state machine in the screen)**: (1) `DocumentPicker.getDocumentAsync({type:'*/*', copyToCacheDirectory:true, multiple:false})` — cancel ⇒ stay; (2) validate: name ends with `.md`/`.markdown`/`.txt` else Alert "รองรับเฉพาะไฟล์ .md"; `asset.size <= 204800` else Alert "ไฟล์ใหญ่เกิน 200 KB"; (3) text = `FileSystem.readAsStringAsync(uri)` from `expo-file-system/legacy` (UTF-8; same import style as `lib/supabase.ts`), strip BOM; (4) **preview step**: title input (prefilled from the first `# ` heading or the file name), stats (ขนาด KB, จำนวนบรรทัด), banner "เมื่อเผยแพร่ ผู้ใช้ทุกคนต้องกดยอมรับเอกสารใหม่" (terms/privacy only), `MarkdownView` of the text; buttons "เลือกไฟล์ใหม่" and "เผยแพร่เวอร์ชันใหม่" (Alert confirm: "เผยแพร่เป็นเวอร์ชัน {n+1} ใช่หรือไม่ ย้อนกลับไม่ได้"); (5) `adminPublishLegalDocument` → success Alert → reload cards. |
| `admin/approve-shops/index.tsx` (edit) | each application shows "MOU ที่ยอมรับ: เวอร์ชัน {shop.mou_version} เมื่อ {date}"; red badge "ไม่ใช่เวอร์ชันปัจจุบัน" when different from `getPublicSettings().legal.seller_mou`; `null` ⇒ "ยังไม่ได้ยอมรับ MOU". Approving is not blocked by it. |
| `admin/deletion-requests/index.tsx` (new) | tabs รอดำเนินการ / อนุมัติแล้ว / ไม่อนุมัติ; card = user, reason, wallet balance, live blockers (red); buttons "อนุมัติและลบข้อมูลส่วนบุคคล" (confirm; then automatically `adminAccountCleanup`) and "ปฏิเสธ" (note required); on approved rows with no `cleanup_done_at` show "ลองลบไฟล์อีกครั้ง". |

**FE-3 — Buyer: pickup checkout, order screen, coupons; seller order views**
| file | change |
|---|---|
| `cart/index.tsx` (edit) | "วิธีรับสินค้า" radio cards: "รับที่ประตู 7 โรงเรียน" and "จัดส่งทางพัสดุ" (only enabled ones from `getPublicSettings().fulfillment`; default pickup when enabled). Address block + `ADDRESS_REQUIRED` handling only for shipping. Pickup preview text from `previewPickupDate()` (refetch on focus, on method change, every 60 s): "ชำระเงินก่อน {cutoff} น. จะรับสินค้าได้วันที่ {formatThaiDateLong} (ประมาณการ — ยืนยันวันที่จริงหลังชำระเงิน) · รับภายใน {deadline} น."; `is_after_cutoff` ⇒ extra line "เลยเวลาตัดรอบของวันนี้แล้ว"; `pickup_date === null` ⇒ red "ขณะนี้ไม่มีรอบรับสินค้าว่าง" and checkout disabled. `orders_paused` ⇒ banner (with message) and checkout disabled. Coupon: row "ใช้คูปอง" → list of ACTIVE coupons (`listMyCoupons`) → choose one → summary line "คูปอง -฿{min(amount, subtotal − promo)}" (note "คูปองที่เกินยอดชำระไม่ทอนคืน" when amount > payable); sends `p_coupon_code`, `p_fulfillment_method`. Checkout button text unchanged. The per-attempt `client_request_id` ref must also reset when method or coupon changes (existing pattern). After success: pickup + wallet/free ⇒ `/order/track/{id}`; PromptPay ⇒ existing pay screen. |
| `order/track/[id].tsx` (edit) | for `fulfillment_method==='pickup'` replace the shipment timeline by card "การรับสินค้าที่ประตู 7": date (`formatThaiDateLong(pickup_date)`), **large code** (`text-5xl font-ibm-bold tracking-[8px]` in a bordered box, caption "แสดงรหัสนี้ให้เจ้าหน้าที่"), status chip (labels.ts), 3-step progress (ชำระเงินแล้ว → พร้อมรับ → รับสินค้าแล้ว), "รับภายใน {deadline} น.", button **"ถึงแล้ว"** (shown when `pickup.can_mark_arrived && !arrived_at`; calls `markOrderArrived`; afterwards text "แจ้งเจ้าหน้าที่แล้ว เมื่อ {time}"), `unclaimed` warning box (text from the policy: เก็บในตู้เย็นโรงเรียน ไม่รับประกันความสดวันถัดไป — ติดต่อเจ้าหน้าที่), `postponed_count>0` note "เลื่อนมาจากรอบก่อน". Summary shows "คูปอง -฿…" when > 0. Refund area shows "ขอเคลมได้ถึง {refund_deadline_at}". Polls `getOrderDetail` every 20 s while status ∈ paid/ready_for_pickup and the screen is focused. Shipping orders keep the existing UI. |
| `history/index.tsx` (edit) | use `ORDER_STATUS_LABEL/COLOR` from `labels.ts`; tab "พร้อมรับ" filters `ready_for_pickup`; "สำเร็จ" tab includes `completed` and `picked_up`; pickup rows show a small chip "รับที่โรงเรียน · {formatThaiDateShort(pickup_date)}" (needs `fulfillment_method, pickup_date` in the existing select). |
| `coupons/index.tsx` (new) | title "คูปองของฉัน"; sections ใช้ได้ / ใช้แล้วหรือหมดอายุ; card = code (tap to copy), `฿amount`, "หมดอายุ {formatThaiDateShort}", status chip; empty state; footer note "ใช้ได้ 1 คูปองต่อ 1 ออเดอร์ ที่หน้าตะกร้า". |
| `wallet/index.tsx` (edit) | add row "คูปองของฉัน ({n} ใบที่ใช้ได้})" → `/coupons`. |
| `manage-shop/product.tsx` (edit) | refund text uses `refund_window_hours` ("เคลมได้ภายใน {n} ชั่วโมงหลังรับสินค้า") instead of `refund_window_days`. |
| `account/open-shop/orders.tsx` (edit, seller orders) | `STATUS_LABEL_TH` becomes a `Record<OrderStatus,…>` built from `labels.ts`; for rows with `fulfillment_method==='pickup'` hide the tracking-number form and show chip "รับที่โรงเรียน · {formatThaiDateShort(pickup_date)}" plus the note "ไม่ต้องจัดส่ง — ส่งมอบสินค้าให้ทีมโรงเรียนตามรอบ". |
| `product-stock/[id].tsx` (edit) | `REASON_LABEL_TH` gains `qc_reject: 'ตีกลับจากการตรวจรับ (QC)'`. |
| `order-count/index.tsx` (edit) | add tile "รอรับที่โรงเรียน" from `pickup_pending`; "สำเร็จ" already includes `picked_up` server-side. |

**FE-4 — Staff area and role assignment**
| file | change |
|---|---|
| `staff/_layout.tsx` (new) | like `admin/_layout.tsx`: signedOut ⇒ `/login`; loading spinner; `profile.level` not in ('staff','admin') ⇒ `<Redirect href="/account" />`; else `<Stack screenOptions={{headerShown:false}} />`. |
| `staff/index.tsx` (new) | header "งานหน้างาน"; today's date; 4 count tiles from `staffListPickupOrders().counts` (รอแพ็ก / พร้อมรับ / รับแล้ว / ไม่มารับ); big buttons "รายการรับสินค้าวันนี้" → `/staff/pickup`, "ใบแพ็กสินค้า" → `/staff/pack-list`, "ตรวจรับ / ตีกลับสินค้า" → `/staff/qc`. |
| `staff/pickup/index.tsx` (new) | see list below. |
| `staff/pack-list/index.tsx` (new) | `staffPackList` (date arrows); card per product: name, shop, huge `total_qty`, "{order_count} ออเดอร์"; switch "จัดกลุ่มตามร้าน"; pull-to-refresh. |
| `staff/qc/index.tsx` (new) | tabs "บันทึกใหม่" (button → `/staff/qc/new`) and "ประวัติ 7 วัน" (`staffListQcRecords`; card = product, shop, ผ่าน {a} / ตีกลับ {r}, reason label, thumbnails via `getSignedUrl` loaded on expand — staff can only sign their OWN folder, so other staff's thumbnails show placeholder; admin sees all in `admin/qc-reports`). |
| `staff/qc/new.tsx` (new) | product search box (query `v_products_with_shop`: `select id,name,shop_name,stock,image_url` where `status='อนุมัติ'` and `name ilike %q%`, limit 20); selected product header (shows current `stock`); steppers "รับผ่าน (ชิ้น)" and "ตีกลับ (ชิ้น)"; when rejected > 0: reason chips (QC_REASON_LABEL), note field, photos (camera/library, 1–5, `prepareImage('document')` then `uploadPrivateFile(uri,'qc')`); collapsible "เกณฑ์การคัดทิ้ง" from `listQcCriteria()` grouped by category with example image; submit button "บันทึกการตรวจรับ" (text becomes "บันทึกและตีกลับสินค้า" when rejected > 0) → `staffRecordQc`; result card (stock_after; yellow warning box if `warning`). Double-tap safe (disable while submitting). |
| `account/index.tsx` (edit) | for `level` staff or admin show a card "งานหน้างาน (เจ้าหน้าที่)" → `/staff` above the admin entry. (FE-4 is the only editor of this file.) |
| `account/manage-account.tsx` (edit) | `getRoleDisplay`: add a `'staff'` branch (badge "เจ้าหน้าที่", full text "เจ้าหน้าที่หน้างาน (Staff)", blue colours) so staff are not shown as "ไม่ระบุ". |
| `admin/users/index.tsx` (edit) | level picker has 3 options "ผู้ใช้ทั่วไป" / "เจ้าหน้าที่หน้างาน (staff)" / "ผู้ดูแลระบบ"; blue badge "เจ้าหน้าที่" on staff rows; filter chip "เจ้าหน้าที่"; confirm text when assigning staff "ให้สิทธิ์เจ้าหน้าที่: ตรวจรับสินค้า ส่งมอบสินค้า และดูรายการรับสินค้าเท่านั้น". Uses `admin_set_user_level`. |

`staff/pickup/index.tsx` details: header date with ◀ ▶ arrows (default today; Thai long date); status filter chips (ทั้งหมด / รอแพ็ก / พร้อมรับ / รับแล้ว / ไม่ได้มารับ) showing counts; search input placeholder "ค้นหาชื่อ / รหัส 4 หลัก / เลขออเดอร์" (debounce 300 ms → `p_search`); auto-refresh every 15 s while focused + pull-to-refresh; list card = **code** (`text-3xl font-ibm-bold`), buyer name, `order_no`, items summary ("ผักบุ้ง ×2 …"), badges: green "ถึงแล้ว" (with `arrived_at` time), amber "มารับล่าช้า" (`is_late_pickup`), grey "เลื่อนมา" (`postponed_count>0`); actions per status — `paid`/`ready_for_pickup`/`unclaimed`: **"ส่งมอบแล้ว"** → modal "กรอกรหัส 4 หลักจากผู้ปกครอง" (numeric keyboard, auto-focus, shows order summary) → "ยืนยันส่งมอบ" → `staffHandoverOrder` (`CODE_MISMATCH` ⇒ red "รหัสไม่ถูกต้อง" and clear input); `paid`: **"พร้อมรับ"**; `paid`/`ready_for_pickup`/`unclaimed`: **"เลื่อนไปรอบถัดไป"** (confirm + optional reason); `ready_for_pickup`: "ไม่ได้มารับ". Long-press enters multi-select; bottom bar "พร้อมรับ ({n})" → `staffMarkReady(ids)` (shows skipped reasons if any); top-right action "พร้อมรับทั้งหมด" selects every `paid` order of the day (confirm).

**FE-5 — Admin operations**
| file | change |
|---|---|
| `admin/index.tsx` (edit) | add menu tiles (ids 16–24): 16 "ข้อกำหนด & นโยบาย (PDPA)" `/admin/legal` (icon `file-text-o`); 17 "คำขอลบบัญชี" `/admin/deletion-requests` (`user-times`); 18 "วันหยุด / วันปิดรับสินค้า" `/admin/closed-dates` (`calendar-times-o`); 19 "เกณฑ์ตรวจรับสินค้า (QC)" `/admin/qc-criteria` (`check-square-o`); 20 "รายงานตีกลับสินค้า" `/admin/qc-reports` (`ban`); 21 "กระทบยอดรายวัน" `/admin/reconciliation` (`balance-scale`); 22 "ตัวชี้วัด KRI" `/admin/kri` (`line-chart`); 23 "คูปอง" `/admin/coupons` (`ticket`); 24 "งานหน้างาน (รับสินค้า)" `/staff` (`id-badge`). (FE-5 is the only editor; routes owned by FE-2/FE-4 exist independently.) |
| `admin/settings/index.tsx` (edit) | new sections — **การรับสินค้าที่โรงเรียน (ประตู 7)**: switches "เปิดรับสินค้าที่โรงเรียน" / "เปิดจัดส่งพัสดุ" (UI refuses to turn both off), time inputs `HH:MM` 24 h for ตัดรอบสั่งซื้อ / เริ่มรับของ / ปิดรับของ (validated, start < deadline), "แจ้งเตือนก่อนปิดรับ (นาที)", "จุดรับสินค้า" text, "จำกัดออเดอร์ต่อวัน" (empty = ไม่จำกัด), switch "ปิดรับสินค้าเสาร์-อาทิตย์", "จองล่วงหน้าได้สูงสุด (วัน)"; **ควบคุมการเปิดตัว**: switch "หยุดรับออเดอร์ใหม่ชั่วคราว" + message; **การเคลมและคูปอง**: "เวลาขอเคลมหลังรับสินค้า (ชั่วโมง)" (replaces the days input), "อายุคูปอง (วัน)". Saves with the existing direct `update system_settings`; server CHECK errors shown as Thai alert. |
| `admin/closed-dates/index.tsx` (new) | next 120 days list (weekends greyed with "ปิดทุกสัปดาห์" when `weekends_closed`), closed rows with reason + delete; form "เพิ่มวันหยุด": date `YYYY-MM-DD` text input + reason → "เพิ่มวันหยุด". |
| `admin/qc-criteria/index.tsx` (new) | list by category; edit form (category, title, description, sort, active) + image: picker → `prepareImage('product')` → `uploadPublicFile(uri,'public-media','qc-criteria')` → url; button "บันทึกเกณฑ์". |
| `admin/qc-reports/index.tsx` (new) | range chips วันนี้ / 7 วัน / 30 วัน; per-shop table (`adminQcShopStats`: rate %, rejected/accepted, top reason, sorted worst first); records list (`adminListQcRecords`, filter switch "เฉพาะที่ต้องจัดการ (ตีกลับเกินสต็อก)") with photo thumbnails via `getSignedUrl`; "ยืนยันจัดการแล้ว" ⇒ note prompt ⇒ `adminAckQcShortfall`. |
| `admin/kri/index.tsx` (new) | range chips + day/week toggle; 3 KRI cards — "เวลาส่งมอบเฉลี่ย" (mm:ss, target ≤ 02:00, n samples), "อัตราสินค้าตกค้าง" (%, target < 5 %), "อัตราตีกลับของ QC" (%, + per-shop list); green/red by `meets_target`; "—" when null; series list below. |
| `admin/reconciliation/index.tsx` (new) | date with ◀ ▶ (default today); summary card (ยอดตามระบบ ฿, จำนวนรายการ, split order/top-up, ยอดคืนเงินโอนมือ ℹ︎); input "ยอดเงินเข้าตาม Statement ธนาคาร"; live diff (green = 0, red otherwise); note; button **"บันทึกการกระทบยอด"** (`adminSaveReconciliation`); collapsible "รายการชำระเงินของวันนี้" (drill-down); history of the last 30 saved days with diff. |
| `admin/coupons/index.tsx` (new) | filter (ทั้งหมด/ใช้ได้/ใช้แล้ว/หมดอายุ/ยกเลิก) + search; list; form "ออกคูปองให้ผู้ใช้" (user search by username from `users` select, amount, note) → `adminIssueCoupon`; "ยกเลิกคูปอง" → `adminVoidCoupon`. |
| `admin/refunds/index.tsx` (edit) | method selector gains "คูปองส่วนลด" (default selection for approve, helper text: "ตามนโยบาย: ชดเชยเป็นคูปองหรือเครดิตในแอป"); result Alert shows the coupon code. |
| `admin/orders/index.tsx` (edit) | badge "รับที่โรงเรียน"/"จัดส่ง"; pickup rows show `pickup_date` + code and hide the tracking-number action; action "เปลี่ยนวันรับ" → date + reason → `adminSetPickupDate`; status labels from `labels.ts`. |

### E.5 Navigation entry points (summary)
Settings › การแจ้งเตือน → `/account/notifications`; Settings › ความเป็นส่วนตัว → `/account/privacy`; Settings › กฎข้อบังคับ / นโยบาย → `/legal/terms` / `/legal/privacy`; Account tab (staff/admin) → `/staff`; Wallet › คูปองของฉัน → `/coupons`; Cart → coupon list, pickup preview; Admin menu → tiles above; forced → `/legal/accept` via `ConsentGate`.

---

## F. Migration plan and tests

### F.1 Migration files (apply strictly in this order; all in `supabase/migrations/`)
| Mig | File | Pkg | Contents (functions listed are DEFINED here and nowhere else) |
|---|---|---|---|
| M1 | `20261013000100_staff_role_enum.sql` | BE-1 | ONLY `alter type public.user_level add value if not exists 'staff';` — no `begin/commit`, no other statement, header comment explaining why (run alone in the SQL Editor before M2–M12). |
| M2 | `20261013000200_legal_consent.sql` | BE-2 | `legal_documents` (+immutability trigger, seeds from Appendix 1), `user_consents`, helpers `app.current_legal_version / consents_ok / pending_consents`, `shops.mou_version/mou_accepted_at`, RPCs of C.1, **replaces** `get_my_profile`, `submit_shop_application`. |
| M3 | `20261013000300_account_deletion.sql` | BE-2 | `users.deleted_at`, widened `users_status_chk`, `app.users_block_deleted_change` trigger, `account_deletion_requests`, `app.anonymize_user`, RPCs of C.2. |
| M4 | `20261013000400_settings_v3.sql` | BE-1 | `system_settings` columns (B.6), `closed_dates`, `app.bkk_today / bkk_now_time / is_open_day / is_onsite_staff`, `list_closed_dates`, `admin_set_closed_date`, `admin_remove_closed_date`, **replaces** `admin_set_user_level`, `get_public_settings`. |
| M5 | `20261013000500_push_outbox.sql` | BE-10 | `push_tokens`, `notification_outbox`, `app.enqueue_notification`, `register_push_token`, `unregister_push_token`, `svc_outbox_claim/report/cleanup`, shipment trigger. |
| M6 | `20261013000600_coupons.sql` | BE-3 | `coupons`, `refund_requests` method CHECK, `app.issue_coupon`, `app.release_coupon`, RPCs of C.5, **replaces** `app.apply_refund`, `admin_decide_refund` (copy bodies from `20261010000500_orders_wallet_refunds.sql`; no later migration changes them). |
| M7 | `20261013000700_pickup_core.sql` | BE-4 | `orders` columns/constraints/indexes (B.10), `pickup_events`, **replaces** `app.orders_guard_transition`, `app.next_pickup_slot`, `app.gen_pickup_code`, `app.assign_pickup_slot`, `preview_pickup_date`, `mark_order_arrived`, `admin_set_pickup_date`, `svc_mark_order_paid`. |
| M7b | `20261013000710_checkout_v3.sql` | BE-5 | `drop function if exists public.create_order_v2(jsonb,text,text,uuid)` + new `create_order_v2` (C.6) with grants. |
| M7c | `20261013000720_sales_v3.sql` | BE-5 | **replaces** `seller_list_orders`, `seller_dashboard_counts`, `seller_sales_summary`, `admin_sales_summary` (the last three rows of C.7). |
| M8 | `20261013000800_orders_integration.sql` | BE-6 | `app.order_refund_deadline/open`, **replaces** `get_order_detail`, `request_refund`, `cancel_my_order`, `admin_cancel_order`, `svc_expire_stale_orders` (security-hardening version as base), `upsert_shipment`. |
| M9 | `20261013000900_pickup_staff_ops.sql` | BE-7 | RPCs of C.8. |
| M10 | `20261013001000_qc.sql` | BE-8 | `qc_criteria` (+seed), `qc_records`, `stock_movements.reason` CHECK widening, RPCs of C.9. |
| M11 | `20261013001100_finance_kri.sql` | BE-9 | `payment_reconciliations`, RPCs of C.10. |
| M12 | `20261013001200_cron_jobs_v3.sql` | BE-1 | D.1 jobs. |
Rules for every file: header comment (purpose, package, date, "idempotent"), `begin; … commit;` (except M1), `create or replace`, `drop policy if exists` before `create policy`, constraint changes through catalog-lookup `do $$` blocks (see V2 `orders_status_chk`), Thai `COMMENT ON`, `revoke all on function … from public, anon` + explicit grants, every definer function `set search_path = ''`. A function being replaced must be copied from its LATEST definition (security-hardening / shop-social / slip-failure files may have superseded the original — grep `supabase/migrations` for `create or replace function public.<name>` and take the last one in file order).
`supabase/tests/pglite/run.mjs` (BE-1): add the 13 files to the migration list in order, and after `smoke.sql` run every `smoke_v3_*.sql` in lexical order (each file is independent and may assume the fixtures file ran first).

### F.2 PGlite harness additions (files instead of editing `smoke.sql`, so parallel packages never conflict; logically they are additions to `smoke.sql`)
`00_supabase_stubs.sql` needs **no new stubs** (cron / net / vault / auth stubs already exist; V3 uses built-in `sha256()` not pgcrypto; `delete from auth.users` works on the stub table). If PGlite lacks `sha256(bytea)` or `percentile_cont`, report it (VERIFY) instead of working around it in production SQL.
Fixture file `smoke_v3_00_fixtures.sql` (BE-1): create user 4 `staff1` (`level='staff'`) with auth user `44444444-…`, session `aaaaaaaa-4444-…`, 2FA row (same pattern as `smoke.sql`); make users 2 and 3 accept current terms+privacy (insert `user_consents`) so old tests that call `create_order_v2` keep passing; set `pickup_enabled=true, shipping_enabled=true, weekends_closed=true, daily_order_cap=null`. NOTE the harness runs a whole file as one transaction (see the comment in `smoke.sql` TEST 12): reset `plk.stock_*` GUCs to `''`-safe values before raw inserts into `products`, and prefer explicit timestamps over `now()` for date logic.

### F.3 Required test cases (each file = one package; every case is a `do $$ … raise notice 'TESTn PASSED' … $$` block like `smoke.sql`)
Regression: **all existing `smoke.sql` tests must still pass unmodified** (old 4-arg `create_order_v2` calls must keep working through the new defaults; the buyer/seller fixtures get consents from the fixture file).

`smoke_v3_01_settings.sql` (BE-1)
1. `admin_set_user_level(4,'staff')` OK; buyer caller → `FORBIDDEN`; admin demoting self → `CANNOT_DEMOTE_SELF`; level `'x'` → `VALIDATION_ERROR`.
2. `app.is_onsite_staff()` true for staff and admin, false for buyer and for a session without a 2FA row.
3. `get_public_settings()` as anon: contains `fulfillment`, `legal`, `orders_paused`, `refund_window_hours`; `refund_window_days = ceil(hours/24)`; contains no key named like secret/key.
4. closed dates: admin set/remove OK, buyer `FORBIDDEN`, past date `DATE_INVALID`, anon `list_closed_dates` OK; `app.is_open_day`: Saturday false with `weekends_closed`, true after switching it off; a closed date is false.
5. CHECKs: both fulfilment flags false rejected; `pickup_deadline_time <= pickup_start_time` rejected; `daily_order_cap = 0` rejected; `refund_window_hours = 0` rejected.
6. `cron.job` contains `plk_close_pickup_day`, `plk_pickup_reminders`, `plk_push_dispatch`, `plk_cleanup_v3`.

`smoke_v3_02_legal.sql`, `smoke_v3_03_deletion.sql` (BE-2)
7. Seeds: one row per doc_type at version 1; terms/privacy titles start with "ฉบับร่าง"; MOU content contains "ค่าทดสอบ"; re-running M2 does not duplicate seeds.
8. `admin_publish_legal_document`: creates v2; content of 204 801 bytes → `CONTENT_TOO_LARGE`; 204 800 bytes OK; buyer → `FORBIDDEN`; CRLF/BOM normalised (hash equals hash of the normalised text); direct `update`/`delete` on `legal_documents` as table owner → `FORBIDDEN`.
9. Consent flow: a fresh user has `get_my_profile().needs_consent = true` with `pending_consents` listing terms+privacy; `accept_legal_documents` with an old version → `CONSENT_OUTDATED`; with current versions → `needs_consent=false`; publishing terms v3 → `needs_consent=true` and `pending_consents` lists only terms.
10. `svc_record_consents`: source `signup` with only terms → `CONSENT_REQUIRED`; stale version → `CONSENT_OUTDATED`; ip/user_agent stored; `authenticated` role cannot execute it (permission denied).
11. `submit_shop_application`: no MOU consent → `CONSENT_REQUIRED`; after `accept_legal_documents([{seller_mou,v}],'shop_apply')` OK and `shops.mou_version = v`; a later MOU v2 does not change existing shops.
12. anon: `get_current_legal_documents()` returns 3 rows; `select * from legal_documents` → permission denied.
13. Deletion: user with an active order → `DELETION_BLOCKED`; clean user → pending; second call → `DELETION_PENDING`; cancel → cancelled; admin approve with wallet > 0 → `WALLET_NOT_EMPTY`; after a debit via `admin_adjust_wallet` → approved: `users` row has `username = 'deleted-<id>'`, `email/phone/first_name/address columns` NULL, `status='deleted'`, `auth_user_id` NULL, `orders.shipping_address` redacted, orders/payments/wallet_transactions/user_consents rows still present; `app.current_user_id()` for that session is NULL; changing status of a deleted user → `INVALID_STATE`; `svc_mark_deletion_cleanup_done` sets the timestamp (service role only).

`smoke_v3_04_push.sql` (BE-10)
14. `register_push_token`: short token → `TOKEN_INVALID`; same token registered by another user moves to that user; 11th token deletes the oldest; `unregister_push_token` only removes own rows.
15. `app.enqueue_notification` twice with the same `dedupe_key` → one row; a buyer can `select` only own outbox rows; `svc_outbox_claim` returns tokens and marks `sending`; users without tokens → `skipped` (`NO_TOKEN`); `svc_outbox_report` retry sets `next_attempt_at` in the future, 5th attempt → `failed`; `invalid_token_ids` removed.
16. Shipment trigger: inserting a `shipments` row enqueues 1 row for the order owner; update to `in_transit` enqueues another; update to `pending`/`unknown`/`info_received` enqueues none.

`smoke_v3_05_coupons.sql` (BE-3)
17. `admin_issue_coupon` → code matches `^CP-[A-HJ-NP-Z2-9]{8}$`; `list_my_coupons` returns only own; `admin_void_coupon` on a used coupon → `INVALID_STATE`.
18. `admin_decide_refund(method => 'coupon')`: coupon created with `refund_request_id`, buyer wallet unchanged, `orders.refunded_amount` updated, restock ledger rows correct, outbox has `refund_decided` and `coupon_issued`; method `wallet` still credits the wallet exactly as before (re-run old TEST 8 assertions).

`smoke_v3_06_pickup_core.sql` (BE-4), `smoke_v3_07_checkout.sql` (BE-5)
19. `app.next_pickup_slot(p_at)` table-driven with explicit Bangkok timestamps (weekends closed, one seeded holiday): Fri 19:00 → Mon; Fri 21:00 → Tue; Sat 10:00 → Mon; Sat 21:00 → Mon; Mon 10:00 → Tue; Mon 20:00 sharp → Wed; Thu 19:00 with Fri a holiday → Mon; with `daily_order_cap=1` and one order already on Mon, Fri 19:00 → Tue.
20. `orders_guard_transition`: `ready_for_pickup` on a shipping order → `INVALID_STATE`; `shipped` on a pickup order → `INVALID_STATE`; all rows of the B.10 table succeed for pickup orders; `awaiting_payment → picked_up` rejected.
21. `assign_pickup_slot`: code is 4 digits; 40 orders forced onto the same date all have distinct codes; `pickup_events('assigned')` written; no free slot (all days closed) → returns NULL and writes audit `pickup.slot_failed`; `admin_set_pickup_date` on a closed day → `DATE_INVALID`, valid day → status `paid`, new code, event `admin_set`.
22. `preview_pickup_date()` shape and `enabled=false` when pickup is off; `mark_order_arrived`: other user's order → `NOT_FOUND`, future date → `NOT_PICKUP_DAY`, second call keeps the first `arrived_at`, shipping order → `WRONG_FULFILLMENT`.
23. `create_order_v2` pickup + wallet: status `paid`, `pickup_date`/`pickup_code` set, `shipping_address` = location text, works for a user WITHOUT address; shipping without address still `ADDRESS_REQUIRED`; `FULFILLMENT_DISABLED`; `ORDERS_PAUSED` for buyer but admin passes; user with pending consent → `CONSENT_REQUIRED`; no slot within horizon → `PICKUP_FULL`.
24. PromptPay pickup order: before payment `pickup_date` NULL; after `svc_confirm_payment` the date/code are set, outbox has `payment_confirmed`; a second `svc_confirm_payment` keeps date/code and adds no second notification.
25. Coupon at checkout: valid coupon lowers total and sets `used_order_id`; reuse → `COUPON_USED`; another user's coupon → `COUPON_INVALID`; expired → `COUPON_EXPIRED`; coupon ≥ payable → total 0, `payment_method='free'`, status `paid`, wallet unchanged; stock ledger invariant `sum(change_qty)=stock` still holds.
26. `seller_list_orders` shows `fulfillment_method`/`pickup_date`; `seller_dashboard_counts.to_ship` excludes pickup orders and `pickup_pending` counts them; sales summaries include `picked_up` orders.

`smoke_v3_08_orders_integration.sql` (BE-6)
27. `get_order_detail`: new keys present; `pickup_code` visible to buyer/admin, `null` for the seller; `can_request_refund` true for a `ready_for_pickup` order; true for `picked_up` within the window; set `picked_up_at = now() - interval '25 hours'` → false and `request_refund` → `INVALID_STATE`; set `refund_window_hours = 48` → true again; shipping `completed` with `completed_at` 25 h ago → false.
28. `cancel_my_order` / `svc_expire_stale_orders` on awaiting_payment orders release the coupon (`used_order_id` NULL again) and the `verifying`-reset behaviour from the hardening migration still works; `admin_cancel_order` on `ready_for_pickup` → `refunded` + restock; on `picked_up` → `INVALID_STATE`.
29. `upsert_shipment` on a pickup order → `WRONG_FULFILLMENT`; on a shipping order unchanged (re-run old TEST 10).

`smoke_v3_09_staff_ops.sql` (BE-7)
30. Gating: buyer and seller get `FORBIDDEN` from every `staff_*`; staff OK; staff `select count(*) from public.orders` is permission denied or 0 rows; staff cannot call `admin_*`.
31. `staff_list_pickup_orders`: counts correct, search by exact code / name fragment / order_no, yesterday's `unclaimed` appears when `p_date` = today, JSON has no phone/address keys.
32. `staff_mark_ready`: today's paid pickup order → ready (+`order_ready` outbox); future-dated → skipped `NOT_TODAY`; shipping order → `WRONG_FULFILLMENT`; repeat → `NOT_PAID`.
33. `staff_handover_order`: wrong code → `CODE_MISMATCH` and status unchanged; correct → `picked_up`, `handed_over_by`, `handover_seconds` set when `arrived_at` was set; from `paid` with today's date OK, with a future date `INVALID_STATE`; second call `INVALID_STATE`; from `unclaimed` → `was_unclaimed=true`.
34. `svc_close_pickup_day` after moving `pickup_date` to yesterday: ready → `unclaimed` (+event), paid → auto-postponed with a new open date and event `auto_postponed` (+`pickup_postponed` outbox); second run returns zeros; `staff_mark_unclaimed` respects the deadline rule.
35. `staff_postpone_order`: new date is an open day after today, code regenerated and unique, `postponed_count = 1`, event has `from_date/to_date`; a full day (cap=1) is skipped.
36. `svc_enqueue_pickup_reminders`: set `pickup_start_time/deadline_time` around the current Bangkok time so the window is open → 1 outbox row; repeat run → still 1.
37. `staff_pack_list` totals per product match the sum of ordered quantities.

`smoke_v3_10_qc.sql` (BE-8)
38. `staff_record_qc` accepted-only: no stock change, no ledger row; reject with enough stock: stock decreases, ledger row `reason='qc_reject'` and note `QC #<id>`, `sum(change_qty)=stock` for all products still holds (reuse TEST 6 query).
39. Reject > stock: stock becomes 0, `shortfall_qty` correct, `warning` not null; stock already 0: no ledger row, `shortfall_qty = rejected`.
40. Validation: no photo → `QC_PHOTO_REQUIRED`; 6 photos → `QC_PHOTO_REQUIRED`; path outside own `qc/` folder → `INVALID_PATH`; reject without reason → `QC_REASON_REQUIRED`; 0/0 → `QC_QTY_INVALID`; buyer → `FORBIDDEN`.
41. Trigger rules: a seller still cannot update `stock` directly; the QC deduction leaves `sold`, `status`, `price` untouched.
42. Criteria: admin upsert OK; staff upsert → `FORBIDDEN`; buyer `list_qc_criteria()` sees only active rows; image URL outside `public-media` → `VALIDATION_ERROR`.
43. `admin_qc_shop_stats` rates correct (e.g. 5 rejected of 100 → 0.0476); `admin_ack_qc_shortfall`; a seller can `select` own-shop `qc_records` but not another shop's.

`smoke_v3_11_finance.sql` (BE-9)
44. `admin_get_daily_payments`: payment with `paid_at` 23:30 Bangkok (set explicit UTC timestamps) lands on the right Bangkok day; wallet-paid orders excluded; `admin_save_reconciliation` computes `diff`, second save for the same date updates the same row (unique), audit rows exist; non-admin → `FORBIDDEN`; future date → `DATE_INVALID`.
45. `admin_kri_dashboard`: with seeded orders (`arrived_at`/`picked_up_at` 60 s and 180 s apart) avg = 120, median = 120, `meets_target` true (≤ 120); `pickup_events` unclaimed 1 of 20 handled → rate 0.05, `meets_target` false (must be < 5 %); QC rates match `qc_records`; `week` grouping returns Monday dates; empty range → nulls, no division error; range > 366 d → `DATE_INVALID`.

Cross-cutting (put in `smoke_v3_12_security.sql`, BE-1)
46. For every function created by V3 (list from `pg_proc` joined to a hard-coded name list): `has_function_privilege('anon', …)` is false except `get_current_legal_documents`, `get_legal_document`, `list_closed_dates`, `get_public_settings` (and the `app.*` helpers); `authenticated` cannot execute any `svc_*` or `app.assign_pickup_slot / next_pickup_slot / enqueue_notification / issue_coupon / release_coupon / anonymize_user / apply_refund`.
47. Every new table has `relrowsecurity = true` (query `pg_class`); `anon` has no privilege on any new table except `closed_dates`.
48. Second pass: `node run.mjs --second-pass --smoke` passes (all V3 migrations idempotent, M1 included).

---

## G. Work packages

Rules: a package may READ anything; it may only create/modify the files it lists (disjoint ownership, verified by the reviewer with `git diff --stat`). Contracts = §B/§C/§E of this document; if a package finds a contract gap it reports it instead of editing another package's file. Each package: implementer (`backend-dev` / `frontend-dev`; `-eco` variants allowed for BE-1, BE-3, BE-9, FE-1A) → `code-reviewer` with this document + the package list.

### G.1 Dependency waves
- **Wave 1 (parallel)**: BE-1, BE-2, BE-10, FE-1A, FE-1B.
- **Wave 2 (parallel, after wave 1 files exist so the harness can run)**: BE-3, BE-4.
- **Wave 3 (parallel)**: BE-5, BE-6, BE-7, BE-8, BE-9.
- **Frontend wave 2 (parallel, after FE-1A + FE-1B)**: FE-2, FE-3, FE-4, FE-5.
- **Integration**: run the full harness (`node run.mjs --second-pass --smoke`), `npx tsc --noEmit`, code review of each package, then DOC-1.
(Backend packages are written purely from this document, so Waves 2–3 may also start earlier; they just cannot be *verified* in the harness until the earlier migration files exist.)

### G.2 Backend packages (each ≲ 800 output lines)
| Pkg | Owns (create/modify) | Depends on | Acceptance |
|---|---|---|---|
| **BE-1** Foundation V3 | M1, M4, M12; `supabase/functions/_shared/auth.ts`; `supabase/config.toml`; `supabase/tests/pglite/run.mjs`; `smoke_v3_00_fixtures.sql`, `smoke_v3_01_settings.sql`, `smoke_v3_12_security.sql` | – | M1 contains only the ALTER TYPE; M4 replaces `admin_set_user_level` & `get_public_settings` exactly per C.3 (all V2 keys kept); helpers granted as specified; settings CHECKs from B.6; cron jobs idempotent and skip gracefully without Vault; `requireStaff` exported; run.mjs lists all 13 files and loads `smoke_v3_*.sql`; tests 1–6, 46–48 pass. |
| **BE-2** Legal, consent, deletion | M2, M3; `functions/auth-flow/index.ts` (register / signup_complete parts only); `functions/admin-account-cleanup/index.ts`; `smoke_v3_02_legal.sql`, `smoke_v3_03_deletion.sql` | BE-1 (M4 is applied after M2, no code dependency) | Seeds exactly as Appendix 1; append-only trigger; `needs_consent` derived; auth-flow rejects register/signup_complete without current versions and writes consents via `svc_record_consents` only; anonymization list from B.5 complete and guarded by `to_regclass`; `admin-account-cleanup` idempotent; tests 7–13 pass; `deno check` on touched functions (or state "not run"). |
| **BE-10** Push outbox + dispatcher | M5; `functions/push-dispatch/index.ts`; `functions/_shared/fcm.ts`; `smoke_v3_04_push.sql` | – | `enqueue_notification` never raises; claim/report semantics per C.4; function no-ops when `FCM_SERVICE_ACCOUNT` is missing (no rows claimed); no secret/token logged; shipment trigger guarded; tests 14–16 pass. |
| **BE-3** Coupons & refund methods | M6; `smoke_v3_05_coupons.sql` | M5 (`enqueue_notification` name) | Bodies of `apply_refund`/`admin_decide_refund` copied from V2 and changed only per C.5; wallet path behaviour unchanged; coupon codes unique with retry; tests 17–18 pass. |
| **BE-4** Pickup core | M7; `smoke_v3_06_pickup_core.sql` | M4 helpers, M5, M6 names | All B.10 DDL idempotent; guard table exactly as B.10; slot algorithm per A8/A9 (table-driven test 19 passes); advisory lock used in `assign_pickup_slot`/postpone path; `svc_mark_order_paid` idempotent; tests 19–22, 24(part) pass. |
| **BE-5** Checkout & seller views | M7b, M7c; `smoke_v3_07_checkout.sql` | M2, M4, M6, M7 | Old call shape still works; every step (1)–(11) of C.6 present in that order; coupon consumption atomic; `drop function` of the old signature present; V2 smoke tests 5/7/8 unchanged; tests 23–26 pass. |
| **BE-6** Orders integration | M8; `smoke_v3_08_orders_integration.sql` | M6, M7 | Each replaced function copied from its latest definition and changed only per C.7; `refund_window_days` no longer used in logic; tests 27–29 pass. |
| **BE-7** Staff ops | M9; `smoke_v3_09_staff_ops.sql` | M4, M5, M7 | No buyer phone/address in any staff output; bulk functions never abort on a single bad id; cron functions idempotent; tests 30–37 pass. |
| **BE-8** QC | M10; `smoke_v3_10_qc.sql` | M4 | Stock changes ONLY through the ledger path (GUC `plk.stock_reason='qc_reject'`); constraints from B.11; tests 38–43 pass. |
| **BE-9** Finance & KRI | M11; `smoke_v3_11_finance.sql` | M7, M10 tables | Bangkok-day arithmetic correct (tests with 23:30/00:30 boundaries); KRI JSON keys exactly as C.10; no division by zero; tests 44–45 pass. |

### G.3 Frontend packages
| Pkg | Owns (create/modify) | Depends on | Acceptance |
|---|---|---|---|
| **FE-1A** Types, errors, API, labels | `src/types/api.ts`, `src/lib/errors.ts`, `src/lib/labels.ts`, `src/lib/api/{legal,pickup,staff,qc,coupons,push,finance,orders}.ts` | – | Every §C function has a typed wrapper (names in E.2) with input keys = SQL param names; all C.0 codes in `ERROR_MESSAGES_TH` with the Thai text given; type edits listed in E.2. `npx tsc --noEmit` reports no errors in FE-1A/FE-1B files. Widening `OrderStatus`/`StockReason`/`Profile.level` will break exhaustive `Record<…>` maps in screens owned by other packages — FE-1A does NOT touch them; it lists them in its report (known: `history/index.tsx`, `order/track/[id].tsx`, `account/open-shop/orders.tsx`, `product-stock/[id].tsx` → FE-3; `admin/orders/index.tsx` → FE-5; `account/manage-account.tsx`, `admin/users/index.tsx` → FE-4) and each owner fixes its own file. Final whole-app `tsc` is an integration gate. |
| **FE-1B** Infra & shared UI | `package.json`, lockfile, `app.json`, `src/components/{MarkdownView,ConsentGate,PushRegistrar}.tsx`, `src/lib/{markdown,push}.ts`, `src/lib/supabase.ts`, `src/context/AuthContext.tsx`, `src/app/(tabs)/_layout.tsx` | FE-1A types (import only) | `parseMarkdown` handles the sample set below; `MarkdownView` uses only RN core; deps installed via `npx expo install`; ConsentGate redirect rules exact; push helpers per E.3 with try/catch everywhere (never crash on missing native module — `require` guarded so Expo Go/web do not crash); no `@react-navigation/*` imports. |
| **FE-2** Legal, privacy, notifications settings | `register/index.tsx`, `login/verify-otp.tsx`, `src/lib/api/auth.ts`, `legal/[docType].tsx`, `legal/accept.tsx`, `account/privacy.tsx`, `account/notifications.tsx`, `account/settings.tsx`, `account/open-shop/apply.tsx`, `admin/legal/index.tsx`, `admin/approve-shops/index.tsx`, `admin/deletion-requests/index.tsx` | FE-1A, FE-1B | Signup impossible without ticking consent; upload flow = pick → validate → preview (rendered) → confirm → publish; history viewable; privacy screen shows accepted versions and the deletion request lifecycle; MOU checkbox gates apply; Thai labels as in E.4. |
| **FE-3** Buyer pickup, coupons, seller order views | `cart/index.tsx`, `order/track/[id].tsx`, `history/index.tsx`, `coupons/index.tsx`, `wallet/index.tsx`, `manage-shop/product.tsx`, `account/open-shop/orders.tsx`, `product-stock/[id].tsx`, `order-count/index.tsx` | FE-1A, FE-1B | Cart shows fulfilment choice, preview text, coupon selection; checkout blocked per rules; order screen shows date, large code, "ถึงแล้ว", status; history tabs/labels; `refund_window_days` no longer referenced anywhere in `src/` (grep). |
| **FE-4** Staff area & roles | `staff/_layout.tsx`, `staff/index.tsx`, `staff/pickup/index.tsx`, `staff/pack-list/index.tsx`, `staff/qc/index.tsx`, `staff/qc/new.tsx`, `account/index.tsx`, `account/manage-account.tsx`, `admin/users/index.tsx` | FE-1A, FE-1B | Guard allows only staff/admin; handover requires 4-digit code and surfaces `CODE_MISMATCH`; bulk "พร้อมรับ"; 15 s auto-refresh with cleanup of the timer; QC photos uploaded to `private-docs/<uid>/qc/`; admin can assign/remove staff. |
| **FE-5** Admin operations | `admin/index.tsx`, `admin/settings/index.tsx`, `admin/closed-dates/index.tsx`, `admin/qc-criteria/index.tsx`, `admin/qc-reports/index.tsx`, `admin/kri/index.tsx`, `admin/reconciliation/index.tsx`, `admin/coupons/index.tsx`, `admin/refunds/index.tsx`, `admin/orders/index.tsx` | FE-1A, FE-1B | All settings of B.6 editable with validation; reconciliation shows live diff and saves; KRI cards with targets; refund approval can pick coupon; signed URLs for QC photos; menu tiles per E.4. |
| **DOC-1** Docs | `SETUP-BACKEND.md`, `README.md`, `RELEASE-ANDROID.md`, `supabase/tests/README.md` | all | Section H complete. |

MarkdownView sample set (FE-1B must verify by rendering them in a throwaway screen or script, then delete it): `# หัวข้อ` → h1; `## a` / `### b`; `**ตัวหนา** และ *เอียง*` → bold + italic spans; `- a\n- b` → ul(2); `1. a\n2. b` → ol(start 1); `> อ้างอิง` → quote; `---` → hr; `[ลิงก์](https://x.y)` → plain text `ลิงก์`; `\*not italic\*` → literal asterisks; CRLF input and a leading BOM render identically to LF input.

---

## H. Documentation to update (DOC-1, after all code packages pass review)

**`SETUP-BACKEND.md`** (Thai, same style as existing sections):
1. New step "ขั้น 2.6 — Migration V3" after step 2: list the 13 files in order; **M1 (`…000100_staff_role_enum.sql`) must be run ALONE and committed before the others** (SQL Editor: paste → Run → then continue); verify query `select enum_range(null::public.user_level);` shows `staff`; expected NOTICE/WARNING lines; how to run the PGlite harness (`node run.mjs --second-pass --smoke`).
2. Step 3 additions: deploy `push-dispatch`, `admin-account-cleanup`, redeploy `auth-flow` (`supabase functions deploy <name>`; `push-dispatch` with `--no-verify-jwt` if config.toml is not used); new Edge secret `FCM_SERVICE_ACCOUNT` (command in D.2; paste the whole JSON, never commit it); note that without it the dispatcher is a harmless no-op.
3. New "3.10 ตั้งค่าครั้งแรกของ V3 (แอดมิน)" checklist, in this order: (a) อัปโหลดเอกสาร: `ข้อกำหนดการใช้งาน` และ `นโยบายความเป็นส่วนตัว` ฉบับจริง (แทนฉบับร่างเวอร์ชัน 1) และ **MOU ผู้ขาย ฉบับจริง** (เวอร์ชัน 1 เป็นค่าทดสอบ — ห้ามเปิดรับสมัครร้านก่อนอัปโหลด) ผ่านแอป › แอดมิน › ข้อกำหนด & นโยบาย; (b) ตั้งค่าการรับสินค้า: เวลาตัดรอบ 20:00 / เริ่มรับของ 15:30 / ปิดรับของ 17:30 / จุดรับ / จำกัดออเดอร์ต่อวัน (ช่วง soft launch แนะนำ 30) / ปิดเสาร์-อาทิตย์; (c) เพิ่มวันหยุดโรงเรียน (วันปิดรับสินค้า) ล่วงหน้าทั้งภาคเรียน; (d) มอบสิทธิ์เจ้าหน้าที่ (นักเรียน/ฝ่ายโภชนาการ) ที่หน้า จัดการรายชื่อผู้ใช้งาน — ทุกคนต้องมีบัญชีและอีเมลของตัวเอง ห้ามใช้บัญชีร่วม; (e) กรอกเกณฑ์ตรวจรับสินค้า (QC) พร้อมรูปตัวอย่าง; (f) ตั้ง `เวลาขอเคลมหลังรับสินค้า` (ค่าเริ่มต้น 24 ชม.) และ `อายุคูปอง`; (g) ตั้งค่าแจ้งเตือน: สร้างโปรเจกต์ Firebase → แอป Android `com.peak.plookpinto` → ดาวน์โหลด `google-services.json` ไปวางที่ `plookpinto-frontend/` และเพิ่ม `android.googleServicesFile` ใน `app.json` → สร้างบริการบัญชี (service account) แล้วตั้ง secret `FCM_SERVICE_ACCOUNT` → build แอปใหม่ (Expo Go รับ push ไม่ได้); (h) ทดสอบ Soft Launch ตามรายการ I.
4. §4 "การดูแลประจำวัน": add daily routine — กระทบยอด (หน้า กระทบยอดรายวัน), ดู KRI, ตรวจรายงานตีกลับสินค้าที่ "ต้องจัดการ", จัดการคำขอลบบัญชี (ภายในกรอบเวลาที่ผู้บริหารกำหนด — VERIFY), ปรับจำนวนออเดอร์ต่อวัน / ปุ่มหยุดรับออเดอร์ชั่วคราว.
5. §5 cron table: add the 4 jobs of D.1 (name, schedule UTC, what it does, how to check `cron.job_run_details`).
6. §11 data dictionary: add 11.10–11.14 (legal & consent, account deletion, pickup & slots, QC, push, coupons, reconciliation) with the tables/functions of §B/§C; §12 RLS summary: add the B.13 table; §9 secret rotation: add `FCM_SERVICE_ACCOUNT` (create a new key in Google Cloud → `supabase secrets set` → test → delete the old key); §13 VERIFY: add section I of this document.
**`README.md`**: add a link to `supabase/DESIGN-V3.md` in the documents table; add a short "ฟีเจอร์ปฏิบัติการโรงเรียน (V3)" paragraph (staff role, pickup at ประตู 7, legal/PDPA, QC, coupons, push, reconciliation/KRI) and the new run requirements (`npx expo run:android` rebuild because of `expo-notifications`, `expo-document-picker`).
**`RELEASE-ANDROID.md`**: add `google-services.json` + `versionCode` bump note + "ตรวจว่า POST_NOTIFICATIONS permission ถูกใส่ใน manifest หลัง build".
**`supabase/tests/README.md`**: list the new `smoke_v3_*.sql` files and how `run.mjs` loads them.

---

## I. VERIFY list (cannot be tested locally — each is coded behind one adapter/constant or documented)

1. **`ALTER TYPE … ADD VALUE`** must be committed before any statement uses `'staff'`; M1 runs alone. Confirm the Supabase SQL Editor commits it (run `select enum_range(null::public.user_level)` afterwards). PGlite second-pass behaviour of `add value if not exists`.
2. **Legal substance** (owner / school counsel, not engineering): wording of the Appendix 1 drafts; retention periods for orders, payments, slips, audit and consent logs vs the PDPA deletion right; whether storing IP / user-agent in `user_consents` is acceptable; liability if a customer becomes ill after eating purchased food (open question in the source plan — placeholder in the terms draft); parental consent for student staff; real **MOU** text (placeholder only). Google Play also requires a way to request deletion *outside* the app (a web page or contact address declared in the Play Console Data Safety form) — in-app flow alone may not satisfy it.
3. **Account deletion** SQL touches legacy tables whose exact columns differ from the repo dump (`conversations`, `messages`, `tickets`, `shop_followers`, `ai_chat_sessions`, `payment_slips`) — every statement is guarded; check on staging. Deleting `auth.users` is done by the Edge function (`auth.admin.deleteUser`), not SQL, to avoid permission issues.
4. **Push**: FCM HTTP v1 endpoint / OAuth JWT flow (D.2) and error codes; Android needs `google-services.json` + a native rebuild (`expo prebuild` vs committed `android/` — see E.1); Android 13+ runtime permission `POST_NOTIFICATIONS`; `getDevicePushTokenAsync()` returns an FCM token on Android only (iOS/APNs unsupported in this design); Expo Go and web cannot receive remote push; `Constants.appOwnership` detection; SDK 56 `NotificationBehavior` field names (`shouldShowBanner`, `shouldShowList`).
5. **pg_cron** runs in UTC and `* * * * *` every minute is allowed on the project plan; `pg_net` call from cron to `push-dispatch` uses the existing Vault entries `plk.project_url` / `plk.cron.secret`.
6. **expo-document-picker on Android**: `.md` files often arrive with MIME `application/octet-stream` (hence `type: '*/*'` + extension check); `copyToCacheDirectory:true` URI readable by `expo-file-system/legacy` `readAsStringAsync`; whether the config plugin is required in SDK 56; UTF-8 BOM handling. `MarkdownView` performance with a 200 KB document on low-end Android.
7. **Cut-off semantics**: uses payment *confirmation* time; slips awaiting manual review across 20:00 roll to the next day (A8) — confirm this is acceptable to the school or switch to slip transfer time (`payment_slips.trans_at`) in `svc_mark_order_paid`. Daily cap counts orders, not items. Rolling a full day forward is silent (buyer sees the final date after payment) — confirm UX with the school.
8. **Stock semantics for QC**: `stock` is "available to sell" (already net of reservations); rejections beyond it create a shortfall for admin follow-up. Confirm that sellers do not expect receipt quantities to increase stock automatically.
9. **Staff privacy**: student staff can see buyer first/last names and ordered items of every pickup order; confirm with the school and PDPA notice (Appendix 1 privacy draft §4/§9). Staff cannot see phone numbers or addresses.
10. **Coupon forfeiture** (value above payable is lost) and `refund_method='coupon'` accounting treatment (coupon liability is not in `payments`/wallet reports); reconciliation compares only bank inflow vs `payments`.
11. **Soft launch checklist** (Peak4567 on staging then production): daily cap 30; pay before and after 20:00 and on a Friday → expected dates; staff mark ready → push arrives on a real Android device; parent taps "ถึงแล้ว" → staff list shows badge → handover with code → KRI shows a handover time; leave an order → after 17:30 becomes `unclaimed`; reject goods with photos → stock drops and admin report shows photos; refund with coupon → coupon usable once at checkout; reconciliation for the day saved; request account deletion → approve → login impossible.
12. Existing V2 VERIFY items remain open (GoTrue details, slip providers, Thailand Post).

---

## Appendix 1 — Seed documents (M2 inserts these verbatim; Thai text, UTF-8; use `$md$ … $md$` dollar quoting)

**terms v1** — title `ฉบับร่าง – ข้อกำหนดการใช้งาน PlookPinto`
```markdown
# ข้อกำหนดการใช้งาน PlookPinto (ฉบับร่าง – รอผู้ดูแลตรวจ)

> เอกสารนี้เป็นฉบับร่างที่จัดทำจากแผนโครงการ ผู้ดูแลระบบต้องให้ผู้บริหารโครงการหรือที่ปรึกษากฎหมายตรวจสอบ แล้วอัปโหลดฉบับจริงก่อนเปิดใช้งานจริง

## 1. ผู้ให้บริการ
PlookPinto ("ปลูกปิ่นโต") เป็นโครงการวิสาหกิจจำลองเพื่อการศึกษาของนักเรียน โรงเรียนชลประทานวิทยา ("โครงการ") ทำหน้าที่เป็นตัวกลางให้ผู้ปกครองสั่งจองสินค้าเกษตรสดจากเกษตรกรและร้านค้าในเครือข่ายท้องถิ่น

## 2. การสั่งซื้อและรอบตัดรับ
- ผู้ซื้อสั่งจองล่วงหน้า (Pre-order) และชำระเงินผ่านแอป
- ชำระเงินสำเร็จก่อนเวลาตัดรอบ (ค่าเริ่มต้น 20:00 น.) จะได้รับสินค้าในวันทำการถัดไป หากชำระหลังเวลาตัดรอบจะได้รับในวันทำการถัดจากนั้น
- วันเสาร์ อาทิตย์ และวันหยุดของโรงเรียนไม่มีรอบรับสินค้า
- โครงการอาจจำกัดจำนวนออเดอร์ต่อวัน หากเต็มระบบจะเลื่อนไปวันทำการถัดไป วันรับสินค้าที่แน่นอนจะแจ้งหลังชำระเงิน

## 3. การรับสินค้าที่ประตู 7
- รับสินค้าที่ประตู 7 ภายในเวลาที่แอปแจ้ง (ค่าเริ่มต้นไม่เกิน 17:30 น.) โดยแสดงรหัส 4 หลักในแอปให้เจ้าหน้าที่
- สินค้าที่ไม่ได้รับภายในเวลาที่กำหนดจะเก็บไว้ในตู้เย็นของฝ่ายโภชนาการ โครงการไม่รับประกันความสดใหม่ในวันถัดไป และไม่คืนเงินอัตโนมัติ
- มีบริการจัดส่งพัสดุเป็นทางเลือกเมื่อโครงการเปิดให้บริการ

## 4. การเคลมและการชดเชย
- แจ้งเคลมพร้อมภาพถ่ายภายใน 24 ชั่วโมงหลังรับสินค้า
- การชดเชยทำเป็นคูปองส่วนลดหรือเครดิตในแอปสำหรับการซื้อครั้งต่อไปเป็นหลัก การคืนเงินโดยการโอนเป็นดุลพินิจของผู้ดูแลระบบ
- คูปองใช้ได้ 1 ใบต่อ 1 ออเดอร์ มีวันหมดอายุตามที่แจ้ง และไม่มีการทอนเงินส่วนที่เหลือ

## 5. การชำระเงิน
ชำระด้วยพร้อมเพย์โดยแนบสลิป หรือด้วยเครดิตในกระเป๋าเงินของแอป ระบบตรวจสลิปอัตโนมัติและอาจให้ผู้ดูแลตรวจซ้ำก่อนยืนยันการชำระเงิน

## 6. ความรับผิดชอบ
- [รอผู้บริหารโครงการและที่ปรึกษากฎหมายกำหนด: ความรับผิดกรณีผู้บริโภคเจ็บป่วยหลังบริโภคสินค้า]
- ผู้ซื้อต้องให้ข้อมูลที่ถูกต้องและรักษาบัญชีของตนเอง

## 7. การระงับบัญชี
โครงการอาจระงับบัญชีที่ใช้งานผิดวัตถุประสงค์หรือมีพฤติกรรมทุจริต

## 8. การติดต่อ
ติดต่อโครงการผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป

## 9. การแก้ไขข้อกำหนด
เมื่อมีการแก้ไข โครงการจะแจ้งในแอปและให้ผู้ใช้กดยอมรับเวอร์ชันใหม่ก่อนใช้งานต่อ
```

**privacy v1** — title `ฉบับร่าง – นโยบายความเป็นส่วนตัว PlookPinto`
```markdown
# นโยบายความเป็นส่วนตัว PlookPinto (ฉบับร่าง – รอผู้ดูแลตรวจ)

> เอกสารนี้เป็นฉบับร่างตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 ต้องให้ผู้บริหารโครงการหรือที่ปรึกษากฎหมายตรวจสอบก่อนใช้งานจริง

## 1. ผู้ควบคุมข้อมูลส่วนบุคคล
โครงการ PlookPinto โรงเรียนชลประทานวิทยา ติดต่อผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป

## 2. ข้อมูลที่เก็บ
- ข้อมูลบัญชี: ชื่อผู้ใช้ ชื่อ-นามสกุล อีเมล เบอร์โทรศัพท์
- ที่อยู่ (เก็บและใช้เฉพาะเมื่อเลือกจัดส่งพัสดุ)
- ประวัติคำสั่งซื้อ การชำระเงิน สลิปโอนเงิน รูปหลักฐานการเคลม
- โทเคนสำหรับการแจ้งเตือนบนอุปกรณ์ (เมื่อผู้ใช้เปิดการแจ้งเตือน)
- บันทึกการยอมรับเอกสาร (เวอร์ชัน เวลา และที่อยู่ไอพีขณะสมัคร)
- ผู้ขาย: เอกสารยืนยันตัวตนร้านค้า

## 3. วัตถุประสงค์
ให้บริการสั่งซื้อและรับสินค้า ตรวจสอบการชำระเงิน ป้องกันการทุจริต แจ้งสถานะคำสั่งซื้อ ดูแลหลังการขาย และปฏิบัติตามกฎหมายที่เกี่ยวข้อง

## 4. การเปิดเผยข้อมูล
- ร้านค้าที่ถูกสั่งซื้อ: ชื่อผู้ซื้อและรายการสินค้า (ที่อยู่เฉพาะกรณีจัดส่ง)
- เจ้าหน้าที่หน้างานของโครงการ (นักเรียนและฝ่ายโภชนาการ): ชื่อ-นามสกุลและรายการสินค้าเพื่อส่งมอบ ไม่เห็นเบอร์โทรและที่อยู่
- ผู้ให้บริการระบบ: ฐานข้อมูลและพื้นที่จัดเก็บไฟล์ บริการตรวจสลิป ขนส่ง และบริการแจ้งเตือน
- หน่วยงานรัฐเมื่อกฎหมายกำหนด

## 5. ระยะเวลาเก็บรักษา
[รอผู้บริหารโครงการและที่ปรึกษากฎหมายกำหนดระยะเวลา] ข้อมูลธุรกรรมที่ต้องเก็บตามกฎหมายบัญชีจะเก็บต่อโดยไม่ระบุตัวตนหลังลบบัญชี

## 6. สิทธิของเจ้าของข้อมูล
ขอเข้าถึง แก้ไข คัดค้าน ถอนความยินยอม (เช่นปิดการแจ้งเตือน) และขอลบบัญชีได้ที่ ตั้งค่า › ความเป็นส่วนตัว

## 7. การลบบัญชี
เมื่อผู้ดูแลอนุมัติ ข้อมูลส่วนบุคคลจะถูกลบหรือทำให้ไม่สามารถระบุตัวตนได้ ยกเว้นข้อมูลธุรกรรมที่กฎหมายกำหนดให้เก็บ การลบทำไม่ได้หากยังมีคำสั่งซื้อที่ไม่เสร็จสิ้นหรือร้านค้าที่เปิดอยู่

## 8. ความปลอดภัย
ใช้การยืนยันตัวตนสองขั้นตอนด้วยรหัสทางอีเมล เอกสารสำคัญเก็บในพื้นที่ส่วนตัวที่จำกัดสิทธิ์ และบันทึกการเข้าถึงข้อมูลสำคัญ

## 9. เด็กและเยาวชน
ผู้ใช้หลักคือผู้ปกครอง นักเรียนที่ช่วยปฏิบัติงานเข้าถึงข้อมูลเท่าที่จำเป็นต่อหน้าที่ [รอกำหนดการขอความยินยอมจากผู้ปกครองของนักเรียน]

## 10. การติดต่อ
ติดต่อผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป
```

**seller_mou v1** — title `MOU (ค่าทดสอบ)`, content exactly:
```markdown
# MOU (ค่าทดสอบ)
เอกสารนี้เป็นค่าทดสอบ แอดมินต้องอัปโหลดไฟล์ .md ฉบับจริง
```
(The risk plan lists MOU topics — hygiene, food safety, reject criteria, traceability — as the future content; the user explicitly asked NOT to write the real MOU.)

# In-app notifications (inbox) + admin announcements — design (V3.2)

Branch `feature/school-ops-v3`. Conventions as in `DESIGN-V3.md` / `V3-REVIEW-FIXES.md` / `DESIGN-REVIEWS.md`: SECURITY DEFINER + `set search_path=''`, schema-qualified names, caller via `app.current_user_id()` (null unless 2FA-bound), `app.is_admin()`, `app.write_audit`, errors `P0001` + CODE + Thai detail, revoke public/anon + grant authenticated, RLS on every new table (no direct grants; access via RPCs), idempotent DDL (harness runs twice).

## A. Goals
1. Users have a real inbox (screen `notification/index.tsx`, currently hard-coded mock data) showing BOTH:
   - automatic notifications already produced by `app.enqueue_notification(...)` (payment confirmed, ready for pickup, refund decided, review received, …), and
   - admin announcements written in a new admin screen.
2. Admin can compose an announcement: audience, title, body, optional in-app link, optionally also send as push. Admin sees history and can retract (delete) one.
3. Unread badge count available to the UI.

## B. Data model — migration `supabase/migrations/20261014000200_inbox.sql`
`public.inbox_messages` (one row per personal message OR one row per broadcast):
- `id bigint generated always as identity primary key`
- `user_id <users.id type> null references public.users(id) on delete cascade` — set for personal messages; NULL for broadcasts
- `audience text not null default 'user' check (audience in ('user','all','buyers','sellers','staff','admins'))` — 'user' ⇔ user_id not null (CHECK)
- `kind text not null` — e.g. the outbox kind for automatic ones ('payment_confirmed', …) or 'announcement'
- `title text not null check (char_length(title) between 1 and 100)`
- `body text not null check (char_length(body) between 1 and 1000)`
- `route text null check (route is null or char_length(route) <= 200)`
- `source text not null check (source in ('system','admin'))`
- `created_by <users.id type> null`, `created_at timestamptz not null default now()`, `expires_at timestamptz null`, `deleted_at timestamptz null`
- indexes: (user_id, created_at desc) where deleted_at is null; (audience, created_at desc) where user_id is null and deleted_at is null
`public.inbox_reads`: `(message_id bigint references inbox_messages on delete cascade, user_id …, read_at timestamptz default now(), primary key(message_id, user_id))`.

Audience membership (helper `app.inbox_audience_match(p_user_id, p_audience) returns boolean`):
- all → everyone active; buyers → users.level='user'; sellers → owns an approved shop (reuse existing helper e.g. `app.owns_shop`/shops.status — check real names); staff → level='staff'; admins → level='admin'.
- A broadcast is visible to a user only if it matches and `created_at >= users.created_at - interval '30 days'` (new users don't get a flood of old announcements), not deleted, not expired.

Route whitelist (server-side validation for admin input AND frontend tap handling): must start with one of `/order/`, `/coupons`, `/account/`, `/shop-rating`, `/notification`, `/home`, `/promotions`, `/review/`, `/legal/`, `/wallet`. Otherwise `VALIDATION_ERROR`.

## C. Hook automatic notifications into the inbox
Replace `app.enqueue_notification` (copy its LATEST definition — `20261013000500_push_outbox.sql`, possibly changed later by the reviews migration `20261014000100_reviews.sql`; search all migrations) so that, in addition to what it does today, it inserts a personal `inbox_messages` row (source 'system', same title/body/kind, route from its data's `route` key if present and whitelisted, else null). Must still never raise (keep the existing exception swallowing). Dedupe: if the outbox call is deduped, don't create a second inbox row (reuse the same dedupe logic/key).

## D. RPCs (all return jsonb)
| RPC | Caller | Params | Returns |
|---|---|---|---|
| `list_my_inbox` | authenticated | `p_limit int default 30` (cap 100), `p_before_id bigint default null` (cursor), `p_unread_only bool default false` | `{items:[{id, kind, title, body, route, source, created_at, is_read}], unread_count, next_before_id\|null}` — personal + matching broadcasts, newest first |
| `get_inbox_unread_count` | authenticated | – | `{unread_count}` |
| `mark_inbox_read` | authenticated | `p_ids bigint[]` (≤ 200; ignore ids not visible to caller) | `{marked}` |
| `mark_all_inbox_read` | authenticated | – | `{marked}` |
| `admin_send_announcement` | admin | `p_audience text` ('all','buyers','sellers','staff','admins','users'), `p_user_ids int[] default null` (required, 1–500, when audience='users'), `p_title text`, `p_body text`, `p_route text default null`, `p_send_push bool default true`, `p_expires_at timestamptz default null` | `{id \| ids, recipients_estimate int, push_enqueued int}` — for 'users' create one personal row per user (source 'admin', kind 'announcement'); otherwise one broadcast row. If p_send_push: enqueue push for each target user via `app.enqueue_notification`-style outbox insert WITHOUT creating extra inbox rows (add an internal variant/param so announcements don't duplicate in the inbox), cap 10000 recipients per call. Audit `notification.announcement_sent`. Rate limit: max 20 announcements per admin per hour → `RATE_LIMITED`. |
| `admin_list_announcements` | admin | `p_limit int default 50`, `p_offset int default 0` | `{items:[{id, audience, title, body, route, created_at, created_by_name, expires_at, deleted_at, recipients_estimate, read_count}]}` (source='admin' only; personal multi-user sends may be grouped by a shared `batch_id uuid` column — add `batch_id uuid null` to inbox_messages for that) |
| `admin_delete_announcement` | admin | `p_id bigint` (or batch) | `{deleted}` — soft delete (deleted_at); audit |
| `admin_search_users_for_announcement` | admin | `p_query text` (≥ 2 chars), `p_limit int default 20` | `[{id, display_name, username, level}]` — no phone/email |

Notification outbox `kind` CHECK: add 'announcement' idempotently if missing (drop + add CHECK keeping every existing kind — read the latest CHECK definition first).
Error codes (frontend `ERROR_MESSAGES_TH`): `RATE_LIMITED` (likely exists — reuse), `AUDIENCE_INVALID` 'กลุ่มผู้รับไม่ถูกต้อง', `RECIPIENTS_REQUIRED` 'กรุณาเลือกผู้รับอย่างน้อย 1 คน', `ROUTE_INVALID` 'ลิงก์ในแอปไม่ถูกต้อง', plus existing VALIDATION_ERROR/FORBIDDEN/NOT_AUTHENTICATED.
Retention: cron or none — not required now (note in docs).

## E. Tests — `supabase/tests/pglite/smoke_v3_14_inbox.sql` (+ run.mjs explicit lists if needed)
enqueue_notification creates exactly one inbox row (and none on dedupe); broadcast visibility per audience (buyer vs staff vs seller vs admin); new user doesn't see broadcasts older than 30 days before signup; mark read / mark all / unread_count; cannot mark others' personal message; admin-only RPCs reject non-admin; 'users' audience with ids creates per-user rows sharing batch_id; send_push enqueues outbox rows without duplicating inbox; route whitelist; soft delete hides from inbox; rate limit; pagination cursor.

## F. Frontend (plookpinto-frontend/src)
- `lib/api/inbox.ts` — typed wrappers for all RPCs (input keys = SQL param names).
- `lib/errors.ts` — new codes.
- `context/InboxContext.tsx` (or a small hook `useInboxUnread`) — unread count, refresh on app foreground, on focus of the inbox screen, every 60 s while signed in (clear interval on sign-out/unmount); expose `refresh()`. Provide it inside the existing providers in `app/(tabs)/_layout.tsx` (after AuthProvider; keep ConsentGate/PushRegistrar order intact).
- `app/(tabs)/notification/index.tsx` — replace mock data: list with icon per kind, title, body (2 lines), Thai relative time, unread dot, pull-to-refresh, infinite scroll (cursor), "อ่านทั้งหมด" button, tap → mark read + navigate if route passes the same whitelist (reuse/extract the whitelist helper from `lib/push.ts` into a shared `lib/routes.ts` and use it in both places), filter chips ทั้งหมด / ยังไม่อ่าน. Empty state.
- Unread badge: on the existing bell icon (find where the app shows a bell/notification icon — Header/home/account; add a small red badge with count, "99+" cap).
- `app/(tabs)/admin/notifications/index.tsx` — compose form: audience chips (ทุกคน / ผู้ซื้อ / ร้านค้า / ทีมงาน / แอดมิน / เลือกผู้ใช้), user picker (search via admin_search_users_for_announcement, chips of selected users), title (counter /100), body (counter /1000), optional link picker (preset list of whitelisted routes with Thai labels + "ไม่มีลิงก์"), switch "ส่งแจ้งเตือนเด้ง (push) ด้วย", optional expiry date, live preview card, confirm dialog showing audience + recipients, double-submit guard. History list below (admin_list_announcements) with read_count and a delete (retract) action with confirm.
- `app/(tabs)/admin/index.tsx` — tile "ส่งประกาศ / แจ้งเตือน" → `/admin/notifications`.
- No `@react-navigation/*` imports; `npx tsc --noEmit` = 0 errors.

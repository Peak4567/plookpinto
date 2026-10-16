# Reviews & ratings — design (V3.1)

Branch `feature/school-ops-v3`. Follows the conventions of `DESIGN-V2.md` / `DESIGN-V3.md` / `V3-REVIEW-FIXES.md`:
SECURITY DEFINER + `set search_path = ''`, schema-qualified names, caller identity via `app.current_user_id()` (null unless 2FA-bound), `app.is_admin()`, `app.write_audit(...)`, errors `raise exception using errcode='P0001', message='CODE', detail='ข้อความไทย'`, revoke from public/anon + grant to authenticated (anon only where stated), RLS enabled on every new table, all DDL idempotent (harness runs every migration twice).

## A. Rules
1. A buyer may review a **product line of their own order** only when the order status is `picked_up` or `completed` (shipping orders reach `completed`; pickup orders reach `picked_up` then possibly `completed`).
2. One review per (order_id, product_id). Editable by the author for 7 days after creation (`edited_at` set); after that read-only. Author may delete (soft: `status='deleted'`).
3. Review window: must be created within 30 days of `picked_up_at` (pickup) or of the order's completion time (shipping: use the latest of `completed_at` if the column exists, else `updated_at`; implementer: check the real orders columns in migrations/legacy dump and document the choice).
4. Rating 1–5 integer, required. Comment optional, ≤ 1000 chars, trimmed. Photos optional, ≤ 3, stored in bucket **`public-media`** under `<auth.uid()>/reviews/<uuid>.<ext>`; server validates each path with `like (uid || '/reviews/%')`, no `..`, length ≤ 300.
5. Global switch: `system_settings.allow_customer_reviews boolean not null default true` (add column if missing — the admin settings screen already reads/writes this key). When false: creating/editing reviews raises `REVIEWS_DISABLED`; reading still works (existing reviews remain visible) — admin hidden ones excluded as usual.
6. Moderation: admin can hide/unhide (`status in ('visible','hidden','deleted')`, `moderation_note`). Hidden/deleted reviews are excluded from public lists and from aggregates.
7. Seller can post ONE public reply per review (`seller_reply`, `seller_replied_at`), editable; only the owner of the product's shop.
8. Buyer identity shown publicly = display name masked: first name + first letter of last name (e.g. "สมชาย ก."), or masked username if no names. Never expose user_id, phone, email.

## B. Data model (migration `supabase/migrations/20261014000100_reviews.sql`)
`public.product_reviews`:
- `id bigint generated always as identity primary key`
- `order_id int not null references public.orders(id) on delete cascade`
- `product_id int not null references public.products(id) on delete cascade`
- `shop_id int not null` (copied from the order line / product at insert; FK to shops if that table has a PK `id`)
- `user_id int not null references public.users(id) on delete cascade` (the buyer)
- `rating smallint not null check (rating between 1 and 5)`
- `comment text null check (char_length(comment) <= 1000)`
- `photo_paths text[] not null default '{}'` check cardinality ≤ 3
- `status text not null default 'visible' check (status in ('visible','hidden','deleted'))`
- `moderation_note text null`, `moderated_by int null`, `moderated_at timestamptz null`
- `seller_reply text null check (char_length(seller_reply) <= 500)`, `seller_replied_at timestamptz null`
- `created_at timestamptz not null default now()`, `edited_at timestamptz null`
- unique (order_id, product_id); indexes on (product_id, status, created_at desc), (shop_id, status), (user_id)
- RLS enabled, NO direct grants to anon/authenticated (all access via RPCs); admin policy optional.
Aggregates are computed on read (no denormalized columns) — volumes are small.
Use the real column types of `orders.id`, `products.id`, `users.id`, `shops.id` from the existing migrations / `supabase/tests/pglite/01_legacy_public.sql` (adjust int/bigint accordingly).

## C. RPCs (exact names/params; all return jsonb)
| RPC | Caller | Params | Returns |
|---|---|---|---|
| `list_my_reviewable_items` | buyer | `p_order_id int default null` | `[{order_id, product_id, product_name, image_url, shop_id, shop_name, deadline_at, review: null \| {id, rating, comment, photo_paths, created_at, editable}}]` — lines of my eligible orders (rule 1+3), newest first, max 100 |
| `upsert_product_review` | buyer | `p_order_id int, p_product_id int, p_rating int, p_comment text default null, p_photo_paths text[] default '{}'` | `{id, created: bool}` — insert, or update if mine & within 7 days & status≠deleted |
| `delete_my_review` | buyer | `p_review_id bigint` | `{id, status:'deleted'}` |
| `get_product_reviews` | anon + authenticated | `p_product_id int, p_limit int default 20, p_offset int default 0, p_rating int default null` | `{summary:{avg_rating numeric(3,2)\|null, count int, distribution:{"1":n,…,"5":n}}, items:[{id, rating, comment, photo_urls text[] (public URLs built from paths), reviewer_name, created_at, edited: bool, seller_reply, seller_replied_at}]}` — visible only; limit capped 50 |
| `get_shop_rating_summary` | anon + authenticated | `p_shop_id int` | `{avg_rating\|null, count, distribution, recent:[same item shape, 5 newest]}` |
| `get_shop_ratings` | anon + authenticated | `p_shop_ids int[]` (≤ 100) | `[{shop_id, avg_rating\|null, count}]` — for home/shop cards |
| `seller_reply_review` | shop owner | `p_review_id bigint, p_reply text` (empty/null = remove reply) | `{id, seller_reply, seller_replied_at}` |
| `seller_list_reviews` | shop owner | `p_limit int default 50, p_offset int default 0, p_unreplied_only bool default false` | `{summary, items:[item + product_id, product_name, status]}` for the caller's shop (visible + hidden marked) |
| `admin_list_reviews` | admin | `p_status text default null, p_limit int default 50, p_offset int default 0, p_search text default null` | `{items:[item + product_name, shop_name, status, moderation_note, order_id]}` |
| `admin_moderate_review` | admin | `p_review_id bigint, p_status text ('visible'\|'hidden'), p_note text default null` | `{id, status}` + audit `review.moderated` |

Public URL for photos: build server-side as `<supabase public storage url prefix>` is not known in SQL — so return `photo_paths` instead of `photo_urls` and let the frontend build URLs with `supabase.storage.from('public-media').getPublicUrl(path)`. (Use key name `photo_paths` everywhere.)

Error codes (add to frontend `ERROR_MESSAGES_TH`): `REVIEWS_DISABLED` 'ระบบรีวิวปิดอยู่ชั่วคราว', `REVIEW_NOT_ELIGIBLE` 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว', `REVIEW_WINDOW_CLOSED` 'เลยกำหนดเวลารีวิวแล้ว', `REVIEW_EDIT_EXPIRED` 'แก้ไขรีวิวได้ภายใน 7 วันหลังรีวิว', `REVIEW_NOT_FOUND` 'ไม่พบรีวิว', `RATING_INVALID` 'กรุณาให้คะแนน 1–5 ดาว', plus existing `VALIDATION_ERROR`, `FORBIDDEN`, `NOT_AUTHENTICATED`, `INVALID_PATH`.
Notifications: on new review → `app.enqueue_notification` to the shop owner (kind: reuse an existing generic kind if the CHECK allows, otherwise add `review_received` to the kind CHECK in this migration, idempotently); on seller reply → notify the reviewer (`review_replied`). Must never fail the main action (enqueue_notification already swallows errors).
`get_public_settings` must expose `allow_customer_reviews` (replace the latest definition from `20261013000400_settings_v3.sql`, keep all existing keys).

## D. Tests
`supabase/tests/pglite/smoke_v3_13_reviews.sql` (+ register nothing extra in run.mjs if it already loads `smoke_v3_*.sql` by glob/name order; if it uses an explicit list, add the migration file AND the test file). Cases: not eligible before pickup; eligible after picked_up; duplicate → update; edit after 7 days → REVIEW_EDIT_EXPIRED; window 30 days; other user cannot review/delete; disabled switch; hidden excluded from summary; anon can read product reviews and shop summary; reviewer name masked and no user_id in public output; seller reply only by owner; path validation; aggregates correct.

## E. Frontend (plookpinto-frontend/src)
- `lib/api/reviews.ts` — typed wrappers for every RPC above (input keys = SQL param names); types in the same file.
- `lib/errors.ts` — new codes.
- `components/StarRating.tsx` — display (supports halves via rounding to 0.5) + input mode (tap 1–5, accessible labels "ให้ 3 ดาว").
- `components/ReviewList.tsx` — summary header (avg, count, distribution bars) + items (stars, masked name, date Thai, comment, photo thumbnails using getPublicUrl, "(แก้ไขแล้ว)", seller reply box) + load more.
- Buyer:
  - `app/(tabs)/review/[orderId].tsx` — list reviewable lines of that order; for each: stars input, comment (counter /1000), up to 3 photos (expo-image-picker + `prepareImage` + `uploadPublicFile('public-media', 'reviews')` pattern — check existing helpers in `lib/supabase.ts`/`lib/image.ts`), submit/update/delete; uses a double-submit guard.
  - `history/index.tsx` + `order/track/[id].tsx` — button "รีวิวสินค้า" when order status is picked_up/completed and reviews enabled (get from `getPublicSettings().allow_customer_reviews`); label "ดู/แก้ไขรีวิว" if already reviewed.
- Product detail `app/(tabs)/manage-shop/product.tsx` — show avg stars + count near the title and a "รีวิวจากผู้ซื้อ" section with `ReviewList` (`get_product_reviews`).
- Shop owner `app/(tabs)/shop-rating/index.tsx` — replace ALL hard-coded numbers with `seller_list_reviews` data: summary, distribution, list with "ตอบกลับ" (seller_reply_review), filter "ยังไม่ตอบ".
- Home `app/(tabs)/home/index.tsx` — where shop cards come from real DB data, show real `avg_rating` via `get_shop_ratings` (hide stars when count = 0); leave the explicit mock fallback arrays alone but don't show fake ratings for real shops.
- Admin `app/(tabs)/admin/reviews/index.tsx` — list with status filter/search, hide/unhide with note; add a tile "รีวิวสินค้า" in `admin/index.tsx`. `admin/settings` already has the toggle — make sure it saves `allow_customer_reviews` to `system_settings` (it does today) and the label says it controls reviews.
- No `@react-navigation/*` imports. `npx tsc --noEmit` = 0 errors.

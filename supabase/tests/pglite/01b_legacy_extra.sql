-- ============================================================================
-- 01b_legacy_extra.sql
-- EXTRA (reconstructed, not in the raw pg_dump): objects the live app/code
-- is known to depend on, per harness task instructions. These are
-- best-effort reconstructions based on frontend code paths, NOT a dump of
-- the real production DB (we never touched the real Supabase project).
-- Run immediately after 01_legacy_public.sql (the raw dump).
-- ============================================================================

-- products.sale_price — used by add-product.tsx
alter table public.products add column if not exists sale_price numeric(10,2);

-- shops: extra legacy columns used by the app
alter table public.shops add column if not exists selfie_url text;
alter table public.shops add column if not exists address text;
alter table public.shops add column if not exists age integer;
alter table public.shops add column if not exists member_count integer default 1;

-- shop_members / shop_followers / shop_videos (reconstructed minimal shape)
create table if not exists public.shop_members (
  id integer generated always as identity primary key,
  shop_id integer not null references public.shops(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  role character varying(30) default 'staff',
  created_at timestamptz default current_timestamp,
  unique (shop_id, user_id)
);

create table if not exists public.shop_followers (
  id integer generated always as identity primary key,
  shop_id integer not null references public.shops(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  created_at timestamptz default current_timestamp,
  unique (shop_id, user_id)
);

create table if not exists public.shop_videos (
  id integer generated always as identity primary key,
  shop_id integer not null references public.shops(id) on delete cascade,
  video_url text not null,
  thumbnail_url text,
  caption text,
  created_at timestamptz default current_timestamp
);

-- v_products_with_shop — legacy public view the app currently queries
create or replace view public.v_products_with_shop as
select
  p.id,
  p.name,
  p.price,
  p.image_url,
  p.sold,
  s.shop_name,
  p.stock,
  p.status,
  p.is_promoted,
  p.created_at
from public.products p
left join public.users u on u.username = p.added_by
left join public.shops s on s.user_id = u.id;

-- ----------------------------------------------------------------------------
-- Legacy RPC stubs (pre-V2 behaviour; kept so the migrations that
-- reference/revoke them have something real to act on; NOT security
-- reviewed -- these represent the already-shipped legacy app, not new code)
-- ----------------------------------------------------------------------------

create or replace function public.login_user(p_identifier text, p_password text)
returns jsonb
language plpgsql
as $func$
declare
  v_user public.users;
begin
  select * into v_user from public.users
  where lower(username) = lower(p_identifier) or lower(email) = lower(p_identifier)
  limit 1;

  if v_user.id is null then
    raise exception 'INVALID_CREDENTIALS';
  end if;

  return jsonb_build_object('id', v_user.id, 'username', v_user.username, 'level', v_user.level);
end;
$func$;

create or replace function public.register_user(p_username text, p_password text, p_email text)
returns jsonb
language plpgsql
as $func$
declare
  v_id integer;
begin
  insert into public.users (username, password_hash, email)
  values (p_username, p_password, p_email)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$func$;

create or replace function public.forgot_password_reset(p_email text, p_new_password text)
returns jsonb
language plpgsql
as $func$
begin
  update public.users set password_hash = p_new_password where lower(email) = lower(p_email);
  return jsonb_build_object('ok', true);
end;
$func$;

create or replace function public.create_order(
  p_user_id integer,
  p_items jsonb,
  p_promo_code text,
  p_shipping_address text
) returns jsonb
language plpgsql
as $func$
declare
  v_order_id integer;
  v_total numeric := 0;
  v_item jsonb;
begin
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_total := v_total + (v_item->>'price')::numeric * (v_item->>'qty')::integer;
  end loop;

  insert into public.orders (order_no, user_id, subtotal, total_amount, status, shipping_address)
  values ('ORD-LEGACY-' || nextval('public.orders_id_seq'), p_user_id, v_total, v_total, 'paid', p_shipping_address)
  returning id into v_order_id;

  return jsonb_build_object('id', v_order_id, 'total_amount', v_total);
end;
$func$;

create or replace function public.create_ticket(p_user_id integer, p_type text, p_subject text, p_message text)
returns jsonb
language plpgsql
as $func$
declare
  v_id integer;
begin
  insert into public.tickets (ticket_no, user_id, type, subject, message)
  values ('TK-LEGACY-' || nextval('public.tickets_id_seq'), p_user_id, coalesce(p_type, 'other'), p_subject, p_message)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$func$;

create or replace function public.adjust_wallet_balance(p_user_id integer, p_amount numeric, p_type text, p_reason text)
returns jsonb
language plpgsql
as $func$
begin
  update public.users
     set wallet_balance = wallet_balance + (case when p_type = 'credit' then p_amount else -p_amount end)
   where id = p_user_id;

  insert into public.wallet_transactions (user_id, amount, type, reason, created_by)
  values (p_user_id, p_amount, p_type, p_reason, 'legacy-rpc');

  return jsonb_build_object('ok', true);
end;
$func$;

-- legacy grants (pre-hotfix state: anon could call these directly)
grant execute on function public.login_user(text, text) to anon, authenticated;
grant execute on function public.register_user(text, text, text) to anon, authenticated;
grant execute on function public.forgot_password_reset(text, text) to anon, authenticated;
grant execute on function public.create_order(integer, jsonb, text, text) to anon, authenticated;
grant execute on function public.create_ticket(integer, text, text, text) to anon, authenticated;
grant execute on function public.adjust_wallet_balance(integer, numeric, text, text) to anon, authenticated;

-- legacy 'uploads' bucket (kept untouched by storage migration)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', true, 10485760, null)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- Extra realistic seed data (beyond the raw dump) so RLS/backfill/stock
-- invariants have more to exercise: a second shop owned by a non-admin
-- "seller" user, with its own product.
-- ----------------------------------------------------------------------------

insert into public.users (id, username, password_hash, level, first_name, last_name, email, wallet_balance)
values (3, 'seller1', '$2b$10$abcdefghijklmnopqrstuv', 'user', 'Somchai', 'Khaidee', 'seller1@example.com', 0.00)
on conflict (id) do nothing;

select setval('public.users_id_seq', (select max(id) from public.users));

insert into public.shops (id, user_id, shop_name, category, description, status, created_at)
values (3, 3, 'Rai Somchai', 'Vegetables', 'Test seller shop', 'approved', now())
on conflict (id) do nothing;

select setval('public.shops_id_seq', (select max(id) from public.shops));

insert into public.products (id, name, price, stock, status, added_by, image_url, sold, is_promoted)
values (10, 'Mango 1kg', 60.00, 30, 'อนุมัติ', 'seller1', 'https://images.unsplash.com/photo-1605027990121-3b176ba1f4b1?w=400&q=80', 0, false)
on conflict (id) do nothing;

select setval('public.products_id_seq', (select max(id) from public.products));

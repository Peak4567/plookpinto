-- ============================================================================
-- Migration: coupons_checkout (BE-5) — คูปองส่วนลด 2 ผู้ออกค่าใช้จ่าย + ปรับ create_order/cancel_order/รายงาน
-- Owner: BE-5 (backend-dev)  อ้างอิง: docs/PORT-V3-PLAN.md §1, §3.4, §8 (ข้อ 2, 3, 4, 6)
--
-- สรุปการออกแบบ
--   * promo_codes เดิมคงไว้ (โรงเรียนรับภาระ นับเป็น subsidy) — คูปองใหม่อยู่ในตาราง coupons
--   * funder = 'shop'  : ส่วนลดถูกหักจาก payout ของร้านนั้น ใช้ได้เฉพาะสินค้าของร้านนั้น
--                        ผู้ขายสร้างเองได้ภายในเพดาน system_settings (seller_coupon_*)
--   * funder = 'school': ร้านได้ payout เต็มราคา โรงเรียน/ผู้สนับสนุนรับส่วนลด; มีงบรวม (budget_amount)
--                        ค่าเริ่มต้นปิดและซ่อน (is_active=false) จนแอดมินเปิดและเลือกขอบเขต (all_shops | products)
--   * ตะกร้าใช้ได้ "โค้ดเดียว": promo_code กับ coupon_code พร้อมกันไม่ได้ (PROMO_COUPON_EXCLUSIVE)
--   * สูตรต่อออเดอร์ (ร้าน s):
--       total_amount  = sub - promo_share - coupon_share + fee
--       payout_amount = sub + fee - (coupon_share ถ้า funder='shop' else 0)
--       subsidy       = payout_amount - total_amount  (= promo_share + school_coupon_share)
--   * การจอง: payment สร้าง redemption 'reserved' (ตัดงบ/นับโควตาทันที) -> 'used' เมื่อจ่ายแล้ว
--             -> 'released' (คืนโควตา/งบ) เมื่อ payment expired/failed/cancelled
--             คูปองของออเดอร์ที่จ่ายแล้วและคืนเงินภายหลัง "ไม่คืนสิทธิ์" (ตามแผน §1)
--   * orders_paused (แอดมินยกเว้น) และ school_delivery_enabled ถูกบังคับใน create_order
--   * create_order ต้องผ่าน app.require_consent() (BE-8)
--   * cancel_order: แอดมินยกเลิกออเดอร์ school ที่ ready_for_pickup / unclaimed ได้ (คืนสต็อก + คืนเงินผู้ซื้อ)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ตาราง (RPC-only: RLS เปิด, ไม่มีสิทธิ์ให้ anon/authenticated)
-- ----------------------------------------------------------------------------

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  funder text not null,
  scope text null,
  shop_id integer null references public.shops(id),
  sponsor_name text null,
  discount_type text not null,
  discount_value numeric(10,2) not null,
  max_discount numeric(10,2) null,
  min_order_amount numeric(10,2) not null default 0,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses_total integer null,
  max_uses_per_user integer not null default 1,
  uses_count integer not null default 0,
  budget_amount numeric(12,2) null,
  budget_used numeric(12,2) not null default 0,
  owner_user_id integer null references public.users(id),
  is_active boolean not null default false,
  created_by integer null references public.users(id),
  created_by_role text not null,
  note text null,
  voided_at timestamptz null,
  void_reason text null,
  created_at timestamptz not null default now(),
  constraint coupons_code_fmt_chk check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,30}$'),
  constraint coupons_funder_chk check (funder in ('shop', 'school')),
  constraint coupons_scope_chk check (scope is null or scope in ('shop', 'all_shops', 'products')),
  constraint coupons_funder_scope_chk check (
    (funder = 'shop' and scope = 'shop' and shop_id is not null and sponsor_name is null)
    or (funder = 'school' and shop_id is null and budget_amount is not null
        and (scope is null or scope in ('all_shops', 'products'))
        and (is_active = false or scope is not null))
  ),
  constraint coupons_sponsor_chk check (sponsor_name is null or char_length(sponsor_name) <= 80),
  constraint coupons_discount_type_chk check (discount_type in ('amount', 'percent')),
  constraint coupons_discount_value_chk check (
    discount_value > 0 and (discount_type = 'amount' or discount_value <= 100)
  ),
  constraint coupons_max_discount_chk check (max_discount is null or max_discount > 0),
  constraint coupons_min_order_chk check (min_order_amount >= 0),
  constraint coupons_expiry_chk check (expires_at > starts_at),
  constraint coupons_max_uses_chk check (max_uses_total is null or max_uses_total >= 1),
  constraint coupons_max_per_user_chk check (max_uses_per_user >= 1),
  constraint coupons_uses_count_chk check (uses_count >= 0 and (max_uses_total is null or uses_count <= max_uses_total)),
  constraint coupons_budget_chk check (budget_amount is null or budget_amount > 0),
  constraint coupons_budget_used_chk check (budget_used >= 0 and (budget_amount is null or budget_used <= budget_amount)),
  constraint coupons_created_role_chk check (created_by_role in ('admin', 'seller'))
);

comment on table public.coupons is
  'คูปองส่วนลด (RPC-only): funder=shop หักจาก payout ร้านนั้น / funder=school โรงเรียนหรือผู้สนับสนุนรับภาระ (มีงบรวม)';
comment on column public.coupons.funder is 'shop = ร้านออกค่าให้ (หัก payout) / school = โรงเรียน/ผู้สนับสนุนออกให้';
comment on column public.coupons.scope is 'shop = เฉพาะสินค้าของร้าน / all_shops = ทุกร้าน / products = เฉพาะสินค้าใน coupon_products (school เท่านั้น; null = ยังไม่เปิด)';
comment on column public.coupons.budget_amount is 'งบรวมของคูปองโรงเรียน (บาท) — หยุดให้ส่วนลดเมื่อหมด';
comment on column public.coupons.budget_used is 'งบที่ถูกจอง/ใช้ไปแล้ว (คืนเมื่อ payment ถูกยกเลิก/หมดอายุ)';
comment on column public.coupons.owner_user_id is 'คูปองส่วนตัว (ออกให้ผู้ใช้คนเดียว) — null = โค้ดสาธารณะ';

create unique index if not exists coupons_code_key on public.coupons (code);
create index if not exists coupons_shop_idx on public.coupons (shop_id) where shop_id is not null;
create index if not exists coupons_owner_idx on public.coupons (owner_user_id) where owner_user_id is not null;

create table if not exists public.coupon_products (
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  product_id integer not null references public.products(id) on delete cascade,
  primary key (coupon_id, product_id)
);

comment on table public.coupon_products is 'สินค้าที่คูปองโรงเรียน (scope=products) ใช้ได้ (RPC-only)';

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id),
  user_id integer not null references public.users(id),
  payment_id integer not null references public.payments(id),
  amount numeric(10,2) not null,
  status text not null,
  created_at timestamptz not null default now(),
  released_at timestamptz null,
  -- true = ชำระสำเร็จหลังคืนสิทธิ์ไปแล้ว แต่โควตา/งบเต็มแล้ว จึงนับไม่ครบ (ไม่ทำให้ confirm_payment ล้มเหลว)
  overrun boolean not null default false,
  constraint coupon_redemptions_amount_chk check (amount > 0),
  constraint coupon_redemptions_status_chk check (status in ('reserved', 'used', 'released')),
  constraint coupon_redemptions_once_key unique (coupon_id, payment_id)
);

comment on table public.coupon_redemptions is 'การจอง/ใช้คูปองต่อ payment (RPC-only); reserved -> used | released';

alter table public.coupon_redemptions add column if not exists overrun boolean not null default false;

create index if not exists coupon_redemptions_user_idx on public.coupon_redemptions (coupon_id, user_id, status);
create index if not exists coupon_redemptions_payment_idx on public.coupon_redemptions (payment_id);

alter table public.coupons enable row level security;
alter table public.coupon_products enable row level security;
alter table public.coupon_redemptions enable row level security;
revoke all on table public.coupons, public.coupon_products, public.coupon_redemptions from public, anon, authenticated;

alter table public.orders drop constraint if exists orders_coupon_id_fk;
alter table public.orders add constraint orders_coupon_id_fk
  foreign key (coupon_id) references public.coupons(id);

-- ----------------------------------------------------------------------------
-- 1b) หักยอดร้าน (payout_adjustments) และต้นทุนการยกเลิกหลังปล่อยเงิน (order_cancel_costs) — RPC-only
-- ----------------------------------------------------------------------------
create table if not exists public.payout_adjustments (
  id bigint generated always as identity primary key,
  seller_user_id integer not null references public.users(id),
  order_id integer not null references public.orders(id),
  amount numeric(10,2) not null,
  remaining numeric(10,2) not null,
  status text not null default 'open',
  reason text not null,
  created_by integer null references public.users(id),
  created_at timestamptz not null default now(),
  settled_at timestamptz null,
  constraint payout_adjustments_amount_chk check (amount > 0),
  constraint payout_adjustments_remaining_chk check (remaining >= 0 and remaining <= amount),
  constraint payout_adjustments_status_chk check (status in ('open', 'settled')),
  constraint payout_adjustments_order_key unique (order_id)
);

comment on table public.payout_adjustments is
  'ยอดที่ต้องหักจากการจ่ายเงินร้านครั้งต่อ ๆ ไป (clawback) เมื่อแอดมินยกเลิกออเดอร์ที่ปล่อยเงินร้านแล้ว (RPC-only)';

create table if not exists public.payout_adjustment_applications (
  id bigint generated always as identity primary key,
  adjustment_id bigint not null references public.payout_adjustments(id),
  order_id integer not null references public.orders(id),
  payout_id integer null references public.payouts(id),
  amount numeric(10,2) not null,
  created_at timestamptz not null default now(),
  constraint payout_adjustment_applications_amount_chk check (amount > 0)
);

comment on table public.payout_adjustment_applications is
  'การหักยอดค้างในแต่ละการจ่ายเงินร้าน (payout_id null = หักจนไม่เหลือยอดจ่าย) (RPC-only)';

create table if not exists public.order_cancel_costs (
  id bigint generated always as identity primary key,
  order_id integer not null references public.orders(id),
  cost_bearer text not null,
  amount numeric(10,2) not null,
  reason text not null,
  actor_user_id integer null references public.users(id),
  created_at timestamptz not null default now(),
  constraint order_cancel_costs_bearer_chk check (cost_bearer in ('school', 'shop_clawback')),
  constraint order_cancel_costs_amount_chk check (amount > 0),
  constraint order_cancel_costs_order_key unique (order_id)
);

comment on table public.order_cancel_costs is
  'ต้นทุนการยกเลิกออเดอร์หลังปล่อยเงินร้าน: school = โรงเรียนรับ, shop_clawback = หักจากร้าน (RPC-only)';

create index if not exists payout_adjustments_seller_idx on public.payout_adjustments (seller_user_id, status);

alter table public.payout_adjustments enable row level security;
alter table public.payout_adjustment_applications enable row level security;
alter table public.order_cancel_costs enable row level security;
revoke all on table public.payout_adjustments, public.payout_adjustment_applications, public.order_cancel_costs
  from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) ฟังก์ชันภายใน (ไม่ลงทะเบียน; ไม่มีสิทธิ์ client)
-- ----------------------------------------------------------------------------

create or replace function app.coupon_norm_code(p_raw text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := upper(btrim(coalesce(p_raw, '')));
begin
  if v !~ '^[A-Z0-9_-]{3,30}$' then
    raise exception using errcode = 'P0001', message = 'รหัสคูปองต้องเป็น A-Z 0-9 _ - ความยาว 3-30 ตัวอักษร', detail = 'INVALID_CODE';
  end if;
  return v;
end;
$$;

create or replace function app.coupon_assert_code_free(p_code text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.coupons where code = p_code)
     or exists (select 1 from public.promo_codes where upper(code) = p_code) then
    raise exception using errcode = 'P0001', message = 'รหัสคูปองนี้ถูกใช้แล้ว', detail = 'CODE_TAKEN';
  end if;
end;
$$;

create or replace function app.coupon_status(p_coupon public.coupons)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_coupon.voided_at is not null then 'voided'
    when p_coupon.expires_at <= now() then 'expired'
    when (p_coupon.max_uses_total is not null and p_coupon.uses_count >= p_coupon.max_uses_total)
      or (p_coupon.funder = 'school' and p_coupon.budget_used >= p_coupon.budget_amount) then 'exhausted'
    when p_coupon.is_active then 'active'
    else 'inactive'
  end;
$$;

create or replace function app.coupon_json(p_coupon public.coupons)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_coupon.id,
    'code', p_coupon.code,
    'funder', p_coupon.funder,
    'scope', p_coupon.scope,
    'shop_id', p_coupon.shop_id,
    'shop_name', (select s.shop_name from public.shops s where s.id = p_coupon.shop_id),
    'sponsor_name', p_coupon.sponsor_name,
    'discount_type', p_coupon.discount_type,
    'discount_value', p_coupon.discount_value,
    'max_discount', p_coupon.max_discount,
    'min_order_amount', p_coupon.min_order_amount,
    'starts_at', p_coupon.starts_at,
    'expires_at', p_coupon.expires_at,
    'max_uses_total', p_coupon.max_uses_total,
    'max_uses_per_user', p_coupon.max_uses_per_user,
    'uses_count', p_coupon.uses_count,
    'budget_amount', p_coupon.budget_amount,
    'budget_used', p_coupon.budget_used,
    'budget_remaining', case when p_coupon.budget_amount is null then null else p_coupon.budget_amount - p_coupon.budget_used end,
    'owner_user_id', p_coupon.owner_user_id,
    'is_active', p_coupon.is_active,
    'status', app.coupon_status(p_coupon),
    'created_by_role', p_coupon.created_by_role,
    'note', p_coupon.note,
    'voided_at', p_coupon.voided_at,
    'void_reason', p_coupon.void_reason,
    'created_at', p_coupon.created_at,
    'product_ids', (
      select coalesce(jsonb_agg(cp.product_id order by cp.product_id), '[]'::jsonb)
      from public.coupon_products cp where cp.coupon_id = p_coupon.id
    )
  );
$$;

-- บรรทัดสินค้าที่คูปองนี้ใช้ได้ (lines = [{product_id,name,price,qty,subtotal,seller}])
create or replace function app.coupon_eligible_lines(p_coupon public.coupons, p_lines jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(l order by (l->>'product_id')::integer), '[]'::jsonb)
  from jsonb_array_elements(p_lines) as l
  where (
    p_coupon.funder = 'shop'
    and l->>'seller' = (
      select u.username
      from public.shops s join public.users u on u.id = s.user_id
      where s.id = p_coupon.shop_id
    )
  )
  or (
    p_coupon.funder = 'school'
    and (
      p_coupon.scope = 'all_shops'
      or (p_coupon.scope = 'products' and exists (
        select 1 from public.coupon_products cp
        where cp.coupon_id = p_coupon.id and cp.product_id = (l->>'product_id')::integer
      ))
    )
  );
$$;

create or replace function app.coupon_fail(p_reason text, p_message text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'valid', false, 'reason', p_reason, 'message', p_message,
    'eligible_subtotal', 0, 'discount', 0, 'shares', '[]'::jsonb
  );
$$;

-- ประเมินคูปองกับตะกร้า (ไม่ล็อก: ผู้เรียกต้องล็อกแถวคูปองเองเมื่อจะจอง)
--   คืน {valid, reason, message, eligible_subtotal, discount, shares:[{seller, eligible, share}]}
--   ส่วนลดรวม = sum(shares.share); ร้านสุดท้ายที่มีของที่เข้าเงื่อนไขรับเศษ (เหมือนโค้ดส่วนลดเดิม)
create or replace function app.coupon_quote(p_coupon public.coupons, p_buyer_id integer, p_lines jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $fn$
declare
  v_elig jsonb;
  v_e numeric := 0;
  v_d numeric := 0;
  v_per_user integer;
  v_remaining numeric := null;
  v_sellers jsonb;
  v_shares jsonb := '[]'::jsonb;
  v_n integer;
  v_alloc numeric := 0;
  v_i integer;
  v_se numeric;
  v_share numeric;
begin
  if not p_coupon.is_active or p_coupon.voided_at is not null
     or p_coupon.starts_at > now() or p_coupon.expires_at <= now()
     or (p_coupon.owner_user_id is not null and p_coupon.owner_user_id is distinct from p_buyer_id) then
    return app.coupon_fail('COUPON_INVALID', 'โค้ดคูปองไม่ถูกต้องหรือหมดอายุแล้ว');
  end if;

  if p_coupon.max_uses_total is not null and p_coupon.uses_count >= p_coupon.max_uses_total then
    return app.coupon_fail('COUPON_EXHAUSTED', 'คูปองนี้ถูกใช้ครบจำนวนแล้ว');
  end if;

  select count(*) into v_per_user
  from public.coupon_redemptions r
  where r.coupon_id = p_coupon.id and r.user_id = p_buyer_id and r.status in ('reserved', 'used');
  if v_per_user >= p_coupon.max_uses_per_user then
    return app.coupon_fail('COUPON_USED_BY_USER', 'คุณใช้คูปองนี้ครบจำนวนที่กำหนดแล้ว');
  end if;

  if p_coupon.funder = 'school' then
    v_remaining := p_coupon.budget_amount - p_coupon.budget_used;
    if v_remaining <= 0 then
      return app.coupon_fail('COUPON_BUDGET_EXHAUSTED', 'งบประมาณของคูปองนี้หมดแล้ว');
    end if;
  end if;

  v_elig := app.coupon_eligible_lines(p_coupon, p_lines);
  if jsonb_array_length(v_elig) = 0 then
    return app.coupon_fail('COUPON_NOT_APPLICABLE', 'คูปองนี้ใช้กับสินค้าในตะกร้าไม่ได้');
  end if;

  select coalesce(sum((l->>'subtotal')::numeric), 0) into v_e
  from jsonb_array_elements(v_elig) as l;
  if v_e <= 0 then
    return app.coupon_fail('COUPON_NOT_APPLICABLE', 'คูปองนี้ใช้กับสินค้าในตะกร้าไม่ได้');
  end if;

  if v_e < p_coupon.min_order_amount then
    return app.coupon_fail('COUPON_MIN_AMOUNT',
      format('ยอดสั่งซื้อขั้นต่ำ ฿%s จึงจะใช้คูปองนี้ได้', p_coupon.min_order_amount));
  end if;

  if p_coupon.discount_type = 'percent' then
    v_d := round(v_e * p_coupon.discount_value / 100, 2);
    if p_coupon.max_discount is not null then
      v_d := least(v_d, p_coupon.max_discount);
    end if;
  else
    v_d := p_coupon.discount_value;
  end if;
  v_d := least(v_d, v_e);
  if v_remaining is not null then
    v_d := least(v_d, v_remaining);
  end if;
  if v_d <= 0 then
    return app.coupon_fail('COUPON_NOT_APPLICABLE', 'คูปองนี้ใช้กับสินค้าในตะกร้าไม่ได้');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('seller', s.seller, 'elig', s.elig) order by s.first_pid), '[]'::jsonb)
    into v_sellers
  from (
    select l->>'seller' as seller,
           sum((l->>'subtotal')::numeric) as elig,
           min((l->>'product_id')::integer) as first_pid
    from jsonb_array_elements(v_elig) as l
    group by l->>'seller'
  ) s;

  v_n := jsonb_array_length(v_sellers);
  for v_i in 0 .. v_n - 1 loop
    v_se := (v_sellers->v_i->>'elig')::numeric;
    if v_i = v_n - 1 then
      v_share := v_d - v_alloc;
    else
      v_share := round(v_d * v_se / v_e, 2);
    end if;
    v_share := greatest(0, least(v_share, v_se));
    v_alloc := v_alloc + v_share;
    v_shares := v_shares || jsonb_build_object(
      'seller', v_sellers->v_i->>'seller', 'eligible', v_se, 'share', v_share
    );
  end loop;

  return jsonb_build_object(
    'valid', true, 'reason', null, 'message', null,
    'eligible_subtotal', v_e, 'discount', v_alloc, 'shares', v_shares
  );
end;
$fn$;

-- ตรวจและแปลงรายการสินค้าสำหรับการดูตัวอย่าง (ไม่ล็อก ไม่ตรวจสต็อก)
create or replace function app.cart_lines_preview(p_items jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $fn$
declare
  v_elem jsonb;
  v_lines jsonb;
  v_expected integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0001', message = 'ไม่มีสินค้าในตะกร้า', detail = 'CART_EMPTY';
  end if;

  for v_elem in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_elem) <> 'object'
       or coalesce(v_elem->>'product_id', '') !~ '^[0-9]{1,9}$'
       or coalesce(v_elem->>'qty', '') !~ '^[0-9]{1,6}$' then
      raise exception using errcode = 'P0001', message = 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง', detail = 'INVALID_CART';
    end if;
    if (v_elem->>'qty')::integer < 1 then
      raise exception using errcode = 'P0001', message = 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง', detail = 'INVALID_CART';
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', p.id, 'name', p.name, 'image_url', p.image_url, 'price', p.price,
           'qty', q.qty, 'subtotal', p.price * q.qty, 'seller', p.added_by
         ) order by p.id), '[]'::jsonb)
    into v_lines
  from (
    select (e->>'product_id')::integer as pid, sum((e->>'qty')::integer)::integer as qty
    from jsonb_array_elements(p_items) e
    group by 1
  ) q
  join public.products p on p.id = q.pid;

  select count(distinct (e->>'product_id')::integer) into v_expected
  from jsonb_array_elements(p_items) e;
  if jsonb_array_length(v_lines) <> v_expected then
    raise exception using errcode = 'P0002', message = 'ไม่พบสินค้าในตะกร้า', detail = 'PRODUCT_NOT_FOUND';
  end if;

  return v_lines;
end;
$fn$;

-- รายงาน subsidy ของโรงเรียน (ตามวันที่ปล่อยเงินร้าน released_at, เวลาไทย)
--   subsidy ต่อออเดอร์ = payout_amount - total_amount (ส่วนที่โรงเรียน/ผู้สนับสนุนรับแทน)
create or replace function app.subsidy_summary(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select
      (ord.payout_amount - ord.total_amount) as sub_amt,
      case
        when ord.coupon_funder = 'school' then coalesce(c.sponsor_name, 'โรงเรียน (ไม่ระบุผู้สนับสนุน)')
        when ord.coupon_funder = 'shop' then null
        when coalesce(ord.discount_amount, 0) > 0 then 'โค้ดส่วนลดโรงเรียน (promo)'
        else null
      end as label,
      case
        when ord.coupon_funder = 'school' then 'school_coupon'
        when coalesce(ord.discount_amount, 0) > 0 then 'promo'
        else null
      end as kind,
      coalesce(ord.coupon_discount_amount, 0) as coupon_amt,
      ord.coupon_funder as funder,
      (ord.released_at at time zone 'Asia/Bangkok')::date as day
    from public.orders ord
    left join public.coupons c on c.id = ord.coupon_id
    where ord.escrow_status = 'released'
      and ord.released_at is not null
      and (ord.released_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ),
  s as (select * from o where sub_amt > 0 and label is not null)
  select jsonb_build_object(
    'total', coalesce((select sum(sub_amt) from s), 0),
    'total_count', (select count(*) from s),
    'by_sponsor', coalesce((
      select jsonb_agg(jsonb_build_object('label', x.label, 'orders', x.n, 'amount', x.amt) order by x.amt desc)
      from (select label, count(*)::integer as n, sum(sub_amt) as amt from s group by label) x
    ), '[]'::jsonb),
    'by_funder', coalesce((
      select jsonb_agg(jsonb_build_object('funder', x.kind, 'orders', x.n, 'amount', x.amt) order by x.kind)
      from (select kind, count(*)::integer as n, sum(sub_amt) as amt from s group by kind) x
    ), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', x.day, 'orders', x.n, 'amount', x.amt) order by x.day)
      from (select day, count(*)::integer as n, sum(sub_amt) as amt from s group by day) x
    ), '[]'::jsonb),
    'shop_coupon_total', coalesce((
      select sum(o.coupon_amt) from o where o.funder = 'shop'
    ), 0)
  );
$$;

-- ----------------------------------------------------------------------------
-- 3) Trigger: สถานะ payment -> สถานะการจองคูปอง
-- ----------------------------------------------------------------------------
create or replace function app.on_payment_coupon_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rd record;
  v_c public.coupons%rowtype;
  v_quota_add integer;
  v_budget_add numeric(12,2);
  v_over boolean;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'paid' then
    update public.coupon_redemptions
    set status = 'used'
    where payment_id = new.id and status = 'reserved';

    -- ชำระสำเร็จภายหลัง (confirm_payment ฟื้นออเดอร์ที่หมดเวลา/ถูกยกเลิก): คืนสิทธิ์ released -> used
    -- นับโควตาและงบกลับแบบ clamp ด้วย LEAST/GREATEST เพื่อไม่ให้ CHECK ของ coupons ทำให้ confirm_payment ล้มเหลว
    -- ถ้าเต็มแล้วจะบันทึก overrun = true และ audit (ผู้ซื้อจ่ายแล้วจึงไม่ปฏิเสธการชำระ)
    for v_rd in
      select r.id, r.coupon_id, r.amount
      from public.coupon_redemptions r
      where r.payment_id = new.id and r.status = 'released'
      order by r.id
    loop
      select * into v_c from public.coupons c where c.id = v_rd.coupon_id for update;

      v_quota_add := case when v_c.max_uses_total is null then 1
                          else LEAST(1, GREATEST(v_c.max_uses_total - v_c.uses_count, 0)) end;
      v_budget_add := case when v_c.funder = 'school'
                           then LEAST(v_rd.amount, GREATEST(v_c.budget_amount - v_c.budget_used, 0))
                           else 0 end;
      v_over := v_quota_add < 1 or (v_c.funder = 'school' and v_budget_add < v_rd.amount);

      update public.coupons
      set uses_count = uses_count + v_quota_add,
          budget_used = budget_used + v_budget_add
      where id = v_c.id;

      update public.coupon_redemptions
      set status = 'used', released_at = null, overrun = v_over
      where id = v_rd.id;

      if v_over then
        perform app.write_audit(null, 'system', 'coupon.revive_overrun', 'coupon', v_c.id::text,
          jsonb_build_object('payment_id', new.id, 'redemption_id', v_rd.id, 'amount', v_rd.amount,
            'quota_added', v_quota_add, 'budget_added', v_budget_add));
      end if;
    end loop;
  elsif new.status in ('expired', 'failed', 'cancelled') then
    -- คืนโควตาและงบ (ก่อนเปลี่ยนสถานะการจอง เพื่อให้นับจากแถว reserved)
    update public.coupons c
    set uses_count = greatest(c.uses_count - r.n, 0),
        budget_used = case when c.funder = 'school'
                           then greatest(c.budget_used - r.amt, 0)
                           else c.budget_used end
    from (
      select coupon_id, count(*)::integer as n, sum(amount) as amt
      from public.coupon_redemptions
      where payment_id = new.id and status = 'reserved'
      group by coupon_id
    ) r
    where c.id = r.coupon_id;

    update public.coupon_redemptions
    set status = 'released', released_at = now()
    where payment_id = new.id and status = 'reserved';
  end if;

  return new;
end;
$$;

drop trigger if exists payments_coupon_state on public.payments;
create trigger payments_coupon_state
  after update of status on public.payments
  for each row execute function app.on_payment_coupon_state();

-- ----------------------------------------------------------------------------
-- 4) create_order (impl) — แทนนิยามเดิม (เพิ่ม p_coupon_code, orders_paused, school_delivery_enabled)
--    ลบ signature เดิม (5 พารามิเตอร์) เพื่อกัน overload; wrapper ของ client อยู่ด้านล่าง
-- ----------------------------------------------------------------------------
drop function if exists public.create_order(integer, jsonb, text, text, text, text);

CREATE FUNCTION public.create_order(
  p_user_id integer,
  p_items jsonb,
  p_promo_code text,
  p_shipping_address text,
  p_delivery_method text,
  p_coupon_code text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_method text := p_delivery_method;
  v_address text := NULLIF(btrim(p_shipping_address), '');
  v_promo_input text := NULLIF(btrim(p_promo_code), '');
  v_coupon_input text := NULLIF(btrim(p_coupon_code), '');
  v_elem jsonb;
  v_rec record;
  v_product record;
  v_seller record;
  v_promo public.promo_codes%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_quote jsonb := NULL;
  v_coupon_total numeric := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_applied_promo text := NULL;
  v_fee numeric := 0;
  v_i integer := 0;
  v_alloc numeric := 0;
  v_share numeric;
  v_cshare numeric;
  v_fund text;
  v_order_id integer;
  v_order public.orders;
  v_orders jsonb := '[]'::jsonb;
  v_grand numeric := 0;
  v_expiry_min integer;
  v_payment public.payments;
  v_settings record;
  v_is_admin boolean;
BEGIN
  IF v_method IS NULL OR v_method NOT IN ('home', 'school') THEN
    RAISE EXCEPTION 'วิธีรับสินค้าไม่ถูกต้อง (ต้องเป็นจัดส่งถึงบ้านหรือรับที่โรงเรียน)';
  END IF;
  IF v_method = 'home' AND v_address IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุที่อยู่จัดส่ง';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;

  -- การปิดรับออเดอร์ (แอดมินยกเว้นจาก orders_paused) และสวิตช์รับที่โรงเรียนแยกต่างหาก
  SELECT orders_paused, orders_paused_message, school_delivery_enabled INTO v_settings
  FROM system_settings WHERE id = 1;
  v_is_admin := EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND level = 'admin');
  IF COALESCE(v_settings.orders_paused, false) AND NOT v_is_admin THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = COALESCE(v_settings.orders_paused_message, 'ระบบปิดรับคำสั่งซื้อชั่วคราว'),
      DETAIL = 'ORDERS_PAUSED';
  END IF;
  IF v_method = 'school' AND NOT COALESCE(v_settings.school_delivery_enabled, true) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = 'ปิดรับสินค้าที่โรงเรียนชั่วคราว กรุณาเลือกจัดส่งถึงบ้าน',
      DETAIL = 'SCHOOL_DELIVERY_DISABLED';
  END IF;

  IF v_promo_input IS NOT NULL AND v_coupon_input IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = 'ใช้โค้ดส่วนลดและคูปองพร้อมกันในคำสั่งซื้อเดียวไม่ได้',
      DETAIL = 'PROMO_COUPON_EXCLUSIVE';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'ไม่มีสินค้าในตะกร้า';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR COALESCE(v_elem->>'product_id', '') !~ '^[0-9]{1,9}$'
       OR COALESCE(v_elem->>'qty', '') !~ '^[0-9]{1,6}$' THEN
      RAISE EXCEPTION 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง';
    END IF;
    IF (v_elem->>'qty')::integer < 1 THEN
      RAISE EXCEPTION 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง';
    END IF;
  END LOOP;

  -- รวมจำนวนสินค้าซ้ำ และล็อกสินค้าเรียงตาม id เพื่อกัน deadlock
  FOR v_rec IN
    SELECT (e->>'product_id')::integer AS product_id, SUM((e->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) e
    GROUP BY 1
    ORDER BY 1
  LOOP
    SELECT id, name, price, stock, image_url, added_by INTO v_product
    FROM products WHERE id = v_rec.product_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ไม่พบสินค้ารหัส #%', v_rec.product_id;
    END IF;
    IF v_product.stock < v_rec.qty THEN
      RAISE EXCEPTION 'สินค้า "%" มีไม่เพียงพอ (คงเหลือ % ชิ้น)', v_product.name, v_product.stock;
    END IF;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'image_url', v_product.image_url,
      'price', v_product.price,
      'qty', v_rec.qty,
      'subtotal', v_product.price * v_rec.qty,
      'seller', v_product.added_by
    ));
    v_subtotal := v_subtotal + v_product.price * v_rec.qty;
  END LOOP;

  -- โค้ดส่วนลดเดิม (promo_codes): โรงเรียนรับภาระ ตรวจกับยอดรวมทั้งตะกร้า
  IF v_promo_input IS NOT NULL THEN
    SELECT * INTO v_promo FROM promo_codes
    WHERE upper(code) = upper(v_promo_input)
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > NOW());
    IF NOT FOUND THEN
      RAISE EXCEPTION 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว';
    END IF;
    IF v_subtotal < v_promo.min_order_amount THEN
      RAISE EXCEPTION 'ยอดสั่งซื้อขั้นต่ำ ฿% จึงจะใช้โค้ดนี้ได้', to_char(v_promo.min_order_amount, 'FM999,999,990');
    END IF;
    IF v_promo.discount_type = 'percent' THEN
      v_discount := ROUND(v_subtotal * v_promo.discount_value / 100, 0);
    ELSE
      v_discount := v_promo.discount_value;
    END IF;
    v_discount := LEAST(v_discount, v_subtotal);
    v_applied_promo := v_promo.code;
  END IF;

  -- คูปอง (coupons): ล็อกแถวคูปองก่อนประเมิน/จอง เพื่อไม่ให้เกินโควตาหรืองบ
  IF v_coupon_input IS NOT NULL THEN
    SELECT * INTO v_coupon FROM coupons
    WHERE code = upper(v_coupon_input)
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'โค้ดคูปองไม่ถูกต้องหรือหมดอายุแล้ว', DETAIL = 'COUPON_INVALID';
    END IF;
    v_quote := app.coupon_quote(v_coupon, p_user_id, v_lines);
    IF NOT (v_quote->>'valid')::boolean THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = v_quote->>'message', DETAIL = v_quote->>'reason';
    END IF;
    v_coupon_total := (v_quote->>'discount')::numeric;
  END IF;

  IF v_method = 'home' THEN
    SELECT COALESCE(home_delivery_fee, 50) INTO v_fee FROM system_settings WHERE id = 1;
    v_fee := COALESCE(v_fee, 50);
  END IF;

  SELECT COALESCE(payment_expiry_minutes, 15) INTO v_expiry_min FROM system_settings WHERE id = 1;
  v_expiry_min := COALESCE(v_expiry_min, 15);

  -- รายการชำระเงิน (ยอดรวมอัปเดตหลังสร้างคำสั่งซื้อครบ เพื่อให้เท่ากับผลรวม total_amount พอดี)
  INSERT INTO payments (user_id, amount, status, expires_at)
  VALUES (p_user_id, 0, 'pending', NOW() + make_interval(mins => v_expiry_min))
  RETURNING * INTO v_payment;

  -- หนึ่งคำสั่งซื้อต่อหนึ่งร้านค้า
  FOR v_seller IN
    SELECT l->>'seller' AS seller,
           SUM((l->>'subtotal')::numeric) AS sub,
           MIN((l->>'product_id')::integer) AS first_pid,
           COUNT(*) OVER () AS n
    FROM jsonb_array_elements(v_lines) l
    GROUP BY l->>'seller'
    ORDER BY MIN((l->>'product_id')::integer)
  LOOP
    v_i := v_i + 1;

    -- ส่วนลด promo: แบ่งตามสัดส่วน; ร้านสุดท้ายรับส่วนที่เหลือเพื่อให้ผลรวมตรงพอดี
    IF v_discount = 0 THEN
      v_share := 0;
    ELSIF v_i = v_seller.n THEN
      v_share := GREATEST(0, LEAST(v_discount - v_alloc, v_seller.sub));
    ELSE
      v_share := ROUND(v_discount * v_seller.sub / v_subtotal, 2);
    END IF;
    v_alloc := v_alloc + v_share;

    -- ส่วนลดคูปองของร้านนี้ (ตามที่ประเมินไว้แล้ว)
    v_cshare := 0;
    IF v_quote IS NOT NULL THEN
      SELECT (s->>'share')::numeric INTO v_cshare
      FROM jsonb_array_elements(v_quote->'shares') s
      WHERE s->>'seller' = v_seller.seller;
      v_cshare := COALESCE(v_cshare, 0);
    END IF;
    v_fund := CASE WHEN v_cshare > 0 THEN v_coupon.funder ELSE NULL END;

    v_order_id := nextval(pg_get_serial_sequence('public.orders', 'id'));

    INSERT INTO orders (
      id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status,
      shipping_address, delivery_method, seller_username, shipping_fee, payout_amount, escrow_status, payment_id,
      coupon_id, coupon_discount_amount, coupon_funder
    ) VALUES (
      v_order_id, 'ORD-' || lpad(v_order_id::text, 5, '0'), p_user_id, v_seller.sub, v_share,
      CASE WHEN v_share > 0 THEN v_applied_promo ELSE NULL END,
      v_seller.sub - v_share - v_cshare + v_fee, 'pending_payment',
      v_address, v_method, v_seller.seller, v_fee,
      v_seller.sub + v_fee - CASE WHEN v_fund = 'shop' THEN v_cshare ELSE 0 END,
      NULL, v_payment.id,
      CASE WHEN v_cshare > 0 THEN v_coupon.id ELSE NULL END, v_cshare, v_fund
    )
    RETURNING * INTO v_order;

    FOR v_rec IN
      SELECT * FROM jsonb_to_recordset(v_lines)
        AS x(product_id integer, name text, image_url text, price numeric, qty integer, subtotal numeric, seller text)
      WHERE x.seller = v_seller.seller
    LOOP
      INSERT INTO order_items (order_id, product_id, product_name, image_url, price, qty, subtotal)
      VALUES (v_order.id, v_rec.product_id, v_rec.name, v_rec.image_url, v_rec.price, v_rec.qty, v_rec.subtotal);

      UPDATE products
      SET stock = stock - v_rec.qty, sold = COALESCE(sold, 0) + v_rec.qty
      WHERE id = v_rec.product_id;
    END LOOP;

    v_orders := v_orders || jsonb_build_array(to_jsonb(v_order));
    v_grand := v_grand + v_order.total_amount;
  END LOOP;

  IF v_grand <= 0 THEN
    RAISE EXCEPTION 'ยอดชำระต้องมากกว่า 0 บาท';
  END IF;

  -- จองคูปอง 1 แถวต่อ payment: นับโควตาและงบโรงเรียนทันที (คืนเมื่อ payment ยกเลิก/หมดอายุ)
  IF v_quote IS NOT NULL AND v_coupon_total > 0 THEN
    IF (SELECT COALESCE(SUM((o->>'coupon_discount_amount')::numeric), 0)
        FROM jsonb_array_elements(v_orders) o) <> v_coupon_total THEN
      RAISE EXCEPTION 'ส่วนลดคูปองไม่ตรงกับยอดที่กระจายให้แต่ละร้าน';
    END IF;
    INSERT INTO coupon_redemptions (coupon_id, user_id, payment_id, amount, status)
    VALUES (v_coupon.id, p_user_id, v_payment.id, v_coupon_total, 'reserved');
    UPDATE coupons
    SET uses_count = uses_count + 1,
        budget_used = budget_used + CASE WHEN funder = 'school' THEN v_coupon_total ELSE 0 END
    WHERE id = v_coupon.id;
  END IF;

  UPDATE payments SET amount = v_grand WHERE id = v_payment.id
  RETURNING * INTO v_payment;

  RETURN json_build_object(
    'success', true,
    'payment', json_build_object('id', v_payment.id, 'amount', v_payment.amount, 'expires_at', v_payment.expires_at),
    'order', v_orders->0,
    'orders', v_orders,
    'coupon', CASE WHEN v_quote IS NULL OR v_coupon_total <= 0 THEN NULL ELSE
      json_build_object('code', v_coupon.code, 'funder', v_coupon.funder, 'discount', v_coupon_total) END
  );
END;
$fn$;

comment on function public.create_order(integer, jsonb, text, text, text, text) is
  'สร้างคำสั่งซื้อ (ภายใน): แยกตามร้าน, จองสต็อก, ใช้โค้ดส่วนลด (promo) หรือคูปอง (shop/school), บันทึก payout ตามสูตรคูปอง; ไม่รับ identity จาก client';

revoke all on function public.create_order(integer, jsonb, text, text, text, text) from public, anon, authenticated;

-- overload เดิม 5 พารามิเตอร์ (ตัวตนผ่าน p_user_id, ใช้ภายในและเทสต์ของ escrow) คงไว้ตามกติกา D3 — เรียกผ่านตัวใหม่เสมอ
--   ไม่ลงทะเบียนและไม่เปิดให้ client (cutover จะ revoke)
create or replace function public.create_order(
  p_user_id integer,
  p_items jsonb,
  p_promo_code text DEFAULT NULL,
  p_shipping_address text DEFAULT NULL,
  p_delivery_method text DEFAULT 'school'
)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
begin
  return public.create_order(
    p_user_id => p_user_id,
    p_items => p_items,
    p_promo_code => p_promo_code,
    p_shipping_address => p_shipping_address,
    p_delivery_method => p_delivery_method,
    p_coupon_code => null
  );
end;
$fn$;

revoke all on function public.create_order(integer, jsonb, text, text, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5) create_order (wrapper ของ client) — ตัวตนจาก JWT, consent, ตรวจสินค้าอนุมัติ
-- ----------------------------------------------------------------------------
drop function if exists public.create_order(jsonb, text, text, text);

create or replace function public.create_order(
  p_items jsonb,
  p_promo_code text default null,
  p_shipping_address text default null,
  p_delivery_method text default 'school',
  p_coupon_code text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_name text;
begin
  perform app.require_consent();

  -- ตรวจเฉพาะเมื่อ p_items เป็น array (รูปแบบผิดให้ create_order เดิมแจ้งข้อความเดิม)
  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    -- ล็อกแถวสินค้าแบบ share ก่อน เพื่อไม่ให้สถานะเปลี่ยนระหว่างสั่งซื้อ
    perform 1
    from public.products p
    where p.id in (
      select (e->>'product_id')::integer
      from jsonb_array_elements(p_items) e
      where coalesce(e->>'product_id', '') ~ '^[0-9]{1,9}$'
    )
    order by p.id
    for share;

    select p.name into v_name
    from public.products p
    where p.id in (
      select (e->>'product_id')::integer
      from jsonb_array_elements(p_items) e
      where coalesce(e->>'product_id', '') ~ '^[0-9]{1,9}$'
    )
      and p.status is distinct from 'อนุมัติ'
    order by p.id
    limit 1;

    if found then
      raise exception 'สินค้า "%" ยังไม่ได้รับการอนุมัติ จึงสั่งซื้อไม่ได้', v_name
        using errcode = 'P0001', detail = 'PRODUCT_NOT_APPROVED';
    end if;
  end if;

  return public.create_order(
    p_user_id => v_uid,
    p_items => p_items,
    p_promo_code => p_promo_code,
    p_shipping_address => p_shipping_address,
    p_delivery_method => p_delivery_method,
    p_coupon_code => p_coupon_code
  );
end;
$fn$;

comment on function public.create_order(jsonb, text, text, text, text) is
  'สั่งซื้อ (ผู้ซื้อ = ผู้เรียกจาก JWT) — ต้องยอมรับ consent, ปฏิเสธสินค้าที่ยังไม่อนุมัติ, รับโค้ด promo หรือคูปอง (ใช้ได้โค้ดเดียว)';

revoke all on function public.create_order(jsonb, text, text, text, text) from public, anon;
grant execute on function public.create_order(jsonb, text, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) หักยอดร้านค้า (clawback) + _create_payout (escrow) ที่หักยอดค้างก่อนสร้าง seller_payout
--    cancel_order (impl): แอดมินยกเลิกออเดอร์ school ที่ ready_for_pickup / unclaimed
--      held              -> คืนเงินผู้ซื้อผ่าน _refund_order (เดิม)
--      released (ร้านรับเงินแล้ว) -> ต้องระบุ reason และ p_cost_bearer:
--          'school'        : โรงเรียนรับต้นทุน (บันทึก order_cancel_costs)
--          'shop_clawback' : บันทึก payout_adjustments หักจากการจ่ายร้านครั้งต่อไป
--        ทั้งสองกรณี: คืนเงินผู้ซื้อเต็มยอด (buyer_refund) + คืนสต็อก + escrow_status = 'refunded'
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._create_payout(
  p_order_id integer, p_kind text, p_recipient_user_id integer, p_amount numeric
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_bank text;
  v_no text;
  v_name text;
  v_has boolean;
  v_id integer;
  v_net numeric := p_amount;
  v_take numeric;
  v_adj record;
  v_alloc jsonb := '[]'::jsonb;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN NULL;
  END IF;

  -- idempotent ต่อ (order, kind): ถ้ามีแล้วไม่หักยอดซ้ำ
  IF EXISTS (SELECT 1 FROM payouts WHERE order_id = p_order_id AND kind = p_kind) THEN
    RETURN NULL;
  END IF;

  -- การจ่ายให้ร้าน: หักยอดค้าง payout_adjustments ของร้านนี้ (เก่าก่อน) ก่อนสร้างรายการจ่าย
  IF p_kind = 'seller_payout' THEN
    FOR v_adj IN
      SELECT a.id, a.remaining FROM payout_adjustments a
      WHERE a.seller_user_id = p_recipient_user_id AND a.status = 'open' AND a.remaining > 0
      ORDER BY a.created_at, a.id
      FOR UPDATE
    LOOP
      EXIT WHEN v_net <= 0;
      v_take := LEAST(v_adj.remaining, v_net);
      v_net := v_net - v_take;
      v_alloc := v_alloc || jsonb_build_array(jsonb_build_object('adjustment_id', v_adj.id, 'amount', v_take));
      UPDATE payout_adjustments
      SET remaining = remaining - v_take,
          status = CASE WHEN remaining - v_take <= 0 THEN 'settled' ELSE status END,
          settled_at = CASE WHEN remaining - v_take <= 0 THEN now() ELSE settled_at END
      WHERE id = v_adj.id;
    END LOOP;
  END IF;

  v_id := NULL;
  IF v_net > 0 THEN
    SELECT bank_code, account_no, account_name INTO v_bank, v_no, v_name
    FROM user_bank_accounts WHERE user_id = p_recipient_user_id;
    v_has := FOUND;

    INSERT INTO payouts (order_id, kind, recipient_user_id, amount, status, bank_code, account_no, account_name)
    VALUES (
      p_order_id, p_kind, p_recipient_user_id, v_net,
      CASE WHEN v_has THEN 'pending' ELSE 'awaiting_account' END,
      CASE WHEN v_has THEN v_bank ELSE NULL END,
      CASE WHEN v_has THEN v_no ELSE NULL END,
      CASE WHEN v_has THEN v_name ELSE NULL END
    )
    ON CONFLICT (order_id, kind) DO NOTHING
    RETURNING id INTO v_id;
  END IF;

  IF jsonb_array_length(v_alloc) > 0 THEN
    INSERT INTO payout_adjustment_applications (adjustment_id, order_id, payout_id, amount)
    SELECT (a->>'adjustment_id')::bigint, p_order_id, v_id, (a->>'amount')::numeric
    FROM jsonb_array_elements(v_alloc) a;
  END IF;

  RETURN v_id;
END;
$fn$;

comment on function public._create_payout(integer, text, integer, numeric) is
  'สร้างรายการจ่ายเงิน (idempotent ต่อ order+kind); seller_payout หักยอดค้าง payout_adjustments ของร้านก่อน (ภายใน)';

-- ยกเลิกคำสั่งซื้อ: impl ใหม่ 4 พารามิเตอร์ (ของเดิม 3 พารามิเตอร์ถูกแทนที่; wrapper client ด้านล่าง)
drop function if exists public.cancel_order(integer, integer, text);
drop function if exists public.cancel_order(integer, text);

CREATE FUNCTION public.cancel_order(
  p_order_id integer,
  p_actor_user_id integer,
  p_reason text DEFAULT NULL,
  p_cost_bearer text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_actor text;
  v_order public.orders;
  v_reason text;
  v_is_admin boolean;
  v_paid numeric;
  v_seller_id integer;
  v_cost numeric;
  v_pp record;
  v_app record;
BEGIN
  v_actor := public._assert_staff(p_actor_user_id);
  v_reason := COALESCE(NULLIF(btrim(p_reason), ''), 'ยกเลิกโดย ' || v_actor);

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;

  v_is_admin := EXISTS (SELECT 1 FROM users WHERE id = p_actor_user_id AND level = 'admin');
  IF v_order.status IN ('ready_for_pickup', 'unclaimed') THEN
    IF NOT v_is_admin OR v_order.delivery_method IS DISTINCT FROM 'school' THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'เฉพาะแอดมินเท่านั้นที่ยกเลิกคำสั่งซื้อรับที่โรงเรียนซึ่งพร้อมรับหรือค้างรับได้',
        DETAIL = 'ADMIN_REQUIRED';
    END IF;
    -- ผู้ซื้อได้รับสินค้าไปแล้ว (ส่งมอบด้วยรหัสสำเร็จ) ยกเลิกไม่ได้
    IF v_order.handed_over_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'ผู้ซื้อได้รับสินค้าไปแล้ว ไม่สามารถยกเลิกคำสั่งซื้อได้',
        DETAIL = 'INVALID_STATE';
    END IF;
  ELSIF v_order.status NOT IN ('pending_payment', 'paid', 'preparing', 'to_school') THEN
    RAISE EXCEPTION 'ยกเลิกได้เฉพาะคำสั่งซื้อที่ยังไม่ถูกส่งมอบสำเร็จ (รอชำระเงิน/รอร้านยืนยัน/กำลังเตรียม/กำลังส่งมาโรงเรียน)';
  END IF;

  IF v_order.status = 'pending_payment' THEN
    UPDATE orders SET status = 'cancelled', cancel_reason = v_reason WHERE id = p_order_id;
    PERFORM public._restock_order(p_order_id);
    IF v_order.payment_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM orders WHERE payment_id = v_order.payment_id AND status = 'pending_payment') THEN
      UPDATE payments SET status = 'cancelled' WHERE id = v_order.payment_id AND status = 'pending';
    END IF;
  ELSIF v_order.status IN ('ready_for_pickup', 'unclaimed') THEN
    IF v_order.escrow_status = 'held' THEN
      PERFORM public._refund_order(p_order_id, v_reason);
    ELSIF v_order.escrow_status = 'released' THEN
      IF NULLIF(btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001',
          MESSAGE = 'กรุณาระบุเหตุผลในการยกเลิกคำสั่งซื้อที่ร้านได้รับเงินแล้ว',
          DETAIL = 'REASON_REQUIRED';
      END IF;
      IF p_cost_bearer IS NULL OR p_cost_bearer NOT IN ('school', 'shop_clawback') THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001',
          MESSAGE = 'ต้องเลือกผู้รับต้นทุน: school (โรงเรียนรับ) หรือ shop_clawback (หักจากร้าน)',
          DETAIL = 'COST_BEARER_REQUIRED';
      END IF;

      -- ยอดที่ร้านได้รับเงินจริงแล้ว (processing/succeeded/manual_paid); รายการที่ยังไม่โอนจะถูกยกเลิกด้านล่าง
      SELECT COALESCE(SUM(amount), 0) INTO v_paid
      FROM payouts
      WHERE order_id = p_order_id AND kind = 'seller_payout'
        AND status IN ('processing', 'succeeded', 'manual_paid');
      SELECT id INTO v_seller_id FROM users WHERE username = v_order.seller_username;

      -- ยกเลิกรายการจ่ายร้านที่ยังไม่ได้โอน และคืนยอดค้างที่เคยถูกหักจาก payout_adjustments กลับไป
      FOR v_pp IN
        SELECT id FROM payouts
        WHERE order_id = p_order_id AND kind = 'seller_payout'
          AND status IN ('awaiting_account', 'pending', 'failed')
        ORDER BY id
        FOR UPDATE
      LOOP
        FOR v_app IN
          SELECT id, adjustment_id, amount FROM payout_adjustment_applications
          WHERE payout_id = v_pp.id
        LOOP
          UPDATE payout_adjustments
          SET remaining = remaining + v_app.amount, status = 'open', settled_at = NULL
          WHERE id = v_app.adjustment_id;
          DELETE FROM payout_adjustment_applications WHERE id = v_app.id;
        END LOOP;
        UPDATE payouts
        SET status = 'cancelled', last_error = 'ยกเลิก: ออเดอร์ถูกยกเลิกหลังปล่อยเงิน'
        WHERE id = v_pp.id;
      END LOOP;

      PERFORM public._create_payout(p_order_id, 'buyer_refund', v_order.user_id, v_order.total_amount);
      PERFORM public._restock_order(p_order_id);
      UPDATE orders SET status = 'cancelled', cancel_reason = v_reason, escrow_status = 'refunded'
      WHERE id = p_order_id;

      -- school: โรงเรียนรับภาระเท่ากับยอดที่คืนให้ผู้ซื้อจริง; shop_clawback: ยอดที่ร้านได้รับไปแล้ว
      v_cost := CASE WHEN p_cost_bearer = 'school' THEN v_order.total_amount ELSE v_paid END;
      IF v_cost > 0 THEN
        INSERT INTO order_cancel_costs (order_id, cost_bearer, amount, reason, actor_user_id)
        VALUES (p_order_id, p_cost_bearer, v_cost, v_reason, p_actor_user_id);
        IF p_cost_bearer = 'shop_clawback' AND v_seller_id IS NOT NULL THEN
          INSERT INTO payout_adjustments (seller_user_id, order_id, amount, remaining, reason, created_by)
          VALUES (v_seller_id, p_order_id, v_cost, v_cost, v_reason, p_actor_user_id);
        END IF;
      END IF;

      PERFORM app.write_audit(p_actor_user_id, 'admin', 'order.cancel_released', 'order', p_order_id::text,
        jsonb_build_object('cost_bearer', p_cost_bearer, 'amount', COALESCE(v_cost, 0), 'reason', v_reason));
    ELSE
      RAISE EXCEPTION 'ไม่สามารถยกเลิกได้ เนื่องจากสถานะการเงินของคำสั่งซื้อไม่ถูกต้อง';
    END IF;
  ELSIF v_order.escrow_status = 'held' THEN
    PERFORM public._refund_order(p_order_id, v_reason);
  ELSIF v_order.escrow_status IS NULL THEN
    UPDATE orders SET status = 'cancelled', cancel_reason = v_reason WHERE id = p_order_id;
  ELSE
    RAISE EXCEPTION 'ไม่สามารถยกเลิกได้ เนื่องจากเงินถูกจ่ายให้ร้านค้าหรือคืนผู้ซื้อไปแล้ว';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

revoke all on function public.cancel_order(integer, integer, text, text) from public, anon, authenticated;

-- wrapper ของ client: ตัวตนจาก JWT, ต้องเป็นเจ้าหน้าที่/แอดมิน
CREATE FUNCTION public.cancel_order(
  p_order_id integer,
  p_reason text DEFAULT NULL,
  p_cost_bearer text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid integer;
BEGIN
  v_uid := app.require_user();
  PERFORM app.require_staff();
  RETURN public.cancel_order(p_order_id => p_order_id, p_actor_user_id => v_uid,
    p_reason => p_reason, p_cost_bearer => p_cost_bearer);
END;
$fn$;

comment on function public.cancel_order(integer, text, text) is
  'เจ้าหน้าที่/แอดมินยกเลิกคำสั่งซื้อ (ตัวตนจาก JWT); ออเดอร์ที่ร้านได้รับเงินแล้วต้องระบุ p_reason และ p_cost_bearer (school | shop_clawback)';

revoke all on function public.cancel_order(integer, text, text) from public, anon;
grant execute on function public.cancel_order(integer, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 7) รายงานการเงิน: admin_reconciliation(date) เพิ่ม subsidy + admin_subsidy_report
-- ----------------------------------------------------------------------------
create or replace function public.admin_reconciliation(p_date date default null)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_base jsonb;
  v_day date;
  v_sub jsonb;
  v_cost jsonb;
begin
  v_uid := app.require_user();
  perform app.require_admin();
  v_base := public.admin_reconciliation(p_admin_user_id => v_uid, p_date => p_date)::jsonb;
  v_day := coalesce(p_date, (now() at time zone 'Asia/Bangkok')::date);
  v_sub := app.subsidy_summary(v_day, v_day);
  v_cost := (
    select jsonb_build_object(
      'cancel_school_cost_total', coalesce(sum(c.amount) filter (where c.cost_bearer = 'school'
          and (c.created_at at time zone 'Asia/Bangkok')::date = v_day), 0),
      'cancel_school_cost_count', count(*) filter (where c.cost_bearer = 'school'
          and (c.created_at at time zone 'Asia/Bangkok')::date = v_day),
      'shop_clawback_created_total', coalesce(sum(c.amount) filter (where c.cost_bearer = 'shop_clawback'
          and (c.created_at at time zone 'Asia/Bangkok')::date = v_day), 0)
    )
    from public.order_cancel_costs c
  );
  v_cost := v_cost || jsonb_build_object('shop_clawback_outstanding', (
    select coalesce(sum(a.remaining), 0) from public.payout_adjustments a where a.status = 'open'
  ));
  return (v_base || jsonb_build_object(
    'subsidy_total', v_sub->'total',
    'subsidy_by_sponsor', v_sub->'by_sponsor',
    'shop_coupon_total', v_sub->'shop_coupon_total'
  ) || v_cost)::json;
end;
$fn$;

comment on function public.admin_reconciliation(date) is
  'แอดมิน: กระทบยอดรายวัน (ตัวตนจาก JWT) + subsidy_total / subsidy_by_sponsor / shop_coupon_total (ตามวันที่ปล่อยเงินร้าน)';

create or replace function public.admin_subsidy_report(p_from date, p_to date)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)', detail = 'INVALID_RANGE';
  end if;
  return (app.subsidy_summary(p_from, p_to) || jsonb_build_object('from', p_from, 'to', p_to))::json;
end;
$fn$;

comment on function public.admin_subsidy_report(date, date) is
  'แอดมิน: รายงาน subsidy แยกตามผู้สนับสนุน/ประเภท/วัน ในช่วงวันที่ปล่อยเงินร้าน (ไม่เกิน 366 วัน)';

-- ----------------------------------------------------------------------------
-- 8) RPC ผู้ซื้อ: preview_coupon / list_my_coupons
-- ----------------------------------------------------------------------------
create or replace function public.preview_coupon(p_code text, p_items jsonb)
returns json
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_lines jsonb;
  v_coupon public.coupons%ROWTYPE;
  v_q jsonb;
  v_shop_name text;
begin
  -- จำกัดอัตรา: 20 ครั้งต่อนาทีต่อผู้ใช้ (กันการไล่เดารหัสคูปอง); ไม่ใช้ค่า funder/sponsor ในผลลัพธ์ของผู้ซื้อ
  -- (เกินโควตา raise -> ตัวนับถูก rollback แต่ครั้งถัดไปยังได้ผลเกินโควตาเช่นเดิม จึงยังจำกัดจริง)
  if not public.svc_rate_limit_hit('coupon_preview:' || v_uid::text, 60, 20) then
    raise exception using errcode = 'P0001', message = 'ตรวจโค้ดคูปองบ่อยเกินไป กรุณารอสักครู่', detail = 'RATE_LIMITED';
  end if;

  v_lines := app.cart_lines_preview(p_items);

  select * into v_coupon from public.coupons
  where code = upper(btrim(coalesce(p_code, '')));
  if not found then
    return json_build_object('valid', false, 'reason', 'COUPON_INVALID', 'message', 'โค้ดคูปองไม่ถูกต้องหรือหมดอายุแล้ว');
  end if;

  v_q := app.coupon_quote(v_coupon, v_uid, v_lines);
  if not (v_q->>'valid')::boolean then
    return json_build_object('valid', false, 'reason', v_q->>'reason', 'message', v_q->>'message');
  end if;

  select s.shop_name into v_shop_name from public.shops s where s.id = v_coupon.shop_id;
  return json_build_object(
    'valid', true,
    'code', v_coupon.code,
    'shop_name', v_shop_name,
    'eligible_subtotal', (v_q->>'eligible_subtotal')::numeric,
    'discount_total', (v_q->>'discount')::numeric,
    'per_order', (
      select coalesce(jsonb_agg(jsonb_build_object('seller_username', s->>'seller', 'discount', (s->>'share')::numeric)), '[]'::jsonb)
      from jsonb_array_elements(v_q->'shares') s
      where (s->>'share')::numeric > 0
    )
  );
end;
$fn$;

comment on function public.preview_coupon(text, jsonb) is
  'ตรวจโค้ดคูปองกับตะกร้า (ไม่จอง) คืนส่วนลดรายร้าน; คูปองที่ปิด/ซ่อนให้ผลเหมือนไม่มีโค้ด';

create or replace function public.list_my_coupons()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
begin
  -- ผู้ซื้อไม่เห็น funder / sponsor_name (ข้อมูลผู้ออกค่าใช้จ่าย)
  return (
    select coalesce(jsonb_agg((app.coupon_json(c) - 'funder' - 'sponsor_name') order by c.expires_at), '[]'::jsonb)
    from public.coupons c
    where c.owner_user_id = v_uid
      and c.is_active
      and c.voided_at is null
      and c.expires_at > now()
      and app.coupon_status(c) = 'active'
  )::json;
end;
$fn$;

comment on function public.list_my_coupons() is
  'คูปองส่วนตัวของผู้ใช้ที่ยังใช้ได้ (ตัวตนจาก JWT)';

-- ----------------------------------------------------------------------------
-- 9) RPC ผู้ขาย: สร้าง/แสดง/เปิด-ปิดคูปองของร้านตนเอง (funder=shop เท่านั้น ภายในเพดาน)
-- ----------------------------------------------------------------------------
create or replace function public.seller_create_coupon(p_def jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_shop integer;
  v_set public.system_settings%ROWTYPE;
  v_code text;
  v_type text;
  v_val numeric;
  v_maxd numeric;
  v_min numeric;
  v_exp timestamptz;
  v_uses integer;
  v_per integer;
  v_active integer;
  v_row public.coupons%ROWTYPE;
begin
  v_shop := app.current_shop_id();
  if v_shop is null then
    raise exception using errcode = '42501', message = 'ต้องเป็นร้านค้าที่ได้รับอนุมัติก่อนสร้างคูปอง', detail = 'SHOP_NOT_APPROVED';
  end if;

  select * into v_set from public.system_settings where id = 1;
  if not v_set.seller_coupons_enabled then
    raise exception using errcode = 'P0001', message = 'ระบบปิดการสร้างคูปองของผู้ขายชั่วคราว', detail = 'SELLER_COUPONS_DISABLED';
  end if;

  if p_def is null or jsonb_typeof(p_def) <> 'object' then
    raise exception using errcode = 'P0001', message = 'ข้อมูลคูปองไม่ถูกต้อง', detail = 'INVALID_INPUT';
  end if;

  v_code := app.coupon_norm_code(p_def->>'code');
  v_type := coalesce(p_def->>'discount_type', '');
  v_val := nullif(p_def->>'discount_value', '')::numeric;
  if v_val is null or v_val <= 0 then
    raise exception using errcode = 'P0001', message = 'ส่วนลดต้องมากกว่า 0', detail = 'INVALID_INPUT';
  end if;

  if v_type = 'amount' then
    if v_val > v_set.seller_coupon_max_amount then
      raise exception using errcode = 'P0001', message = format('ส่วนลดเกินเพดาน ฿%s', v_set.seller_coupon_max_amount), detail = 'SELLER_COUPON_LIMIT';
    end if;
    v_maxd := null;
  elsif v_type = 'percent' then
    if v_val > v_set.seller_coupon_max_percent or v_val > 100 then
      raise exception using errcode = 'P0001', message = format('ส่วนลดเปอร์เซ็นต์เกินเพดาน %s%%', v_set.seller_coupon_max_percent), detail = 'SELLER_COUPON_LIMIT';
    end if;
    v_maxd := coalesce(nullif(p_def->>'max_discount', '')::numeric, v_set.seller_coupon_max_amount);
    if v_maxd <= 0 or v_maxd > v_set.seller_coupon_max_amount then
      raise exception using errcode = 'P0001', message = format('ส่วนลดสูงสุดต้องไม่เกิน ฿%s', v_set.seller_coupon_max_amount), detail = 'SELLER_COUPON_LIMIT';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'ประเภทส่วนลดไม่ถูกต้อง', detail = 'INVALID_INPUT';
  end if;

  v_min := coalesce(nullif(p_def->>'min_order_amount', '')::numeric, 0);
  if v_min < 0 then
    raise exception using errcode = 'P0001', message = 'ยอดขั้นต่ำต้องไม่ติดลบ', detail = 'INVALID_INPUT';
  end if;

  v_exp := nullif(p_def->>'expires_at', '')::timestamptz;
  if v_exp is null or v_exp <= now() or v_exp > now() + interval '60 days' then
    raise exception using errcode = 'P0001', message = 'วันหมดอายุต้องอยู่ภายใน 60 วันนับจากวันนี้', detail = 'EXPIRY_INVALID';
  end if;

  v_uses := coalesce(nullif(p_def->>'max_uses_total', '')::integer, 100);
  if v_uses < 1 or v_uses > 500 then
    raise exception using errcode = 'P0001', message = 'จำนวนครั้งที่ใช้ได้ทั้งหมดต้องอยู่ระหว่าง 1 ถึง 500', detail = 'INVALID_INPUT';
  end if;

  v_per := coalesce(nullif(p_def->>'max_uses_per_user', '')::integer, 1);
  if v_per < 1 or v_per > 5 then
    raise exception using errcode = 'P0001', message = 'จำนวนครั้งต่อผู้ใช้ต้องอยู่ระหว่าง 1 ถึง 5', detail = 'INVALID_INPUT';
  end if;

  -- ล็อกแถวร้านเพื่อไม่ให้สร้างเกินเพดาน active แบบขนาน
  perform 1 from public.shops where id = v_shop for update;
  select count(*) into v_active from public.coupons
  where shop_id = v_shop and funder = 'shop' and is_active
    and voided_at is null and expires_at > now();
  if v_active >= v_set.seller_coupon_max_active then
    raise exception using errcode = 'P0001',
      message = format('ร้านนี้มีคูปองที่ใช้งานอยู่ครบ %s ใบแล้ว', v_set.seller_coupon_max_active),
      detail = 'SELLER_COUPON_LIMIT';
  end if;

  perform app.coupon_assert_code_free(v_code);

  insert into public.coupons (
    code, funder, scope, shop_id, discount_type, discount_value, max_discount, min_order_amount,
    starts_at, expires_at, max_uses_total, max_uses_per_user, is_active, created_by, created_by_role, note
  ) values (
    v_code, 'shop', 'shop', v_shop, v_type, v_val, v_maxd, v_min,
    now(), v_exp, v_uses, v_per, true, v_uid, 'seller', left(nullif(btrim(p_def->>'note'), ''), 200)
  )
  returning * into v_row;

  perform app.write_audit(v_uid, 'user', 'coupon.create', 'coupon', v_row.id::text,
    jsonb_build_object('funder', 'shop', 'shop_id', v_shop, 'code', v_code));

  return app.coupon_json(v_row)::json;
end;
$fn$;

comment on function public.seller_create_coupon(jsonb) is
  'ผู้ขาย: สร้างคูปองลดราคาของร้านตนเอง (funder=shop) ภายในเพดาน system_settings';

create or replace function public.seller_list_coupons()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_shop integer := app.current_shop_id();
begin
  if v_shop is null then
    raise exception using errcode = '42501', message = 'ต้องเป็นร้านค้าที่ได้รับอนุมัติ', detail = 'SHOP_NOT_APPROVED';
  end if;
  return (
    select coalesce(jsonb_agg(app.coupon_json(c) order by c.created_at desc), '[]'::jsonb)
    from public.coupons c
    where c.shop_id = v_shop and c.funder = 'shop'
  )::json;
end;
$fn$;

comment on function public.seller_list_coupons() is
  'ผู้ขาย: คูปองทั้งหมดของร้านตนเอง';

create or replace function public.seller_set_coupon_active(p_coupon_id uuid, p_active boolean)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_shop integer := app.current_shop_id();
  v_set public.system_settings%ROWTYPE;
  v_row public.coupons%ROWTYPE;
  v_active integer;
begin
  if v_shop is null then
    raise exception using errcode = '42501', message = 'ต้องเป็นร้านค้าที่ได้รับอนุมัติ', detail = 'SHOP_NOT_APPROVED';
  end if;
  perform 1 from public.shops where id = v_shop for update;

  select * into v_row from public.coupons
  where id = p_coupon_id and shop_id = v_shop and funder = 'shop'
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'ไม่พบคูปองของร้านนี้', detail = 'COUPON_NOT_FOUND';
  end if;
  if v_row.voided_at is not null or v_row.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'คูปองนี้หมดอายุหรือถูกยกเลิกแล้ว', detail = 'COUPON_CLOSED';
  end if;

  if p_active and not v_row.is_active then
    select * into v_set from public.system_settings where id = 1;
    if not v_set.seller_coupons_enabled then
      raise exception using errcode = 'P0001', message = 'ระบบปิดการใช้คูปองของผู้ขายชั่วคราว', detail = 'SELLER_COUPONS_DISABLED';
    end if;
    select count(*) into v_active from public.coupons
    where shop_id = v_shop and funder = 'shop' and is_active and voided_at is null and expires_at > now();
    if v_active >= v_set.seller_coupon_max_active then
      raise exception using errcode = 'P0001',
        message = format('ร้านนี้มีคูปองที่ใช้งานอยู่ครบ %s ใบแล้ว', v_set.seller_coupon_max_active),
        detail = 'SELLER_COUPON_LIMIT';
    end if;
  end if;

  update public.coupons set is_active = coalesce(p_active, false)
  where id = p_coupon_id
  returning * into v_row;

  return app.coupon_json(v_row)::json;
end;
$fn$;

comment on function public.seller_set_coupon_active(uuid, boolean) is
  'ผู้ขาย: เปิด/ปิดคูปองของร้านตนเอง (เปิดใหม่ต้องไม่เกินเพดานและสวิตช์เปิดอยู่)';

-- ----------------------------------------------------------------------------
-- 10) RPC แอดมิน: สร้าง/เปิดปิด/ยกเลิก/แสดงรายการคูปอง
-- ----------------------------------------------------------------------------
create or replace function public.admin_create_coupon(p_def jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_row public.coupons%ROWTYPE;
  v_funder text;
  v_code text;
  v_type text;
  v_val numeric;
  v_maxd numeric := null;
  v_min numeric;
  v_exp timestamptz;
  v_uses integer;
  v_per integer;
  v_owner integer := null;
  v_shop integer := null;
  v_budget numeric := null;
  v_sponsor text := null;
  v_active boolean;
  v_scope text;
  v_username text;
begin
  perform app.require_admin();

  if p_def is null or jsonb_typeof(p_def) <> 'object' then
    raise exception using errcode = 'P0001', message = 'ข้อมูลคูปองไม่ถูกต้อง', detail = 'INVALID_INPUT';
  end if;

  v_funder := coalesce(p_def->>'funder', '');
  if v_funder not in ('shop', 'school') then
    raise exception using errcode = 'P0001', message = 'ผู้ออกค่าใช้จ่ายต้องเป็น shop หรือ school', detail = 'INVALID_INPUT';
  end if;
  v_code := app.coupon_norm_code(p_def->>'code');

  v_type := coalesce(p_def->>'discount_type', '');
  v_val := nullif(p_def->>'discount_value', '')::numeric;
  if v_val is null or v_val <= 0 then
    raise exception using errcode = 'P0001', message = 'ส่วนลดต้องมากกว่า 0', detail = 'INVALID_INPUT';
  end if;
  if v_type = 'amount' then
    null;
  elsif v_type = 'percent' then
    if v_val > 100 then
      raise exception using errcode = 'P0001', message = 'ส่วนลดเปอร์เซ็นต์ต้องไม่เกิน 100', detail = 'INVALID_INPUT';
    end if;
    v_maxd := nullif(p_def->>'max_discount', '')::numeric;
    if v_maxd is not null and v_maxd <= 0 then
      raise exception using errcode = 'P0001', message = 'ส่วนลดสูงสุดต้องมากกว่า 0', detail = 'INVALID_INPUT';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'ประเภทส่วนลดไม่ถูกต้อง', detail = 'INVALID_INPUT';
  end if;

  v_min := coalesce(nullif(p_def->>'min_order_amount', '')::numeric, 0);
  if v_min < 0 then
    raise exception using errcode = 'P0001', message = 'ยอดขั้นต่ำต้องไม่ติดลบ', detail = 'INVALID_INPUT';
  end if;

  v_exp := nullif(p_def->>'expires_at', '')::timestamptz;
  if v_exp is null or v_exp <= now() or v_exp > now() + interval '365 days' then
    raise exception using errcode = 'P0001', message = 'วันหมดอายุต้องอยู่ภายใน 365 วันนับจากวันนี้', detail = 'EXPIRY_INVALID';
  end if;

  v_uses := nullif(p_def->>'max_uses_total', '')::integer;
  if v_uses is not null and v_uses < 1 then
    raise exception using errcode = 'P0001', message = 'จำนวนครั้งที่ใช้ได้ต้องมากกว่า 0', detail = 'INVALID_INPUT';
  end if;

  v_per := coalesce(nullif(p_def->>'max_uses_per_user', '')::integer, 1);
  if v_per < 1 or v_per > 10 then
    raise exception using errcode = 'P0001', message = 'จำนวนครั้งต่อผู้ใช้ต้องอยู่ระหว่าง 1 ถึง 10', detail = 'INVALID_INPUT';
  end if;

  v_username := nullif(btrim(p_def->>'owner_username'), '');
  if v_username is not null then
    select id into v_owner from public.users where username = v_username;
    if not found then
      raise exception using errcode = 'P0002', message = 'ไม่พบผู้ใช้ที่ระบุ', detail = 'USER_NOT_FOUND';
    end if;
  end if;

  if v_funder = 'shop' then
    v_shop := nullif(p_def->>'shop_id', '')::integer;
    if v_shop is null or not exists (select 1 from public.shops where id = v_shop) then
      raise exception using errcode = 'P0002', message = 'ไม่พบร้านค้าที่ระบุ', detail = 'SHOP_NOT_FOUND';
    end if;
    v_scope := 'shop';
    v_active := true;
  else
    v_budget := nullif(p_def->>'budget_amount', '')::numeric;
    if v_budget is null or v_budget <= 0 then
      raise exception using errcode = 'P0001', message = 'คูปองโรงเรียนต้องระบุงบประมาณรวม (มากกว่า 0)', detail = 'BUDGET_REQUIRED';
    end if;
    v_sponsor := left(nullif(btrim(p_def->>'sponsor_name'), ''), 80);
    v_scope := null;
    v_active := false; -- ค่าเริ่มต้น: ปิดและซ่อน จนกว่าแอดมินเปิดและเลือกขอบเขต
  end if;

  perform app.coupon_assert_code_free(v_code);

  insert into public.coupons (
    code, funder, scope, shop_id, sponsor_name, discount_type, discount_value, max_discount,
    min_order_amount, starts_at, expires_at, max_uses_total, max_uses_per_user,
    budget_amount, owner_user_id, is_active, created_by, created_by_role, note
  ) values (
    v_code, v_funder, v_scope, v_shop, v_sponsor, v_type, v_val, v_maxd,
    v_min, now(), v_exp, v_uses, v_per,
    v_budget, v_owner, v_active, v_uid, 'admin', left(nullif(btrim(p_def->>'note'), ''), 200)
  )
  returning * into v_row;

  perform app.write_audit(v_uid, 'admin', 'coupon.create', 'coupon', v_row.id::text,
    jsonb_build_object('funder', v_funder, 'code', v_code, 'shop_id', v_shop, 'budget', v_budget));

  return app.coupon_json(v_row)::json;
end;
$fn$;

comment on function public.admin_create_coupon(jsonb) is
  'แอดมิน: สร้างคูปอง (shop: หักจากร้าน / school: งบรวม ค่าเริ่มต้นปิดและซ่อน)';

create or replace function public.admin_set_coupon_enabled(
  p_coupon_id uuid,
  p_enabled boolean,
  p_scope text default null,
  p_product_ids integer[] default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_row public.coupons%ROWTYPE;
  v_ids integer[];
begin
  perform app.require_admin();

  select * into v_row from public.coupons where id = p_coupon_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'ไม่พบคูปองนี้', detail = 'COUPON_NOT_FOUND';
  end if;
  if v_row.voided_at is not null then
    raise exception using errcode = 'P0001', message = 'คูปองนี้ถูกยกเลิกแล้ว', detail = 'COUPON_CLOSED';
  end if;

  if v_row.funder = 'shop' then
    update public.coupons set is_active = coalesce(p_enabled, false)
    where id = p_coupon_id returning * into v_row;
    perform app.write_audit(v_uid, 'admin', 'coupon.toggle', 'coupon', p_coupon_id::text,
      jsonb_build_object('enabled', p_enabled));
    return app.coupon_json(v_row)::json;
  end if;

  -- school: ปิดได้ตลอด (ซ่อนทันที); เปิดต้องเลือกขอบเขต และยังไม่หมดอายุ
  if not coalesce(p_enabled, false) then
    update public.coupons set is_active = false where id = p_coupon_id returning * into v_row;
  else
    if p_scope is null or p_scope not in ('all_shops', 'products') then
      raise exception using errcode = 'P0001', message = 'ต้องเลือกขอบเขตคูปอง: ทุกร้าน หรือเฉพาะสินค้าที่ระบุ', detail = 'SCOPE_REQUIRED';
    end if;
    if v_row.expires_at <= now() then
      raise exception using errcode = 'P0001', message = 'คูปองนี้หมดอายุแล้ว', detail = 'COUPON_CLOSED';
    end if;
    if v_row.budget_used >= v_row.budget_amount then
      raise exception using errcode = 'P0001', message = 'งบประมาณของคูปองนี้หมดแล้ว', detail = 'COUPON_BUDGET_EXHAUSTED';
    end if;

    delete from public.coupon_products where coupon_id = p_coupon_id;
    if p_scope = 'products' then
      select coalesce(array_agg(distinct x order by x), array[]::integer[]) into v_ids
      from unnest(coalesce(p_product_ids, array[]::integer[])) x;
      if coalesce(array_length(v_ids, 1), 0) = 0 then
        raise exception using errcode = 'P0001', message = 'ต้องระบุสินค้าที่คูปองใช้ได้อย่างน้อย 1 รายการ', detail = 'PRODUCTS_REQUIRED';
      end if;
      if (select count(*) from public.products where id = any(v_ids)) <> array_length(v_ids, 1) then
        raise exception using errcode = 'P0002', message = 'พบรหัสสินค้าที่ไม่มีในระบบ', detail = 'PRODUCT_NOT_FOUND';
      end if;
      insert into public.coupon_products (coupon_id, product_id)
      select p_coupon_id, x from unnest(v_ids) x;
    end if;

    update public.coupons set is_active = true, scope = p_scope
    where id = p_coupon_id returning * into v_row;
  end if;

  perform app.write_audit(v_uid, 'admin', 'coupon.toggle', 'coupon', p_coupon_id::text,
    jsonb_build_object('enabled', p_enabled, 'scope', p_scope, 'product_ids', p_product_ids));

  return app.coupon_json(v_row)::json;
end;
$fn$;

comment on function public.admin_set_coupon_enabled(uuid, boolean, text, integer[]) is
  'แอดมิน: เปิด/ปิดคูปอง; คูปองโรงเรียนต้องเลือกขอบเขต (all_shops | products + รายการสินค้า)';

create or replace function public.admin_void_coupon(p_coupon_id uuid, p_reason text)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_row public.coupons%ROWTYPE;
  v_reason text := left(nullif(btrim(p_reason), ''), 200);
begin
  perform app.require_admin();
  if v_reason is null then
    raise exception using errcode = 'P0001', message = 'กรุณาระบุเหตุผลในการยกเลิกคูปอง', detail = 'REASON_REQUIRED';
  end if;

  update public.coupons
  set voided_at = coalesce(voided_at, now()),
      void_reason = coalesce(void_reason, v_reason),
      is_active = false
  where id = p_coupon_id
  returning * into v_row;
  if not found then
    raise exception using errcode = 'P0002', message = 'ไม่พบคูปองนี้', detail = 'COUPON_NOT_FOUND';
  end if;

  perform app.write_audit(v_uid, 'admin', 'coupon.void', 'coupon', p_coupon_id::text,
    jsonb_build_object('reason', v_reason));

  return app.coupon_json(v_row)::json;
end;
$fn$;

comment on function public.admin_void_coupon(uuid, text) is
  'แอดมิน: ยกเลิกคูปองทุกใบ (การจองที่ค้างยังดำเนินการตามสถานะ payment)';

create or replace function public.admin_list_coupons(
  p_status text default null,
  p_funder text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_row public.coupons%ROWTYPE;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_n integer := 0;
begin
  perform app.require_admin();

  select count(*) into v_total
  from public.coupons c
  where (p_funder is null or c.funder = p_funder)
    and (p_search is null or c.code like '%' || upper(btrim(p_search)) || '%'
         or coalesce(c.sponsor_name, '') like '%' || btrim(p_search) || '%')
    and (p_status is null or app.coupon_status(c) = p_status);

  for v_row in
    select c.* from public.coupons c
    where (p_funder is null or c.funder = p_funder)
      and (p_search is null or c.code like '%' || upper(btrim(p_search)) || '%'
           or coalesce(c.sponsor_name, '') like '%' || btrim(p_search) || '%')
      and (p_status is null or app.coupon_status(c) = p_status)
    order by c.created_at desc, c.id
    limit v_limit offset v_offset
  loop
    v_items := v_items || jsonb_build_array(app.coupon_json(v_row));
    v_n := v_n + 1;
  end loop;

  return json_build_object('total', v_total, 'count', v_n, 'coupons', v_items);
end;
$fn$;

comment on function public.admin_list_coupons(text, text, text, integer, integer) is
  'แอดมิน: รายการคูปองพร้อมสถานะ/งบคงเหลือ (กรอง status/funder/ค้นหา; แบ่งหน้า)';

-- ----------------------------------------------------------------------------
-- 10b) ยอดหักร้าน / ต้นทุนการยกเลิก: RPC ผู้ขาย และแอดมิน
-- ----------------------------------------------------------------------------
create or replace function public.seller_list_payout_adjustments()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', a.id, 'order_id', a.order_id, 'amount', a.amount, 'remaining', a.remaining,
             'status', a.status, 'reason', a.reason, 'created_at', a.created_at, 'settled_at', a.settled_at
           ) order by a.created_at desc, a.id desc), '[]'::jsonb)
    from public.payout_adjustments a
    where a.seller_user_id = v_uid
  )::json;
end;
$fn$;

comment on function public.seller_list_payout_adjustments() is
  'ผู้ขาย: รายการยอดที่ถูกหักจากการจ่ายเงินของร้านตนเอง (ค้างและที่หักแล้ว)';

create or replace function public.admin_list_payout_adjustments(
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_total integer;
  v_items jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform app.require_admin();

  select count(*) into v_total from public.payout_adjustments a
  where p_status is null or a.status = p_status;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into v_items
  from (
    select a.id, a.order_id, a.amount, a.remaining, a.status, a.reason, a.created_at, a.settled_at,
           u.username as seller_username
    from public.payout_adjustments a
    join public.users u on u.id = a.seller_user_id
    where p_status is null or a.status = p_status
    order by a.created_at desc, a.id desc
    limit v_limit offset v_offset
  ) x;

  return json_build_object('total', v_total, 'items', v_items);
end;
$fn$;

comment on function public.admin_list_payout_adjustments(text, integer, integer) is
  'แอดมิน: รายการยอดหักจากร้าน (กรองสถานะ open/settled; แบ่งหน้า)';

-- ----------------------------------------------------------------------------
-- 10c) get_public_settings — เพิ่มเพดานคูปองผู้ขาย (สำเนาจาก BE-1 + seller_coupons)
-- ----------------------------------------------------------------------------
create or replace function public.get_public_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s record;
  v_legal jsonb := null;
begin
  select * into s from public.system_settings where id = 1;

  if to_regprocedure('app.current_legal_versions()') is not null then
    execute 'select app.current_legal_versions()' into v_legal;
  end if;

  return jsonb_build_object(
    'is_maintenance_mode', s.is_maintenance_mode,
    'allow_new_registrations', s.allow_new_registrations,
    'allow_customer_reviews', s.allow_customer_reviews,
    'enable_cod', s.enable_cod,
    'image_limit', jsonb_build_object(
      'enabled', true,
      'max_kb', s.product_image_max_kb,
      'max_dimension', s.product_image_max_dimension,
      'jpeg_quality', 80
    ),
    'refund_window_hours', s.refund_window_hours,
    'ai_chat_enabled', s.ai_chat_enabled,
    'orders_paused', s.orders_paused,
    'orders_paused_message', s.orders_paused_message,
    'coupon_valid_days', s.coupon_valid_days,
    'seller_coupons', jsonb_build_object(
      'enabled', s.seller_coupons_enabled,
      'max_amount', s.seller_coupon_max_amount,
      'max_percent', s.seller_coupon_max_percent,
      'max_active', s.seller_coupon_max_active
    ),
    'version', jsonb_build_object(
      'latest', s.latest_version,
      'min_supported', s.min_supported_version,
      'store_url', s.android_store_url,
      'message', s.update_message
    ),
    'fulfillment', jsonb_build_object(
      'pickup_enabled', s.school_delivery_enabled,
      'school_delivery_enabled', s.school_delivery_enabled,
      'shipping_enabled', true,
      'pickup_location', s.pickup_location_text,
      'order_cutoff_time', left(s.order_cutoff_time::text, 5),
      'pickup_start_time', left(s.pickup_start_time::text, 5),
      'pickup_deadline_time', left(s.pickup_deadline_time::text, 5),
      'pickup_reminder_minutes', s.pickup_reminder_minutes,
      'pickup_max_advance_days', s.pickup_max_advance_days,
      'daily_order_cap', s.daily_order_cap,
      'weekends_closed', s.weekends_closed,
      'school_auto_close_days', coalesce(s.school_auto_close_days, 3)
    ),
    'legal', coalesce(v_legal, jsonb_build_object('terms', null, 'privacy', null, 'seller_mou', null))
  );
end;
$$;

comment on function public.get_public_settings() is 'ค่าตั้งระบบที่ปลอดภัยสำหรับ client (anon ได้) — ไม่มีข้อมูลลับ (รวมเพดานคูปองผู้ขาย)';

-- ----------------------------------------------------------------------------
-- 11) ลงทะเบียน RPC ที่ client เรียกได้ (registry ของ BE-0)
-- ----------------------------------------------------------------------------
select app.register_client_rpc('public.create_order(jsonb,text,text,text,text)', p_anon_ok => false,
  p_supersedes => 'public.create_order(jsonb,text,text,text)');
select app.register_client_rpc('public.preview_coupon(text,jsonb)', p_anon_ok => false);
select app.register_client_rpc('public.list_my_coupons()', p_anon_ok => false);
select app.register_client_rpc('public.seller_create_coupon(jsonb)', p_anon_ok => false);
select app.register_client_rpc('public.seller_list_coupons()', p_anon_ok => false);
select app.register_client_rpc('public.seller_set_coupon_active(uuid,boolean)', p_anon_ok => false);
select app.register_client_rpc('public.admin_create_coupon(jsonb)', p_anon_ok => false);
select app.register_client_rpc('public.admin_list_coupons(text,text,text,integer,integer)', p_anon_ok => false);
select app.register_client_rpc('public.admin_set_coupon_enabled(uuid,boolean,text,integer[])', p_anon_ok => false);
select app.register_client_rpc('public.admin_void_coupon(uuid,text)', p_anon_ok => false);
select app.register_client_rpc('public.admin_subsidy_report(date,date)', p_anon_ok => false);
select app.register_client_rpc('public.cancel_order(integer,text,text)', p_anon_ok => false,
  p_supersedes => 'public.cancel_order(integer,text)');
select app.register_client_rpc('public.seller_list_payout_adjustments()', p_anon_ok => false);
select app.register_client_rpc('public.admin_list_payout_adjustments(text,integer,integer)', p_anon_ok => false);

-- ----------------------------------------------------------------------------
-- 12) สิทธิ์ของฟังก์ชันใหม่ (ปิดทั้งหมดก่อน แล้วเปิดให้ authenticated เฉพาะ RPC ของ client)
-- ----------------------------------------------------------------------------
revoke all on function app.coupon_norm_code(text) from public, anon, authenticated;
revoke all on function app.coupon_assert_code_free(text) from public, anon, authenticated;
revoke all on function app.coupon_status(public.coupons) from public, anon, authenticated;
revoke all on function app.coupon_json(public.coupons) from public, anon, authenticated;
revoke all on function app.coupon_eligible_lines(public.coupons, jsonb) from public, anon, authenticated;
revoke all on function app.coupon_fail(text, text) from public, anon, authenticated;
revoke all on function app.coupon_quote(public.coupons, integer, jsonb) from public, anon, authenticated;
revoke all on function app.cart_lines_preview(jsonb) from public, anon, authenticated;
revoke all on function app.subsidy_summary(date, date) from public, anon, authenticated;
revoke all on function app.on_payment_coupon_state() from public, anon, authenticated;

revoke all on function public.preview_coupon(text, jsonb) from public, anon;
revoke all on function public.list_my_coupons() from public, anon;
revoke all on function public.seller_create_coupon(jsonb) from public, anon;
revoke all on function public.seller_list_coupons() from public, anon;
revoke all on function public.seller_set_coupon_active(uuid, boolean) from public, anon;
revoke all on function public.admin_create_coupon(jsonb) from public, anon;
revoke all on function public.admin_list_coupons(text, text, text, integer, integer) from public, anon;
revoke all on function public.admin_set_coupon_enabled(uuid, boolean, text, integer[]) from public, anon;
revoke all on function public.admin_void_coupon(uuid, text) from public, anon;
revoke all on function public.admin_subsidy_report(date, date) from public, anon;

grant execute on function public.preview_coupon(text, jsonb) to authenticated;
grant execute on function public.list_my_coupons() to authenticated;
grant execute on function public.seller_create_coupon(jsonb) to authenticated;
grant execute on function public.seller_list_coupons() to authenticated;
grant execute on function public.seller_set_coupon_active(uuid, boolean) to authenticated;
grant execute on function public.admin_create_coupon(jsonb) to authenticated;
grant execute on function public.admin_list_coupons(text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_set_coupon_enabled(uuid, boolean, text, integer[]) to authenticated;
grant execute on function public.admin_void_coupon(uuid, text) to authenticated;
grant execute on function public.admin_subsidy_report(date, date) to authenticated;
revoke all on function public.seller_list_payout_adjustments() from public, anon;
grant execute on function public.seller_list_payout_adjustments() to authenticated;
revoke all on function public.admin_list_payout_adjustments(text, integer, integer) from public, anon;
grant execute on function public.admin_list_payout_adjustments(text, integer, integer) to authenticated;

commit;

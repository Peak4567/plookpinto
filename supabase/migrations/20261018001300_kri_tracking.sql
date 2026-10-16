-- ============================================================================
-- Migration: 20261018001300_kri_tracking.sql  (BE-13 · KRI + ติดตามพัสดุ (แสดงผลอย่างเดียว))
-- วันที่: 2026-10-18
-- ที่มา: V3 20261013001100_finance_kri.sql (เฉพาะส่วน KRI) + V3 shipment-track (แนวคิดแคช/สิทธิ์)
-- เอกสาร: docs/PORT-V3-PLAN.md §1, §3.10, §5 (BE-13), §8
--
-- เนื้อหา:
--   1) app.kri_period(date, text)                    (internal) วันของกลุ่ม day/week
--   2) public.admin_kri_dashboard(date, date, text)  KRI อย่างเดียว (ไม่รวม reconciliation — ใช้ admin_reconciliation ของ BE-5)
--        - handover  = handed_over_at − buyer_arrived_at (school, เวลาไทยของ handed_over_at, เป้า ≤ 120 วินาที)
--        - unclaimed = คู่ (order, pickup_date) ที่มี unclaimed ÷ คู่ที่มีผลลัพธ์ (handed_over หรือ unclaimed)
--        - QC        = qc_records ผ่าน/ตีกลับ รวมและรายร้าน (เวลาไทยของ recorded_at)
--      ไม่มีข้อมูล = null (ไม่หารศูนย์)
--   3) public.order_tracking_cache (RPC-only)        แคชเหตุการณ์พัสดุต่อออเดอร์ (TTL ที่ Edge ตรวจเอง)
--   4) svc_tracking_cache_get / svc_tracking_cache_put (service_role เท่านั้น)
--   5) public.get_order_tracking_target(integer)     คืนเลขพัสดุให้ผู้ซื้อ/ผู้ขาย/แอดมิน (app.can_view_order)
--        — ไม่เปลี่ยนสถานะ ไม่ปล่อยเงิน (การเปลี่ยนสถานะเป็นของ verify-shipment / mark_order_handed_to_carrier เท่านั้น)
--   6) v_products_with_shop: เพิ่มคอลัมน์ท้ายสุด shop_id (ไม่แตะคอลัมน์เดิม/ลำดับเดิม) — ใช้กับคะแนนร้านหน้าแรก
--
-- ความปลอดภัย: definer + set search_path = '' + schema-qualified ทั้งหมด; RPC ของ client ไม่มีพารามิเตอร์ตัวตน
--   (ใช้ app.require_admin / app.require_user); ตารางใหม่ RPC-only (RLS + revoke ทั้งหมด)
-- เวลา: ทุกการจัดกลุ่มตามวันใช้ Asia/Bangkok
-- Idempotent: ทุกคำสั่งรันซ้ำได้ (create or replace / if not exists / on conflict)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) app.kri_period — วันของกลุ่มรายงาน: day = วันเดิม, week = วันจันทร์ของสัปดาห์
-- ----------------------------------------------------------------------------
create or replace function app.kri_period(p_date date, p_group text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
           when p_group = 'week' then (date_trunc('week', p_date::timestamp))::date
           else p_date
         end;
$$;
comment on function app.kri_period(date, text) is 'คืนวันที่ใช้เป็นคีย์ของกลุ่ม KRI: day = วันเดิม, week = วันจันทร์ของสัปดาห์ (internal)';

revoke all on function app.kri_period(date, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) public.admin_kri_dashboard(p_from, p_to, p_group) — KRI (อ่านอย่างเดียว)
-- ----------------------------------------------------------------------------
create or replace function public.admin_kri_dashboard(
  p_from date,
  p_to date,
  p_group text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_group          text := coalesce(nullif(btrim(p_group), ''), 'day');
  v_step           interval;
  v_start          date;
  v_hand_samples   integer;
  v_hand_avg       integer;
  v_hand_median    integer;
  v_unc            integer;
  v_handled        integer;
  v_qc_acc         bigint;
  v_qc_rej         bigint;
  v_qc_rate        numeric;
  v_by_shop        jsonb;
  v_series         jsonb;
begin
  perform app.require_admin();

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)', detail = 'DATE_INVALID';
  end if;

  if v_group not in ('day', 'week') then
    raise exception using errcode = 'P0001', message = 'รูปแบบการจัดกลุ่มต้องเป็น day หรือ week', detail = 'VALIDATION_ERROR';
  end if;

  v_start := case when v_group = 'week' then (date_trunc('week', p_from::timestamp))::date else p_from end;
  v_step  := case when v_group = 'week' then interval '7 days' else interval '1 day' end;

  -- ---------------------------------------------------------------- handover
  -- เวลาส่งมอบ = handed_over_at − buyer_arrived_at (school เท่านั้น, ทั้งสองค่าต้องมี)
  -- วันที่นับ = วันเวลาไทยของ handed_over_at
  with h as (
    select extract(epoch from (o.handed_over_at - o.buyer_arrived_at))::double precision as secs
      from public.orders o
     where o.delivery_method = 'school'
       and o.buyer_arrived_at is not null
       and o.handed_over_at is not null
       and o.handed_over_at >= o.buyer_arrived_at
       and (o.handed_over_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  )
  select count(*)::integer,
         round(avg(h.secs))::integer,
         round(percentile_cont(0.5) within group (order by h.secs))::integer
    into v_hand_samples, v_hand_avg, v_hand_median
    from h;

  -- ---------------------------------------------------------------- unclaimed
  -- คู่ (order_id, pickup_date) ที่มีผลลัพธ์แล้ว = มี handed_over หรือ unclaimed อย่างน้อยหนึ่งเหตุการณ์
  -- unclaimed = คู่ที่มีเหตุการณ์ unclaimed (ออเดอร์ที่ถูกส่งมอบภายหลังยังนับเป็นไม่มารับของวันนัดนั้น)
  with pr as (
    select pe.order_id, pe.pickup_date,
           bool_or(pe.event = 'unclaimed') as is_unclaimed
      from public.pickup_events pe
     where pe.event in ('handed_over', 'unclaimed')
       and pe.pickup_date between p_from and p_to
     group by pe.order_id, pe.pickup_date
  )
  select (count(*) filter (where pr.is_unclaimed))::integer,
         count(*)::integer
    into v_unc, v_handled
    from pr;

  -- ---------------------------------------------------------------- QC totals
  select coalesce(sum(q.accepted_qty), 0), coalesce(sum(q.rejected_qty), 0)
    into v_qc_acc, v_qc_rej
    from public.qc_records q
   where (q.recorded_at at time zone 'Asia/Bangkok')::date between p_from and p_to;

  v_qc_rate := case
                 when v_qc_acc + v_qc_rej > 0
                   then round(v_qc_rej::numeric / (v_qc_acc + v_qc_rej), 4)
                 else null
               end;

  -- ---------------------------------------------------------------- QC by shop
  select coalesce(jsonb_agg(jsonb_build_object(
           'shop_id', b.shop_id,
           'shop_name', b.shop_name,
           'accepted_qty', b.acc,
           'rejected_qty', b.rej,
           'reject_rate', b.rate,
           'records', b.recs
         ) order by b.rate desc nulls last, b.shop_id nulls last), '[]'::jsonb)
    into v_by_shop
    from (
      select q.shop_id,
             max(s.shop_name) as shop_name,
             sum(q.accepted_qty)::bigint as acc,
             sum(q.rejected_qty)::bigint as rej,
             count(*)::integer as recs,
             case
               when sum(q.accepted_qty + q.rejected_qty) > 0
                 then round(sum(q.rejected_qty)::numeric / sum(q.accepted_qty + q.rejected_qty), 4)
               else null
             end as rate
        from public.qc_records q
        left join public.shops s on s.id = q.shop_id
       where (q.recorded_at at time zone 'Asia/Bangkok')::date between p_from and p_to
       group by q.shop_id
    ) b;

  -- ---------------------------------------------------------------- series
  -- ทุกกลุ่มในช่วง (รวมกลุ่มที่ไม่มีข้อมูล) เพื่อให้กราฟต่อเนื่อง
  with periods as (
    select g::date as period
      from generate_series(v_start::timestamp, p_to::timestamp, v_step) as g
  ),
  hand_src as (
    select app.kri_period((o.handed_over_at at time zone 'Asia/Bangkok')::date, v_group) as period,
           extract(epoch from (o.handed_over_at - o.buyer_arrived_at))::double precision as secs
      from public.orders o
     where o.delivery_method = 'school'
       and o.buyer_arrived_at is not null
       and o.handed_over_at is not null
       and o.handed_over_at >= o.buyer_arrived_at
       and (o.handed_over_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ),
  hand_p as (
    select hs.period,
           count(*)::integer as samples,
           round(avg(hs.secs))::integer as avg_s
      from hand_src hs
     group by hs.period
  ),
  pair_src as (
    select pe.order_id, pe.pickup_date,
           bool_or(pe.event = 'unclaimed') as is_unclaimed
      from public.pickup_events pe
     where pe.event in ('handed_over', 'unclaimed')
       and pe.pickup_date between p_from and p_to
     group by pe.order_id, pe.pickup_date
  ),
  pair_p as (
    select app.kri_period(ps.pickup_date, v_group) as period,
           (count(*) filter (where ps.is_unclaimed))::integer as unc,
           count(*)::integer as handled
      from pair_src ps
     group by app.kri_period(ps.pickup_date, v_group)
  ),
  qc_src as (
    select app.kri_period((q.recorded_at at time zone 'Asia/Bangkok')::date, v_group) as period,
           q.accepted_qty, q.rejected_qty
      from public.qc_records q
     where (q.recorded_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ),
  qc_p as (
    select qs.period,
           sum(qs.accepted_qty)::bigint as acc,
           sum(qs.rejected_qty)::bigint as rej
      from qc_src qs
     group by qs.period
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', to_char(pr.period, 'YYYY-MM-DD'),
           'handover_avg_seconds', hp.avg_s,
           'handover_samples', coalesce(hp.samples, 0),
           'unclaimed', coalesce(pp.unc, 0),
           'handled', coalesce(pp.handled, 0),
           'unclaimed_rate', case when coalesce(pp.handled, 0) > 0
                                  then round(pp.unc::numeric / pp.handled, 4)
                                  else null end,
           'qc_accepted', coalesce(qp.acc, 0),
           'qc_rejected', coalesce(qp.rej, 0),
           'qc_reject_rate', case when coalesce(qp.acc, 0) + coalesce(qp.rej, 0) > 0
                                  then round(qp.rej::numeric / (qp.acc + qp.rej), 4)
                                  else null end
         ) order by pr.period), '[]'::jsonb)
    into v_series
    from periods pr
    left join hand_p hp on hp.period = pr.period
    left join pair_p pp on pp.period = pr.period
    left join qc_p qp on qp.period = pr.period;

  return jsonb_build_object(
    'range', jsonb_build_object(
      'from', to_char(p_from, 'YYYY-MM-DD'),
      'to', to_char(p_to, 'YYYY-MM-DD'),
      'group', v_group
    ),
    'handover', jsonb_build_object(
      'avg_seconds', case when v_hand_samples > 0 then v_hand_avg else null end,
      'median_seconds', case when v_hand_samples > 0 then v_hand_median else null end,
      'samples', coalesce(v_hand_samples, 0),
      'target_seconds', 120,
      'meets_target', case when v_hand_samples > 0 then v_hand_avg <= 120 else null end
    ),
    'unclaimed', jsonb_build_object(
      'unclaimed', coalesce(v_unc, 0),
      'handled', coalesce(v_handled, 0),
      'rate', case when coalesce(v_handled, 0) > 0 then round(v_unc::numeric / v_handled, 4) else null end,
      'target_rate', 0.05,
      -- rate < 0.05  <=>  20 × unclaimed < handled (เปรียบเทียบจำนวนเต็ม ไม่มีการปัดเศษ)
      'meets_target', case when coalesce(v_handled, 0) > 0 then v_unc * 20 < v_handled else null end
    ),
    'qc', jsonb_build_object(
      'accepted_qty', v_qc_acc,
      'rejected_qty', v_qc_rej,
      'reject_rate', v_qc_rate,
      'by_shop', v_by_shop
    ),
    'series', v_series
  );
end;
$$;

comment on function public.admin_kri_dashboard(date, date, text) is 'แอดมิน: KRI การรับสินค้าที่โรงเรียน (เวลาส่งมอบ handed_over_at − buyer_arrived_at เป้า ≤120 วินาที, อัตราไม่มารับ เป้า <5%, อัตราตีกลับ QC รวมและรายร้าน) รายรวมและรายกลุ่มวัน/สัปดาห์ (เวลาไทย) — ไม่รวมกระทบยอด (ใช้ admin_reconciliation)';

revoke all on function public.admin_kri_dashboard(date, date, text) from public, anon;
grant execute on function public.admin_kri_dashboard(date, date, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3) public.order_tracking_cache — แคชเหตุการณ์พัสดุต่อออเดอร์ (RPC-only)
--    เขียนได้เฉพาะ service_role ผ่าน svc_tracking_cache_put; ไม่มีสิทธิ์ตารางให้ client
-- ----------------------------------------------------------------------------
create table if not exists public.order_tracking_cache (
  order_id        integer primary key references public.orders(id) on delete cascade,
  tracking_number text not null check (char_length(tracking_number) between 1 and 30),
  carrier         text not null check (char_length(carrier) between 1 and 30),
  status          text not null check (char_length(status) between 1 and 40),
  events          jsonb not null default '[]'::jsonb check (jsonb_typeof(events) = 'array'),
  fetched_at      timestamptz not null default now()
);

comment on table public.order_tracking_cache is 'แคชเหตุการณ์พัสดุไปรษณีย์ต่อออเดอร์ (แสดงผลอย่างเดียว ไม่มีผลต่อสถานะออเดอร์/การปล่อยเงิน) — เข้าถึงผ่าน service_role เท่านั้น';
comment on column public.order_tracking_cache.events is 'เหตุการณ์ล่าสุดไม่เกิน 50 รายการ: [{at, status, description, location}]';

alter table public.order_tracking_cache enable row level security;
revoke all on table public.order_tracking_cache from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4) svc_tracking_cache_get / svc_tracking_cache_put — service_role เท่านั้น
-- ----------------------------------------------------------------------------
create or replace function public.svc_tracking_cache_get(p_order_id integer, p_tracking_number text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'status', c.status,
           'events', c.events,
           'fetched_at', c.fetched_at
         )
    from public.order_tracking_cache c
   where c.order_id = p_order_id
     and c.tracking_number = p_tracking_number;
$$;
comment on function public.svc_tracking_cache_get(integer, text) is 'อ่านแคชเหตุการณ์พัสดุของออเดอร์ (ตรงเลขพัสดุ) คืน null ถ้าไม่มี (service_role only)';

create or replace function public.svc_tracking_cache_put(
  p_order_id integer,
  p_tracking_number text,
  p_carrier text,
  p_status text,
  p_events jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_order_id is null or p_tracking_number is null or p_carrier is null or p_status is null then
    raise exception using errcode = 'P0001', message = 'ข้อมูลแคชพัสดุไม่ครบ', detail = 'VALIDATION_ERROR';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 50 then
    raise exception using errcode = 'P0001', message = 'เหตุการณ์พัสดุไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  insert into public.order_tracking_cache (order_id, tracking_number, carrier, status, events, fetched_at)
  values (p_order_id, p_tracking_number, p_carrier, p_status, p_events, now())
  on conflict (order_id) do update set
    tracking_number = excluded.tracking_number,
    carrier = excluded.carrier,
    status = excluded.status,
    events = excluded.events,
    fetched_at = excluded.fetched_at;
end;
$$;
comment on function public.svc_tracking_cache_put(integer, text, text, text, jsonb) is 'เขียนแคชเหตุการณ์พัสดุของออเดอร์ (upsert; ≤50 รายการ) — service_role only; ไม่แก้ตาราง orders';

revoke all on function public.svc_tracking_cache_get(integer, text) from public, anon, authenticated;
grant execute on function public.svc_tracking_cache_get(integer, text) to service_role;
revoke all on function public.svc_tracking_cache_put(integer, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.svc_tracking_cache_put(integer, text, text, text, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- 5) public.get_order_tracking_target(p_order_id) — ข้อมูลเลขพัสดุสำหรับ Edge track-shipment
--    ผู้ซื้อ / ผู้ขายของออเดอร์ / แอดมิน เท่านั้น (app.can_view_order); ไม่มีเลขพัสดุ = trackable false
--    อ่านอย่างเดียว: ไม่เปลี่ยนสถานะ ไม่ปล่อยเงิน
-- ----------------------------------------------------------------------------
create or replace function public.get_order_tracking_target(p_order_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_o record;
begin
  perform app.require_user();

  if p_order_id is null or p_order_id <= 0 then
    raise exception using errcode = 'P0001', message = 'ข้อมูลไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  -- ไม่มีสิทธิ์เห็น = เหมือนไม่มีออเดอร์ (ไม่รั่วการมีอยู่ของออเดอร์)
  if not app.can_view_order(p_order_id) then
    raise exception using errcode = 'P0001', message = 'ไม่พบคำสั่งซื้อ', detail = 'NOT_FOUND';
  end if;

  select o.id, o.delivery_method, o.status, o.tracking_number, o.carrier
    into v_o
    from public.orders o
   where o.id = p_order_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบคำสั่งซื้อ', detail = 'NOT_FOUND';
  end if;

  if v_o.delivery_method <> 'home' or v_o.tracking_number is null then
    return jsonb_build_object(
      'order_id', v_o.id,
      'delivery_method', v_o.delivery_method,
      'status', v_o.status,
      'trackable', false,
      'tracking_number', null,
      'carrier', null
    );
  end if;

  return jsonb_build_object(
    'order_id', v_o.id,
    'delivery_method', v_o.delivery_method,
    'status', v_o.status,
    'trackable', true,
    'tracking_number', v_o.tracking_number,
    'carrier', v_o.carrier
  );
end;
$$;
comment on function public.get_order_tracking_target(integer) is 'ข้อมูลพัสดุของออเดอร์ home สำหรับแสดงผล (ผู้ซื้อ/ผู้ขาย/แอดมิน) — ไม่คืนเลขพัสดุถ้ายังไม่มี; อ่านอย่างเดียว';

revoke all on function public.get_order_tracking_target(integer) from public, anon;
grant execute on function public.get_order_tracking_target(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) v_products_with_shop: เพิ่ม shop_id เป็นคอลัมน์ท้ายสุด
--    นิยามฐานตาม harness (01b) = ไม่มีตัวกรอง; ถ้า view ถูกคัตโอเวอร์ด้วย cutover แล้ว (มี where)
--    จะข้ามเพื่อไม่ทำให้ตัวกรองหาย — ต้องเพิ่ม s.id as shop_id ใน cutover/rollback ด้วย (ดูรายงาน)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.v_products_with_shop') is null then
    raise notice 'kri_tracking: ข้าม shop_id ของ v_products_with_shop (ไม่พบ view)';
    return;
  end if;

  if position('where' in lower(pg_get_viewdef('public.v_products_with_shop'::regclass, true))) > 0 then
    raise notice 'kri_tracking: ข้าม shop_id ของ v_products_with_shop (view มีตัวกรองจาก cutover แล้ว — ต้องเพิ่มใน cutover file)';
    return;
  end if;

  execute $v$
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
      p.created_at,
      s.id as shop_id
    from public.products p
    left join public.users u on u.username = p.added_by
    left join public.shops s on s.user_id = u.id
  $v$;
  execute 'revoke all on public.v_products_with_shop from anon, authenticated';
  execute 'grant select on public.v_products_with_shop to anon, authenticated';
end;
$$;

-- ----------------------------------------------------------------------------
-- 7) ลงทะเบียน RPC ของ client (registry) — ไม่มีพารามิเตอร์ตัวตน
-- ----------------------------------------------------------------------------
select app.register_client_rpc('public.admin_kri_dashboard(date,date,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.get_order_tracking_target(integer)', p_anon_ok => false, p_supersedes => null);

commit;

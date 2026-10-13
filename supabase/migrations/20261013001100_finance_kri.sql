-- ============================================================================
-- Migration: 20261013001100_finance_kri.sql  (V3 M11, package BE-9 "Finance & KRI")
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md A15, A16, B.12, C.10, F.1):
--   - public.payment_reconciliations  (ตารางกระทบยอดรายวัน, unique ต่อวัน, RLS admin only)
--   - app.kri_period(date, text)      (internal: วันของกลุ่ม day/week เป็น Monday สำหรับ week)
--   - public.admin_get_daily_payments(date)
--   - public.admin_save_reconciliation(date, numeric, text)
--   - public.admin_list_reconciliations(date, date)
--   - public.admin_kri_dashboard(date, date, text)
--
-- กฎเวลา: ทุกการจัดกลุ่มตามวันใช้ Asia/Bangkok ((ts at time zone 'Asia/Bangkok')::date)
-- ไม่ใช้ UTC และไม่ใช้ session timezone
--
-- Dependencies:
--   V2: public.payments (status, purpose, amount, paid_at, confirmed_by, confirmed_slip_id),
--       public.payment_slips (trans_ref), public.orders, public.users,
--       public.refund_requests (refund_method, approved_amount, decided_at)
--   M7: public.orders.arrived_at / picked_up_at / pickup_date / fulfillment_method,
--       public.pickup_events (event, pickup_date, order_id)
--   M10: public.qc_records (accepted_qty, rejected_qty, shop_id, recorded_at), public.shops
--   app.touch_updated_at(), app.audit_row_change(), app.write_audit(), app.is_admin(),
--   app.current_user_id(), app.bkk_today() (M4)
--
-- ความปลอดภัย: definer + set search_path = '' + schema-qualified ทั้งหมด,
-- ทุก RPC ตรวจ app.is_admin() ก่อน (FORBIDDEN), grant execute เฉพาะ authenticated.
--
-- Idempotent: ปลอดภัยที่จะรันซ้ำได้ (create if not exists / create or replace / drop policy/trigger if exists)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.payment_reconciliations — กระทบยอดรายวัน (ระบบ vs ยอดเงินเข้าธนาคารที่แอดมินกรอก)
-- ----------------------------------------------------------------------------
create table if not exists public.payment_reconciliations (
  id            bigint generated always as identity primary key,
  recon_date    date not null unique,
  system_total  numeric(12,2) not null,
  system_count  integer not null check (system_count >= 0),
  bank_total    numeric(12,2) not null check (bank_total >= 0),
  diff          numeric(12,2) not null,
  note          text null check (note is null or char_length(note) <= 1000),
  recorded_by   integer not null references public.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.payment_reconciliations is 'ผลกระทบยอดรายวัน: ยอดระบบ (payments สถานะ paid ตามวันที่ชำระในเวลาไทย) เทียบกับยอดเงินเข้าธนาคารที่แอดมินกรอก; หนึ่งแถวต่อหนึ่งวัน';
comment on column public.payment_reconciliations.recon_date is 'วันที่ตามเวลาประเทศไทยที่กระทบยอด (ไม่ซ้ำกัน)';
comment on column public.payment_reconciliations.system_total is 'ยอดรวม payments สถานะ paid ของวันนั้น ณ เวลาที่บันทึก (snapshot)';
comment on column public.payment_reconciliations.bank_total is 'ยอดเงินเข้าบัญชีธนาคารตาม statement ที่แอดมินกรอก (ยอดเข้าเท่านั้น)';
comment on column public.payment_reconciliations.diff is 'ผลต่าง = bank_total − system_total (คำนวณโดย RPC)';

drop trigger if exists payment_reconciliations_touch_updated_at on public.payment_reconciliations;
create trigger payment_reconciliations_touch_updated_at
  before update on public.payment_reconciliations
  for each row execute function app.touch_updated_at();

drop trigger if exists audit_payment_reconciliations on public.payment_reconciliations;
create trigger audit_payment_reconciliations
  after insert or update on public.payment_reconciliations
  for each row execute function app.audit_row_change();

alter table public.payment_reconciliations enable row level security;

revoke all on public.payment_reconciliations from public, anon, authenticated;
grant select on public.payment_reconciliations to authenticated;

drop policy if exists payment_reconciliations_select_admin on public.payment_reconciliations;
create policy payment_reconciliations_select_admin on public.payment_reconciliations
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 2) app.kri_period — วันของกลุ่มรายงาน: day = วันนั้น, week = วันจันทร์ของสัปดาห์ (ISO)
-- ----------------------------------------------------------------------------
create or replace function app.kri_period(p_date date, p_group text)
returns date
language sql
immutable
security definer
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
-- 3) admin_get_daily_payments(p_date) — รายการชำระเงินของวัน (เวลาไทย) + สรุป + กระทบยอด
-- ----------------------------------------------------------------------------
create or replace function public.admin_get_daily_payments(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total          numeric;
  v_count          integer;
  v_order_total    numeric;
  v_order_count    integer;
  v_topup_total    numeric;
  v_topup_count    integer;
  v_manual_refund  numeric;
  v_payments       jsonb;
  v_recon          jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_date is null or p_date > app.bkk_today() then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่ไม่ถูกต้อง (ต้องไม่เป็นวันในอนาคต)';
  end if;

  -- ยอดรวมและแยกตามประเภท (purpose) ของวันนั้นตามเวลาไทย
  select
    coalesce(sum(p.amount), 0),
    count(*)::integer,
    coalesce(sum(p.amount) filter (where p.purpose = 'order'), 0),
    (count(*) filter (where p.purpose = 'order'))::integer,
    coalesce(sum(p.amount) filter (where p.purpose = 'wallet_topup'), 0),
    (count(*) filter (where p.purpose = 'wallet_topup'))::integer
  into v_total, v_count, v_order_total, v_order_count, v_topup_total, v_topup_count
  from public.payments p
  where p.status = 'paid'
    and (p.paid_at at time zone 'Asia/Bangkok')::date = p_date;

  -- คืนเงินแบบโอนเอง (ข้อมูลประกอบเท่านั้น ไม่รวมในยอดระบบ)
  select coalesce(sum(r.approved_amount), 0)
    into v_manual_refund
    from public.refund_requests r
   where r.status = 'approved'
     and r.refund_method = 'manual_transfer'
     and r.decided_at is not null
     and (r.decided_at at time zone 'Asia/Bangkok')::date = p_date;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'purpose', p.purpose,
           'order_id', p.order_id,
           'order_no', o.order_no,
           'user', jsonb_build_object('id', u.id, 'username', u.username),
           'amount', p.amount,
           'paid_at', p.paid_at,
           'confirmed_by', p.confirmed_by,
           'slip_trans_ref', s.trans_ref
         ) order by p.paid_at, p.id), '[]'::jsonb)
    into v_payments
    from public.payments p
    join public.users u on u.id = p.user_id
    left join public.orders o on o.id = p.order_id
    left join public.payment_slips s on s.id = p.confirmed_slip_id
   where p.status = 'paid'
     and (p.paid_at at time zone 'Asia/Bangkok')::date = p_date;

  select jsonb_build_object(
           'id', r.id,
           'bank_total', r.bank_total,
           'system_total', r.system_total,
           'system_count', r.system_count,
           'diff', r.diff,
           'note', r.note,
           'recorded_by_username', ru.username,
           'updated_at', r.updated_at
         )
    into v_recon
    from public.payment_reconciliations r
    join public.users ru on ru.id = r.recorded_by
   where r.recon_date = p_date;

  return jsonb_build_object(
    'date', to_char(p_date, 'YYYY-MM-DD'),
    'system_total', v_total,
    'system_count', v_count,
    'by_purpose', jsonb_build_object(
      'order', jsonb_build_object('total', v_order_total, 'count', v_order_count),
      'wallet_topup', jsonb_build_object('total', v_topup_total, 'count', v_topup_count)
    ),
    'manual_refund_total', v_manual_refund,
    'payments', v_payments,
    'reconciliation', v_recon
  );
end;
$$;
comment on function public.admin_get_daily_payments(date) is 'แอดมิน: รายการชำระเงิน (PromptPay ออเดอร์ + เติมเงิน) ที่สถานะ paid ของวันนั้นตามเวลาไทย พร้อมยอดรวม ยอดคืนเงินแบบโอนเอง และผลกระทบยอดของวัน';

revoke all on function public.admin_get_daily_payments(date) from public, anon;
grant execute on function public.admin_get_daily_payments(date) to authenticated;

-- ----------------------------------------------------------------------------
-- 4) admin_save_reconciliation(p_date, p_bank_total, p_note) — บันทึก/อัปเดตกระทบยอดของวัน
-- ----------------------------------------------------------------------------
create or replace function public.admin_save_reconciliation(
  p_date date,
  p_bank_total numeric,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     integer;
  v_note    text := nullif(btrim(p_note), '');
  v_bank    numeric(12,2);
  v_total   numeric(12,2);
  v_count   integer;
  v_diff    numeric(12,2);
  v_id      bigint;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  v_uid := app.current_user_id();

  if p_date is null or p_date > app.bkk_today() then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่ไม่ถูกต้อง (ต้องไม่เป็นวันในอนาคต)';
  end if;

  if p_bank_total is null or p_bank_total < 0 or p_bank_total > 100000000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ยอดเงินในธนาคารต้องอยู่ระหว่าง 0 ถึง 100,000,000 บาท';
  end if;

  if v_note is not null and char_length(v_note) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุยาวเกิน 1000 ตัวอักษร';
  end if;

  v_bank := round(p_bank_total, 2);

  -- snapshot ยอดระบบ ณ ขณะบันทึก (วันตามเวลาไทย, เฉพาะ paid)
  select coalesce(sum(p.amount), 0), count(*)::integer
    into v_total, v_count
    from public.payments p
   where p.status = 'paid'
     and (p.paid_at at time zone 'Asia/Bangkok')::date = p_date;

  v_diff := v_bank - v_total;

  -- unique ต่อวันด้วย on conflict; แถวเดิมจะถูกอัปเดต (created_at คงเดิม)
  insert into public.payment_reconciliations (
    recon_date, system_total, system_count, bank_total, diff, note, recorded_by
  ) values (
    p_date, v_total, v_count, v_bank, v_diff, v_note, v_uid
  )
  on conflict (recon_date) do update set
    system_total = excluded.system_total,
    system_count = excluded.system_count,
    bank_total   = excluded.bank_total,
    diff         = excluded.diff,
    note         = excluded.note,
    recorded_by  = excluded.recorded_by
  returning id into v_id;

  perform app.write_audit(
    v_uid, 'admin', 'reconciliation.saved', 'payment_reconciliations', v_id::text,
    jsonb_build_object(
      'date', to_char(p_date, 'YYYY-MM-DD'),
      'system_total', v_total,
      'bank_total', v_bank,
      'diff', v_diff
    )
  );

  return jsonb_build_object(
    'recon_date', to_char(p_date, 'YYYY-MM-DD'),
    'system_total', v_total,
    'system_count', v_count,
    'bank_total', v_bank,
    'diff', v_diff,
    'matched', v_diff = 0
  );
end;
$$;
comment on function public.admin_save_reconciliation(date, numeric, text) is 'แอดมิน: บันทึกกระทบยอดรายวัน (ยอดเข้าธนาคารที่กรอก − ยอดระบบ ณ ตอนบันทึก) ซ้ำวันเดิมจะอัปเดตแถวเดิม';

revoke all on function public.admin_save_reconciliation(date, numeric, text) from public, anon;
grant execute on function public.admin_save_reconciliation(date, numeric, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5) admin_list_reconciliations(p_from, p_to) — รายการกระทบยอดในช่วงวัน (ใหม่สุดก่อน)
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_reconciliations(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'recon_date', to_char(r.recon_date, 'YYYY-MM-DD'),
           'system_total', r.system_total,
           'system_count', r.system_count,
           'bank_total', r.bank_total,
           'diff', r.diff,
           'note', r.note,
           'recorded_by_username', u.username,
           'updated_at', r.updated_at
         ) order by r.recon_date desc), '[]'::jsonb)
    into v_result
    from public.payment_reconciliations r
    join public.users u on u.id = r.recorded_by
   where r.recon_date between p_from and p_to;

  return v_result;
end;
$$;
comment on function public.admin_list_reconciliations(date, date) is 'แอดมิน: รายการกระทบยอดรายวันในช่วงวันที่ (สูงสุด 366 วัน) เรียงจากใหม่ไปเก่า';

revoke all on function public.admin_list_reconciliations(date, date) from public, anon;
grant execute on function public.admin_list_reconciliations(date, date) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) admin_kri_dashboard(p_from, p_to, p_group) — KRI: เวลาส่งมอบ, อัตราไม่มารับ, อัตราตีกลับ QC
--    ค่าที่ไม่มีข้อมูลเป็น null (ไม่หารศูนย์); อัตราเป็นเศษส่วน 0..1 ปัดเป็น 4 ตำแหน่ง
-- ----------------------------------------------------------------------------
create or replace function public.admin_kri_dashboard(
  p_from date,
  p_to date,
  p_group text default 'day'
)
returns jsonb
language plpgsql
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
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  if v_group not in ('day', 'week') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รูปแบบการจัดกลุ่มต้องเป็น day หรือ week';
  end if;

  v_start := case when v_group = 'week' then (date_trunc('week', p_from::timestamp))::date else p_from end;
  v_step  := case when v_group = 'week' then interval '7 days' else interval '1 day' end;

  -- ---------------------------------------------------------------- handover
  -- เวลาส่งมอบ = picked_up_at − arrived_at (เฉพาะออเดอร์ที่มี arrived_at)
  -- วันที่นับ = วันเวลาไทยของ picked_up_at
  with h as (
    select extract(epoch from (o.picked_up_at - o.arrived_at))::double precision as secs
      from public.orders o
     where o.arrived_at is not null
       and o.picked_up_at is not null
       and o.picked_up_at >= o.arrived_at
       and (o.picked_up_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  )
  select count(*)::integer,
         round(avg(h.secs))::integer,
         round(percentile_cont(0.5) within group (order by h.secs))::integer
    into v_hand_samples, v_hand_avg, v_hand_median
    from h;

  -- ---------------------------------------------------------------- unclaimed
  -- คู่ (order_id, pickup_date) ที่ถูกจัดการแล้ว = มี picked_up หรือ unclaimed อย่างน้อยหนึ่งเหตุการณ์
  -- unclaimed = คู่ที่มีเหตุการณ์ unclaimed (นับ distinct จึงไม่เกิน handled)
  with pr as (
    select pe.order_id, pe.pickup_date,
           bool_or(pe.event = 'unclaimed') as is_unclaimed
      from public.pickup_events pe
     where pe.event in ('picked_up', 'unclaimed')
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
    select app.kri_period((o.picked_up_at at time zone 'Asia/Bangkok')::date, v_group) as period,
           extract(epoch from (o.picked_up_at - o.arrived_at))::double precision as secs
      from public.orders o
     where o.arrived_at is not null
       and o.picked_up_at is not null
       and o.picked_up_at >= o.arrived_at
       and (o.picked_up_at at time zone 'Asia/Bangkok')::date between p_from and p_to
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
     where pe.event in ('picked_up', 'unclaimed')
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
      -- rate < 0.05  <=>  20 × unclaimed < handled (integer comparison, no rounding)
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
comment on function public.admin_kri_dashboard(date, date, text) is 'แอดมิน: KRI การรับสินค้าที่ประตู 7 (เวลาส่งมอบ เป้า ≤120 วินาที, อัตราไม่มารับ เป้า <5%, อัตราตีกลับ QC) รายรวมและรายกลุ่มวัน/สัปดาห์ (เวลาไทย)';

revoke all on function public.admin_kri_dashboard(date, date, text) from public, anon;
grant execute on function public.admin_kri_dashboard(date, date, text) to authenticated;

commit;

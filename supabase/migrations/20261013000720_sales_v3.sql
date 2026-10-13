-- ============================================================================
-- Migration: 20261013000720_sales_v3.sql  (V3 M7c, package BE-5 "Checkout & seller views")
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md C.7 แถว seller_list_orders / seller_dashboard_counts /
--   seller_sales_summary / admin_sales_summary, A6, F.1):
--   - public.seller_list_orders(text, int, int)      (replaced: + fulfillment_method, pickup_date)
--   - public.seller_dashboard_counts()               (replaced: to_ship = paid+shipping,
--                                                      completed += picked_up, + pickup_pending)
--   - public.seller_sales_summary(date, date, text)  (replaced: status list + 3 สถานะใหม่)
--   - public.admin_sales_summary(date, date, text)   (replaced: status list + 3 สถานะใหม่,
--                                                      totals.discount รวมคูปอง, + pickup/shipping counts)
--
-- ฐานของการคัดลอก: นิยาม V2 ล่าสุดใน 20261010000500_orders_wallet_refunds.sql
--   (ไม่มี migration ถัดมาแก้ไข 4 ฟังก์ชันนี้)
-- แก้ไขเพิ่มเติม (defect ของ V2, จำเป็นให้ฟังก์ชันทำงานได้): ในนิยาม V2 ของ
--   seller_sales_summary / admin_sales_summary คำสั่ง series / top_products / by_shop
--   อ้างอิง CTE `base` ที่นิยามไว้ในคำสั่ง select อื่น ⇒ "relation base does not exist"
--   V3 รวมทั้งหมดเป็นคำสั่งเดียวด้วย scalar subquery เพื่อให้ CTE มองเห็นได้ (ผลลัพธ์ JSON เดิม)
--
-- Idempotent: create or replace + grant/revoke ซ้ำได้
-- ============================================================================

begin;

-- ---- seller_list_orders -----------------------------------------------------
create or replace function public.seller_list_orders(p_status text default null, p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(t)) from (
      select
        o.id as order_id, o.order_no, o.status, o.created_at, o.paid_at,
        o.fulfillment_method,
        case when o.pickup_date is not null then to_char(o.pickup_date, 'YYYY-MM-DD') end as pickup_date,
        trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) as buyer_name,
        o.shipping_address,
        (
          select coalesce(jsonb_agg(jsonb_build_object(
            'order_item_id', oi.id, 'product_id', oi.product_id, 'product_name', p.name,
            'qty', oi.qty, 'price', oi.price, 'subtotal', oi.subtotal
          )), '[]'::jsonb)
          from public.order_items oi join public.products p on p.id = oi.product_id
          where oi.order_id = o.id and oi.shop_id = v_shop_id
        ) as items,
        (
          select coalesce(sum(oi2.subtotal), 0) from public.order_items oi2
          where oi2.order_id = o.id and oi2.shop_id = v_shop_id
        ) as shop_subtotal,
        case when to_regclass('public.shipments') is not null then (
          select jsonb_build_object('id', sh.id, 'carrier_code', sh.carrier_code, 'tracking_no', sh.tracking_no, 'status', sh.status)
          from public.shipments sh where sh.order_id = o.id and sh.shop_id = v_shop_id limit 1
        ) else null end as shipment
      from public.orders o
      join public.users u on u.id = o.user_id
      where exists (select 1 from public.order_items oi3 where oi3.order_id = o.id and oi3.shop_id = v_shop_id)
        and (
          (p_status is not null and (
            -- C7: กลุ่มสถานะเชิงธุรกิจ (ต้องตรงกับ seller_dashboard_counts)
            (p_status = 'completed' and o.status in ('completed', 'picked_up'))
            or (p_status = 'paid' and o.status = 'paid' and o.fulfillment_method = 'shipping')
            or (p_status = 'pickup_pending' and o.fulfillment_method = 'pickup' and o.status in ('paid', 'ready_for_pickup'))
            or (p_status not in ('completed', 'paid', 'pickup_pending') and o.status = p_status)
          ))
          or (p_status is null and o.status not in ('awaiting_payment', 'cancelled'))
        )
      order by o.created_at desc
      limit greatest(p_limit, 0) offset greatest(p_offset, 0)
    ) t
  ), '[]'::jsonb);
end;
$$;

comment on function public.seller_list_orders(text, int, int) is 'รายการออเดอร์ที่มีสินค้าของร้านตนเอง (V3: มี fulfillment_method และ pickup_date)';
revoke all on function public.seller_list_orders(text, int, int) from public, anon;
grant execute on function public.seller_list_orders(text, int, int) to authenticated;

-- ---- seller_dashboard_counts ------------------------------------------------
create or replace function public.seller_dashboard_counts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
  v_to_ship int; v_shipping int; v_completed int; v_refunded int; v_cancelled int; v_total int;
  v_pickup_pending int;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  select
    count(*) filter (where o.status = 'paid' and o.fulfillment_method = 'shipping'),
    count(*) filter (where o.status = 'shipped'),
    count(*) filter (where o.status in ('completed', 'picked_up')),
    count(*) filter (where o.status = 'refunded'),
    count(*) filter (where o.status = 'cancelled'),
    count(*),
    count(*) filter (where o.fulfillment_method = 'pickup' and o.status in ('paid', 'ready_for_pickup'))
  into v_to_ship, v_shipping, v_completed, v_refunded, v_cancelled, v_total, v_pickup_pending
  from public.orders o
  where exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = v_shop_id);

  return jsonb_build_object(
    'to_ship', v_to_ship, 'shipping', v_shipping, 'completed', v_completed,
    'refunded', v_refunded, 'cancelled', v_cancelled, 'total', v_total,
    'pickup_pending', v_pickup_pending
  );
end;
$$;

comment on function public.seller_dashboard_counts() is 'สรุปจำนวนออเดอร์ตามสถานะสำหรับหน้าแดชบอร์ดผู้ขาย (V3: to_ship เฉพาะจัดส่ง, completed รวม picked_up, pickup_pending)';
revoke all on function public.seller_dashboard_counts() from public, anon;
grant execute on function public.seller_dashboard_counts() to authenticated;

-- ---- seller_sales_summary ---------------------------------------------------
create or replace function public.seller_sales_summary(p_from date, p_to date, p_group text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
  v_commission_rate numeric(5,2);
  v_fmt text;
  v_result jsonb;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  if p_group not in ('day', 'month') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'p_group ต้องเป็น day หรือ month';
  end if;
  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) > 366 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  select coalesce(market_commission_rate, 0) into v_commission_rate from public.system_settings where id = 1;
  v_fmt := case when p_group = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end;

  -- B4: การคืนเงินของแต่ละรายการ = refunded_amount × (subtotal รายการ ÷ sum(subtotal) ทั้งออเดอร์)
  --      ใช้ sum(subtotal) (ไม่ใช่ total_amount) ⇒ ผลรวมทุกร้านไม่เกิน refunded_amount
  --      และปัดลง 2 ตำแหน่ง (trunc) ⇒ ไม่มีการปัดขึ้นจนเกินยอดที่คืนจริง
  with base as (
    select o.id as order_id, (o.paid_at at time zone 'Asia/Bangkok')::date as paid_date,
           oi.id as order_item_id, oi.qty, oi.subtotal, oi.product_id, p.name as product_name,
           case when osum.total_sub > 0
                then trunc(o.refunded_amount * oi.subtotal / osum.total_sub, 2)
                else 0 end as refund_alloc
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.products p on p.id = oi.product_id
    join lateral (
      select coalesce(sum(x.subtotal), 0) as total_sub from public.order_items x where x.order_id = o.id
    ) osum on true
    where oi.shop_id = v_shop_id
      and o.status in ('paid', 'shipped', 'completed', 'refunded', 'ready_for_pickup', 'picked_up', 'unclaimed')
      and o.paid_at is not null
      and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'orders', count(distinct order_id),
        'items_sold', coalesce(sum(qty), 0),
        'gross', round(coalesce(sum(subtotal), 0), 2),
        'refunded', round(coalesce(sum(refund_alloc), 0), 2),
        'net', round(coalesce(sum(subtotal) - sum(refund_alloc), 0), 2),
        'commission_rate', v_commission_rate,
        'commission', round(round(coalesce(sum(subtotal) - sum(refund_alloc), 0), 2) * v_commission_rate / 100, 2),
        'estimated_payout', round(round(coalesce(sum(subtotal) - sum(refund_alloc), 0), 2) * (1 - v_commission_rate / 100), 2)
      ) from base
    ),
    'series', (
      select coalesce(jsonb_agg(row_to_json(s) order by s.period), '[]'::jsonb) from (
        select to_char(paid_date, v_fmt) as period,
          count(distinct order_id) as orders, coalesce(sum(qty), 0) as items_sold,
          round(coalesce(sum(subtotal), 0), 2) as gross,
          round(coalesce(sum(refund_alloc), 0), 2) as refunded,
          round(coalesce(sum(subtotal) - sum(refund_alloc), 0), 2) as net
        from base
        group by to_char(paid_date, v_fmt)
      ) s
    ),
    'top_products', (
      select coalesce(jsonb_agg(row_to_json(t) order by t.qty desc), '[]'::jsonb) from (
        select product_id, product_name as name, sum(qty) as qty, round(sum(subtotal), 2) as gross
        from base
        group by product_id, product_name
        order by sum(qty) desc
        limit 10
      ) t
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.seller_sales_summary(date, date, text) is 'สรุปยอดขายของร้านตนเอง (รายวัน/รายเดือน) รวมค่าคอมมิชชั่นประมาณการ (V3: นับออเดอร์รับที่โรงเรียนด้วย)';
revoke all on function public.seller_sales_summary(date, date, text) from public, anon;
grant execute on function public.seller_sales_summary(date, date, text) to authenticated;

-- ---- admin_sales_summary ----------------------------------------------------
create or replace function public.admin_sales_summary(p_from date, p_to date, p_group text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fmt text;
  v_result jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  if p_group not in ('day', 'month') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'p_group ต้องเป็น day หรือ month';
  end if;

  v_fmt := case when p_group = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end;

  with base as (
    select o.id, (o.paid_at at time zone 'Asia/Bangkok')::date as paid_date,
      o.subtotal, o.discount_amount, o.coupon_discount_amount, o.refunded_amount, o.total_amount,
      o.payment_method, o.fulfillment_method
    from public.orders o
    where o.status in ('paid', 'shipped', 'completed', 'refunded', 'ready_for_pickup', 'picked_up', 'unclaimed')
      and o.paid_at is not null
      and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'orders', count(*),
        'gross', round(coalesce(sum(subtotal), 0), 2),
        'discount', round(coalesce(sum(discount_amount + coupon_discount_amount), 0), 2),
        'refunded', round(coalesce(sum(refunded_amount), 0), 2),
        'net', round(coalesce(sum(total_amount) - sum(refunded_amount), 0), 2),
        'wallet_paid', round(coalesce(sum(total_amount) filter (where payment_method = 'wallet'), 0), 2),
        'promptpay_paid', round(coalesce(sum(total_amount) filter (where payment_method = 'promptpay'), 0), 2),
        'pickup_orders', count(*) filter (where fulfillment_method = 'pickup'),
        'shipping_orders', count(*) filter (where fulfillment_method = 'shipping'),
        'topups', coalesce((
          select sum(amount) from public.wallet_transactions
          where ref_type = 'topup' and (created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
        ), 0)
      ) from base
    ),
    'series', (
      select coalesce(jsonb_agg(row_to_json(s) order by s.period), '[]'::jsonb) from (
        select to_char(paid_date, v_fmt) as period, count(*) as orders,
          round(coalesce(sum(subtotal), 0), 2) as gross, round(coalesce(sum(refunded_amount), 0), 2) as refunded,
          round(coalesce(sum(total_amount) - sum(refunded_amount), 0), 2) as net
        from base
        group by to_char(paid_date, v_fmt)
      ) s
    ),
    'by_shop', (
      select coalesce(jsonb_agg(row_to_json(t) order by t.gross desc), '[]'::jsonb) from (
        select s.id as shop_id, s.shop_name,
          count(distinct oi.order_id) as orders,
          round(coalesce(sum(oi.subtotal), 0), 2) as gross,
          round(coalesce(sum(case when osum.total_sub > 0 then trunc(o.refunded_amount * oi.subtotal / osum.total_sub, 2) else 0 end), 0), 2) as refunded,
          round(coalesce(sum(oi.subtotal) - sum(case when osum.total_sub > 0 then trunc(o.refunded_amount * oi.subtotal / osum.total_sub, 2) else 0 end), 0), 2) as net
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        join public.shops s on s.id = oi.shop_id
        join lateral (
          select coalesce(sum(x.subtotal), 0) as total_sub from public.order_items x where x.order_id = o.id
        ) osum on true
        where o.status in ('paid', 'shipped', 'completed', 'refunded', 'ready_for_pickup', 'picked_up', 'unclaimed')
          and o.paid_at is not null
          and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
        group by s.id, s.shop_name
      ) t
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.admin_sales_summary(date, date, text) is 'สรุปยอดขายทั้งแพลตฟอร์มสำหรับแอดมิน (V3: รวมส่วนลดคูปอง และนับรับที่โรงเรียน/จัดส่งแยกกัน)';
revoke all on function public.admin_sales_summary(date, date, text) from public, anon, authenticated;
grant execute on function public.admin_sales_summary(date, date, text) to authenticated;

commit;

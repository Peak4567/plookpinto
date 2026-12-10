-- Migration: Wallet top-up, Payment Gateway Token Configs (KBank QR & TrueMoney QR),
-- Admin Wallet Top-Up RPC, and Pay Order with Wallet Balance RPC.

-- 1. Payment Gateway Configurations (Admin-managed tokens for KBank QR & TrueMoney QR)
CREATE TABLE IF NOT EXISTS public.payment_gateway_configs (
  provider text PRIMARY KEY CHECK (provider IN ('kbank_qr', 'truemoney_qr')),
  display_name text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  is_sandbox boolean NOT NULL DEFAULT true,
  credentials jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified_at timestamptz NULL,
  last_check_status text NOT NULL DEFAULT 'unconfigured'
    CHECK (last_check_status IN ('unconfigured', 'ready', 'error')),
  last_check_message text NULL,
  updated_by integer NULL REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_gateway_configs ENABLE ROW LEVEL SECURITY;

-- Restrict direct table reads/writes from anon & authenticated (secrets stay server/RPC-only)
REVOKE ALL ON TABLE public.payment_gateway_configs FROM anon, authenticated;

INSERT INTO public.payment_gateway_configs (provider, display_name, enabled, is_sandbox, last_check_status, last_check_message)
VALUES
  ('kbank_qr', 'ธนาคารกสิกรไทย (KBank QR Payment)', false, true, 'unconfigured', 'ยังไม่ได้ตั้งค่า Token ของธนาคารกสิกรไทย'),
  ('truemoney_qr', 'ทรูมันนี่ วอลเล็ท (TrueMoney QR)', false, true, 'unconfigured', 'ยังไม่ได้ตั้งค่า Token ของ TrueMoney')
ON CONFLICT (provider) DO NOTHING;

-- 2. Wallet Top-Up Requests (QR Payment / TrueMoney QR)
CREATE TABLE IF NOT EXISTS public.wallet_topups (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  provider text NOT NULL CHECK (provider IN ('kbank_qr', 'truemoney_qr')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  provider_ref text NULL,
  qr_payload text NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  paid_at timestamptz NULL,
  paid_amount numeric(12,2) NULL,
  raw_last_response jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wallet_topups_user_id ON public.wallet_topups(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_provider_ref ON public.wallet_topups(provider_ref) WHERE provider_ref IS NOT NULL;

ALTER TABLE public.wallet_topups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wallet_topups_select_own ON public.wallet_topups;
CREATE POLICY wallet_topups_select_own ON public.wallet_topups
  FOR SELECT TO authenticated
  USING (user_id = app.current_user_id() OR app.is_admin());

-- Allow customers to view their own wallet transactions (read-only)
DROP POLICY IF EXISTS wallet_transactions_select_own ON public.wallet_transactions;
CREATE POLICY wallet_transactions_select_own ON public.wallet_transactions
  FOR SELECT TO authenticated
  USING (user_id = app.current_user_id());

-- 3. Update get_my_profile() to include wallet_balance
CREATE OR REPLACE FUNCTION public.get_my_profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid integer := app.require_user();
  v_result jsonb;
begin
  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'level', u.level::text,
    'status', u.status,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'email', u.email,
    'email_verified_at', u.email_verified_at,
    'legacy_needs_email', u.legacy_needs_email,
    'phone', u.phone,
    'avatar_url', u.avatar_url,
    'gender', u.gender,
    'birth_date', u.birth_date,
    'bio', u.bio,
    'wallet_balance', coalesce(u.wallet_balance, 0),
    'has_bank_account', exists (select 1 from public.user_bank_accounts b where b.user_id = u.id),
    'address', jsonb_build_object(
      'house_number', u.house_number,
      'village', u.village,
      'soi', u.soi,
      'road', u.road,
      'sub_district', u.sub_district,
      'district', u.district,
      'province', u.province,
      'postal_code', u.postal_code
    ),
    'shop', (
      select jsonb_build_object('id', s.id, 'status', s.status, 'shop_name', s.shop_name)
      from public.shops s
      where s.user_id = u.id
      order by s.id desc
      limit 1
    ),
    'needs_consent', not app.consents_ok(u.id),
    'pending_consents', app.pending_consents(u.id)
  )
  into v_result
  from public.users u
  where u.id = v_uid;

  return v_result;
end;
$function$;

-- 4. Customer RPC: get_my_wallet() -> returns balance, recent transactions, and public gateway readiness (no secrets)
CREATE OR REPLACE FUNCTION public.get_my_wallet()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid integer := app.require_user();
  v_balance numeric;
  v_txs jsonb;
  v_gateways jsonb;
begin
  select coalesce(wallet_balance, 0) into v_balance
  from public.users
  where id = v_uid;

  select coalesce(jsonb_agg(t order by t.created_at desc, t.id desc), '[]'::jsonb)
  into v_txs
  from (
    select id, amount, type, reason, created_by, created_at
    from public.wallet_transactions
    where user_id = v_uid
    order by created_at desc, id desc
    limit 50
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', g.provider,
    'display_name', g.display_name,
    'enabled', g.enabled,
    'is_sandbox', g.is_sandbox,
    'ready', (g.enabled = true and g.last_check_status = 'ready' and g.verified_at is not null),
    'status', g.last_check_status,
    'message', case
      when g.enabled = true and g.last_check_status = 'ready' and g.verified_at is not null then 'พร้อมใช้งาน'
      else 'ระบบยังไม่สามารถใช้งานได้'
    end
  ) order by g.provider), '[]'::jsonb)
  into v_gateways
  from public.payment_gateway_configs g;

  return jsonb_build_object(
    'balance', coalesce(v_balance, 0),
    'transactions', v_txs,
    'gateways', v_gateways
  );
end;
$function$;

GRANT EXECUTE ON FUNCTION public.get_my_wallet() TO authenticated;

-- 5. Customer RPC: pay_order_with_wallet(p_payment_id)
CREATE OR REPLACE FUNCTION public.pay_order_with_wallet(p_payment_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid integer := app.require_user();
  v_pay public.payments;
  v_balance numeric;
  v_new_balance numeric;
  v_confirm json;
begin
  perform app.require_consent();

  if p_payment_id is null or p_payment_id <= 0 then
    raise exception 'ข้อมูลรายการชำระเงินไม่ถูกต้อง'
      using errcode = 'P0001', detail = 'VALIDATION_ERROR';
  end if;

  select * into v_pay
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'ไม่พบรายการชำระเงิน'
      using errcode = 'P0001', detail = 'NOT_FOUND';
  end if;

  if v_pay.user_id <> v_uid then
    raise exception 'คุณไม่มีสิทธิ์ชำระรายการนี้'
      using errcode = '42501', detail = 'FORBIDDEN';
  end if;

  if v_pay.status = 'paid' then
    select coalesce(wallet_balance, 0) into v_balance from public.users where id = v_uid;
    return jsonb_build_object(
      'success', true,
      'already_paid', true,
      'payment_id', v_pay.id,
      'new_balance', coalesce(v_balance, 0)
    );
  end if;

  if v_pay.status <> 'pending' then
    raise exception 'รายการชำระเงินนี้ไม่สามารถชำระได้แล้ว (หมดอายุหรือถูกยกเลิก)'
      using errcode = 'P0001', detail = 'INVALID_STATE';
  end if;

  if v_pay.expires_at is not null and v_pay.expires_at <= now() then
    raise exception 'รายการชำระเงินหมดอายุแล้ว กรุณาสั่งซื้อใหม่อีกครั้ง'
      using errcode = 'P0001', detail = 'INVALID_STATE';
  end if;

  select coalesce(wallet_balance, 0) into v_balance
  from public.users
  where id = v_uid
  for update;

  if v_balance < v_pay.amount then
    raise exception 'ยอดเงินในกระเป๋าไม่เพียงพอ (คงเหลือ ฿% ต้องการ ฿%)',
      to_char(v_balance, 'FM999,999,990.00'),
      to_char(v_pay.amount, 'FM999,999,990.00')
      using errcode = 'P0001', detail = 'INSUFFICIENT_BALANCE';
  end if;

  v_new_balance := public.adjust_wallet_balance(
    v_uid,
    v_pay.amount,
    'debit',
    'ชำระค่าสินค้า (รายการ #' || v_pay.id || ')',
    'wallet_checkout'
  );

  update public.orders
     set payment_method = 'wallet'
   where payment_id = v_pay.id;

  update public.payments
     set provider = 'wallet'
   where id = v_pay.id;

  v_confirm := public.confirm_payment(
    v_pay.id,
    v_pay.amount,
    'WALLET-' || v_pay.id,
    jsonb_build_object('method', 'wallet', 'user_id', v_uid, 'paid_at', now())
  );

  return jsonb_build_object(
    'success', true,
    'payment_id', v_pay.id,
    'amount', v_pay.amount,
    'new_balance', v_new_balance,
    'confirm', v_confirm::jsonb
  );
end;
$function$;

GRANT EXECUTE ON FUNCTION public.pay_order_with_wallet(integer) TO authenticated;

-- 6. Service-only RPC: confirm_wallet_topup(p_topup_id, p_paid_amount, p_provider_ref, p_raw)
CREATE OR REPLACE FUNCTION public.confirm_wallet_topup(
  p_topup_id integer,
  p_paid_amount numeric,
  p_provider_ref text,
  p_raw jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_topup public.wallet_topups;
  v_new_balance numeric;
  v_label text;
begin
  select * into v_topup
  from public.wallet_topups
  where id = p_topup_id
  for update;

  if not found then
    raise exception 'ไม่พบรายการเติมเงิน';
  end if;

  if v_topup.status = 'paid' then
    select coalesce(wallet_balance, 0) into v_new_balance from public.users where id = v_topup.user_id;
    return jsonb_build_object(
      'success', true,
      'already_paid', true,
      'topup_id', v_topup.id,
      'new_balance', coalesce(v_new_balance, 0)
    );
  end if;

  if p_paid_amount is null or abs(p_paid_amount - v_topup.amount) > 0.001 then
    update public.wallet_topups
       set status = 'failed',
           paid_amount = p_paid_amount,
           provider_ref = coalesce(provider_ref, nullif(btrim(p_provider_ref), '')),
           raw_last_response = p_raw
     where id = p_topup_id;
    return jsonb_build_object('success', false, 'error', 'amount_mismatch', 'status', 'failed');
  end if;

  update public.wallet_topups
     set status = 'paid',
         paid_at = now(),
         paid_amount = p_paid_amount,
         provider_ref = coalesce(provider_ref, nullif(btrim(p_provider_ref), '')),
         raw_last_response = p_raw
   where id = p_topup_id;

  v_label := case v_topup.provider
    when 'kbank_qr' then 'เติมเงินผ่าน KBank QR (#' || v_topup.id || ')'
    when 'truemoney_qr' then 'เติมเงินผ่าน TrueMoney QR (#' || v_topup.id || ')'
    else 'เติมเงินเข้ากระเป๋า (#' || v_topup.id || ')'
  end;

  v_new_balance := public.adjust_wallet_balance(
    v_topup.user_id,
    p_paid_amount,
    'credit',
    v_label,
    v_topup.provider
  );

  return jsonb_build_object(
    'success', true,
    'topup_id', v_topup.id,
    'status', 'paid',
    'amount', p_paid_amount,
    'new_balance', v_new_balance
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.confirm_wallet_topup(integer, numeric, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_wallet_topup(integer, numeric, text, jsonb) TO postgres, service_role;

-- Helper: check admin for Web Admin (Supabase SSR session where auth.uid() maps to level='admin')
CREATE OR REPLACE FUNCTION public._assert_web_admin()
 RETURNS public.users
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_auth_uid uuid := auth.uid();
  v_user public.users;
begin
  if v_auth_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อน'
      using errcode = '28000', detail = 'NOT_AUTHENTICATED';
  end if;

  select * into v_user
  from public.users
  where auth_user_id = v_auth_uid
    and level = 'admin'
    and status = 'active'
  limit 1;

  if not found then
    raise exception 'เฉพาะผู้ดูแลระบบเท่านั้น'
      using errcode = '42501', detail = 'FORBIDDEN';
  end if;

  return v_user;
end;
$function$;

-- 7. Admin RPC: admin_adjust_user_wallet(p_user_id, p_amount, p_type, p_reason)
CREATE OR REPLACE FUNCTION public.admin_adjust_user_wallet(
  p_user_id integer,
  p_amount numeric,
  p_type text,
  p_reason text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin public.users := public._assert_web_admin();
  v_reason text := nullif(btrim(p_reason), '');
  v_new_balance numeric;
begin
  if p_type not in ('credit', 'debit') then
    raise exception 'ประเภทรายการต้องเป็น credit หรือ debit'
      using errcode = 'P0001', detail = 'VALIDATION_ERROR';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'จำนวนเงินต้องอยู่ระหว่าง 1 ถึง 1,000,000 บาท'
      using errcode = 'P0001', detail = 'VALIDATION_ERROR';
  end if;

  v_new_balance := public.adjust_wallet_balance(
    p_user_id,
    round(p_amount, 2),
    p_type,
    coalesce(v_reason, case when p_type = 'credit' then 'เติมเงินโดยผู้ดูแลระบบ' else 'ปรับลดยอดโดยผู้ดูแลระบบ' end),
    'admin:' || v_admin.username
  );

  perform public.svc_write_audit(
    v_admin.id,
    'admin',
    case when p_type = 'credit' then 'wallet.admin_credit' else 'wallet.admin_debit' end,
    'user',
    p_user_id::text,
    jsonb_build_object(
      'amount', round(p_amount, 2),
      'type', p_type,
      'reason', v_reason,
      'new_balance', v_new_balance
    ),
    null
  );

  return jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'new_balance', v_new_balance
  );
end;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_adjust_user_wallet(integer, numeric, text, text) TO authenticated;

-- 8. Admin RPC: list payment gateways (masks secret fields while preserving non-secret settings)
CREATE OR REPLACE FUNCTION public.admin_list_payment_gateways()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin public.users := public._assert_web_admin();
  v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', g.provider,
    'display_name', g.display_name,
    'enabled', g.enabled,
    'is_sandbox', g.is_sandbox,
    'ready', (g.enabled = true and g.last_check_status = 'ready' and g.verified_at is not null),
    'verified_at', g.verified_at,
    'last_check_status', g.last_check_status,
    'last_check_message', g.last_check_message,
    'updated_at', g.updated_at,
    'config_summary', jsonb_build_object(
      'mode', coalesce(g.credentials->>'mode', case when g.provider = 'kbank_qr' then 'kpgw' else 'openapi' end),
      'base_url', coalesce(g.credentials->>'base_url', ''),
      'merchant_id', coalesce(g.credentials->>'merchant_id', ''),
      'terminal_id', coalesce(g.credentials->>'terminal_id', ''),
      'partner_id', coalesce(g.credentials->>'partner_id', ''),
      'consumer_id', coalesce(g.credentials->>'consumer_id', ''),
      'app_id', coalesce(g.credentials->>'app_id', ''),
      'has_api_token', (coalesce(btrim(g.credentials->>'api_token'), '') <> ''),
      'has_consumer_secret', (coalesce(btrim(g.credentials->>'consumer_secret'), '') <> ''),
      'has_partner_secret', (coalesce(btrim(g.credentials->>'partner_secret'), '') <> ''),
      'has_app_secret', (coalesce(btrim(g.credentials->>'app_secret'), '') <> '')
    )
  ) order by g.provider), '[]'::jsonb)
  into v_rows
  from public.payment_gateway_configs g;

  return v_rows;
end;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_payment_gateways() TO authenticated;

-- 9. Admin RPC: save payment gateway credentials (preserves existing secret if left blank; resets verification when credentials change)
CREATE OR REPLACE FUNCTION public.admin_save_payment_gateway(
  p_provider text,
  p_enabled boolean,
  p_is_sandbox boolean,
  p_credentials jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin public.users := public._assert_web_admin();
  v_existing public.payment_gateway_configs;
  v_merged jsonb;
  v_secret_keys text[] := array['api_token', 'consumer_secret', 'partner_secret', 'app_secret'];
  v_k text;
  v_val text;
  v_has_any_token boolean;
begin
  if p_provider not in ('kbank_qr', 'truemoney_qr') then
    raise exception 'ไม่รองรับผู้ให้บริการนี้'
      using errcode = 'P0001', detail = 'VALIDATION_ERROR';
  end if;

  select * into v_existing
  from public.payment_gateway_configs
  where provider = p_provider
  for update;

  if not found then
    raise exception 'ไม่พบการตั้งค่าผู้ให้บริการนี้'
      using errcode = 'P0001', detail = 'NOT_FOUND';
  end if;

  v_merged := coalesce(v_existing.credentials, '{}'::jsonb) || coalesce(p_credentials, '{}'::jsonb);

  -- Preserve existing secret values if caller passed empty string (so admin can toggle sandbox/enabled without retyping secrets)
  foreach v_k in array v_secret_keys loop
    if (p_credentials ? v_k) and coalesce(btrim(p_credentials->>v_k), '') = '' then
      if coalesce(btrim(v_existing.credentials->>v_k), '') <> '' then
        v_merged := jsonb_set(v_merged, array[v_k], to_jsonb(v_existing.credentials->>v_k));
      else
        v_merged := v_merged - v_k;
      end if;
    end if;
  end loop;

  v_has_any_token :=
    coalesce(btrim(v_merged->>'api_token'), '') <> ''
    or (coalesce(btrim(v_merged->>'consumer_id'), '') <> '' and coalesce(btrim(v_merged->>'consumer_secret'), '') <> '')
    or (coalesce(btrim(v_merged->>'app_id'), '') <> '' and coalesce(btrim(v_merged->>'app_secret'), '') <> '');

  update public.payment_gateway_configs
     set enabled = coalesce(p_enabled, enabled),
         is_sandbox = coalesce(p_is_sandbox, is_sandbox),
         credentials = v_merged,
         -- Any credential/sandbox change requires fresh verification before enabling live QR
         verified_at = case
           when v_merged is distinct from v_existing.credentials or p_is_sandbox is distinct from v_existing.is_sandbox then null
           else verified_at
         end,
         last_check_status = case
           when not v_has_any_token then 'unconfigured'
           when v_merged is distinct from v_existing.credentials or p_is_sandbox is distinct from v_existing.is_sandbox then 'unconfigured'
           else last_check_status
         end,
         last_check_message = case
           when not v_has_any_token then 'ยังไม่ได้ใส่ Token กรุณากรอก Token แล้วกดตรวจสอบการเชื่อมต่อ'
           when v_merged is distinct from v_existing.credentials or p_is_sandbox is distinct from v_existing.is_sandbox then 'บันทึก Token แล้ว กรุณากด "ตรวจสอบ Token" เพื่อยืนยันและเปิดใช้งาน'
           else last_check_message
         end,
         updated_by = v_admin.id,
         updated_at = now()
   where provider = p_provider;

  perform public.svc_write_audit(
    v_admin.id,
    'admin',
    'payment_gateway.update',
    'payment_gateway',
    p_provider,
    jsonb_build_object('enabled', p_enabled, 'is_sandbox', p_is_sandbox, 'has_token', v_has_any_token),
    null
  );

  return jsonb_build_object('success', true, 'provider', p_provider);
end;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_save_payment_gateway(text, boolean, boolean, jsonb) TO authenticated;

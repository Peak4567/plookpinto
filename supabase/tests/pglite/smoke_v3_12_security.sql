-- ============================================================================
-- smoke_v3_12_security.sql — cross-cutting V3 security tests (BE-1)
--   TEST 46: EXECUTE privileges of every V3 function
--   TEST 47: RLS and anon privileges of every V3 table
-- Test 48 (second pass of the whole migration chain) is run by run.mjs
-- --second-pass, not by this file.
--
-- Function lists are hard-coded from DESIGN-V3 §C/§B. Names that do not exist
-- yet (packages still in progress) are simply not found in pg_proc and are not
-- checked; the notice at the end reports how many were checked.
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- TEST 46: privileges of V3 functions
--   * public functions: anon may execute ONLY the four anon-facing reads
--   * svc_* functions: neither anon nor authenticated may execute them
--   * app.* internals (slot, notification, coupon, refund, anonymize): nobody
--     except the owner (definer chain) may execute them
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
  v_fail text := '';
  v_checked integer := 0;
  v_anon_ok text[] := array[
    'get_current_legal_documents', 'get_legal_document',
    'list_closed_dates', 'get_public_settings'
  ];
  v_public_names text[] := array[
    -- M2 legal / consent (+ replaced V2 functions)
    'get_current_legal_documents', 'get_legal_document', 'admin_list_legal_versions',
    'admin_publish_legal_document', 'accept_legal_documents', 'get_my_consents',
    'svc_get_current_legal_versions', 'svc_record_consents',
    'get_my_profile', 'submit_shop_application',
    -- M3 account deletion
    'request_account_deletion', 'cancel_account_deletion_request', 'get_my_deletion_request',
    'admin_list_deletion_requests', 'admin_process_deletion', 'svc_mark_deletion_cleanup_done',
    -- M4 settings / roles / closed dates
    'admin_set_user_level', 'get_public_settings', 'list_closed_dates',
    'admin_set_closed_date', 'admin_remove_closed_date',
    -- M5 push
    'register_push_token', 'unregister_push_token',
    'svc_outbox_claim', 'svc_outbox_report', 'svc_outbox_cleanup',
    -- M6 coupons / refunds
    'list_my_coupons', 'admin_issue_coupon', 'admin_list_coupons', 'admin_void_coupon',
    'admin_decide_refund',
    -- M7 / M7b pickup core + checkout
    'preview_pickup_date', 'mark_order_arrived', 'admin_set_pickup_date',
    'create_order_v2', 'svc_mark_order_paid',
    -- M7c / M8 seller views + order integration
    'seller_list_orders', 'seller_dashboard_counts', 'seller_sales_summary', 'admin_sales_summary',
    'get_order_detail', 'request_refund', 'cancel_my_order', 'admin_cancel_order',
    'svc_expire_stale_orders', 'upsert_shipment',
    -- M9 staff ops
    'staff_list_pickup_orders', 'staff_pack_list', 'staff_mark_ready', 'staff_handover_order',
    'staff_mark_unclaimed', 'staff_postpone_order', 'svc_close_pickup_day',
    'svc_enqueue_pickup_reminders',
    -- M10 QC
    'list_qc_criteria', 'admin_upsert_qc_criteria', 'staff_record_qc', 'staff_list_qc_records',
    'admin_list_qc_records', 'admin_ack_qc_shortfall', 'admin_qc_shop_stats',
    -- M11 finance / KRI
    'admin_get_daily_payments', 'admin_save_reconciliation', 'admin_list_reconciliations',
    'admin_kri_dashboard'
  ];
  v_internal_names text[] := array[
    'assign_pickup_slot', 'next_pickup_slot', 'gen_pickup_code',
    'enqueue_notification', 'issue_coupon', 'release_coupon',
    'anonymize_user', 'apply_refund'
  ];
begin
  for r in
    select p.oid, n.nspname::text as schema_name, p.proname::text as fn_name
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname = any(v_public_names))
       or (n.nspname = 'app' and p.proname = any(v_internal_names))
  loop
    v_checked := v_checked + 1;

    if r.schema_name = 'public' then
      if not (r.fn_name = any(v_anon_ok)) and has_function_privilege('anon', r.oid, 'EXECUTE') then
        v_fail := v_fail || format(' anon can execute public.%s;', r.fn_name);
      end if;
      if r.fn_name like 'svc\_%' and has_function_privilege('authenticated', r.oid, 'EXECUTE') then
        v_fail := v_fail || format(' authenticated can execute public.%s;', r.fn_name);
      end if;
    else
      if has_function_privilege('anon', r.oid, 'EXECUTE') then
        v_fail := v_fail || format(' anon can execute app.%s;', r.fn_name);
      end if;
      if has_function_privilege('authenticated', r.oid, 'EXECUTE') then
        v_fail := v_fail || format(' authenticated can execute app.%s;', r.fn_name);
      end if;
    end if;
  end loop;

  if v_fail <> '' then
    raise exception 'TEST46 FAILED:%', v_fail;
  end if;

  raise notice 'TEST46 PASSED: EXECUTE privileges OK for % V3 function(s) found (anon only on the 4 anon reads; svc_* and app internals not executable by anon/authenticated)', v_checked;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 47: every V3 table has RLS enabled; anon has no table privilege except
--          SELECT on closed_dates (public holiday info)
-- ----------------------------------------------------------------------------
do $$
declare
  v_tables text[] := array[
    'legal_documents', 'user_consents', 'account_deletion_requests', 'closed_dates',
    'push_tokens', 'notification_outbox', 'coupons', 'pickup_events',
    'qc_criteria', 'qc_records', 'payment_reconciliations'
  ];
  v_privs text[] := array['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  t text;
  p text;
  v_oid oid;
  v_rls boolean;
  v_fail text := '';
  v_checked integer := 0;
begin
  foreach t in array v_tables loop
    v_oid := to_regclass('public.' || t);
    if v_oid is null then
      raise notice 'TEST47 NOTE: public.% not present yet (not checked)', t;
      continue;
    end if;
    v_checked := v_checked + 1;

    select c.relrowsecurity into v_rls from pg_class c where c.oid = v_oid;
    if not coalesce(v_rls, false) then
      v_fail := v_fail || format(' RLS disabled on public.%s;', t);
    end if;

    foreach p in array v_privs loop
      if t = 'closed_dates' and p = 'SELECT' then
        continue;
      end if;
      if has_table_privilege('anon', v_oid, p) then
        v_fail := v_fail || format(' anon has %s on public.%s;', p, t);
      end if;
    end loop;
  end loop;

  -- B2: column-level grant only: anon may read closed_date and reason, never created_by
  if to_regclass('public.closed_dates') is not null then
    if not has_column_privilege('anon', 'public.closed_dates', 'closed_date', 'SELECT')
       or not has_column_privilege('anon', 'public.closed_dates', 'reason', 'SELECT') then
      v_fail := v_fail || ' anon lacks SELECT on closed_dates.closed_date/reason;';
    end if;
    if has_column_privilege('anon', 'public.closed_dates', 'created_by', 'SELECT')
       or has_column_privilege('authenticated', 'public.closed_dates', 'created_by', 'SELECT') then
      v_fail := v_fail || ' anon/authenticated can read closed_dates.created_by;';
    end if;
  end if;

  if v_fail <> '' then
    raise exception 'TEST47 FAILED:%', v_fail;
  end if;

  raise notice 'TEST47 PASSED: RLS enabled and anon privilege-free on % V3 table(s) (closed_dates: anon SELECT only)', v_checked;
end;
$$;

reset role;

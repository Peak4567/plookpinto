-- ============================================================================
-- Seed Super Admin & Admin Team
-- Matches refweb UI (#1 Dashboard.png & #9 Admin Management.png)
-- ============================================================================

DO $$
DECLARE
  v_admin_id uuid := 'ec4f1cfb-7dbe-40fa-9f75-e09875d24fdf'::uuid;
  v_email text := 'plookpinto@admin.com';
  v_pass text := 'admin123';
BEGIN
  -- 1) Create in auth.users with proper username in raw_user_meta_data
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = v_email) THEN
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
      is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
    ) VALUES (
      v_admin_id,
      '00000000-0000-0000-0000-000000000000',
      v_email,
      crypt(v_pass, gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      '{"username":"plookpinto_admin","first_name":"PlookPinto","last_name":"Administrator"}',
      now(),
      now(),
      'authenticated',
      'authenticated',
      false, '', '', '', ''
    );
  ELSE
    SELECT id INTO v_admin_id FROM auth.users WHERE email = v_email;
    UPDATE auth.users 
    SET encrypted_password = crypt(v_pass, gen_salt('bf')), email_confirmed_at = now()
    WHERE id = v_admin_id;
  END IF;

  -- 2) auth.identities for GoTrue password authentication
  DELETE FROM auth.identities WHERE user_id = v_admin_id;
  INSERT INTO auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_admin_id,
    jsonb_build_object('sub', v_admin_id::text, 'email', v_email, 'email_verified', true),
    'email',
    v_admin_id::text,
    now(),
    now(),
    now()
  );

  -- 3) Elevate to Super Admin in public.users
  UPDATE public.users
  SET level = 'admin', admin_role_id = 'super_admin', status = 'active', first_name = 'PlookPinto', last_name = 'Administrator'
  WHERE email = v_email;

  -- 4) Seed sample admin teammates from refweb/#9 Admin Management.png
  -- 4.1 อารยา ศรีสวัสดิ์ (Audit Manager)
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'araya@pinto.co.th') THEN
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
      is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
    ) VALUES (
      'a0000000-0000-0000-0000-000000000002'::uuid,
      '00000000-0000-0000-0000-000000000000',
      'araya@pinto.co.th',
      crypt('PintoAdmin2026!', gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      '{"username":"araya_audit","first_name":"อารยา","last_name":"ศรีสวัสดิ์"}',
      now(),
      now(),
      'authenticated',
      'authenticated',
      false, '', '', '', ''
    );
  END IF;
  DELETE FROM auth.identities WHERE user_id = 'a0000000-0000-0000-0000-000000000002'::uuid;
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (
    gen_random_uuid(),
    'a0000000-0000-0000-0000-000000000002'::uuid,
    jsonb_build_object('sub', 'a0000000-0000-0000-0000-000000000002', 'email', 'araya@pinto.co.th', 'email_verified', true),
    'email',
    'a0000000-0000-0000-0000-000000000002',
    now(), now(), now()
  );
  UPDATE public.users SET level = 'admin', admin_role_id = 'audit_manager', status = 'active' WHERE email = 'araya@pinto.co.th';

  -- 4.2 นิภา ใจดี (Finance)
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'nipha@pinto.co.th') THEN
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
      is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
    ) VALUES (
      'a0000000-0000-0000-0000-000000000003'::uuid,
      '00000000-0000-0000-0000-000000000000',
      'nipha@pinto.co.th',
      crypt('PintoAdmin2026!', gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      '{"username":"nipha_finance","first_name":"นิภา","last_name":"ใจดี"}',
      now(),
      now(),
      'authenticated',
      'authenticated',
      false, '', '', '', ''
    );
  END IF;
  DELETE FROM auth.identities WHERE user_id = 'a0000000-0000-0000-0000-000000000003'::uuid;
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (
    gen_random_uuid(),
    'a0000000-0000-0000-0000-000000000003'::uuid,
    jsonb_build_object('sub', 'a0000000-0000-0000-0000-000000000003', 'email', 'nipha@pinto.co.th', 'email_verified', true),
    'email',
    'a0000000-0000-0000-0000-000000000003',
    now(), now(), now()
  );
  UPDATE public.users SET level = 'admin', admin_role_id = 'finance', status = 'active' WHERE email = 'nipha@pinto.co.th';

  -- 4.3 กิตติ พรหมมา (Support Staff)
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'kitti@pinto.co.th') THEN
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
      is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
    ) VALUES (
      'a0000000-0000-0000-0000-000000000004'::uuid,
      '00000000-0000-0000-0000-000000000000',
      'kitti@pinto.co.th',
      crypt('PintoAdmin2026!', gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      '{"username":"kitti_support","first_name":"กิตติ","last_name":"พรหมมา"}',
      now(),
      now(),
      'authenticated',
      'authenticated',
      false, '', '', '', ''
    );
  END IF;
  DELETE FROM auth.identities WHERE user_id = 'a0000000-0000-0000-0000-000000000004'::uuid;
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (
    gen_random_uuid(),
    'a0000000-0000-0000-0000-000000000004'::uuid,
    jsonb_build_object('sub', 'a0000000-0000-0000-0000-000000000004', 'email', 'kitti@pinto.co.th', 'email_verified', true),
    'email',
    'a0000000-0000-0000-0000-000000000004',
    now(), now(), now()
  );
  UPDATE public.users SET level = 'admin', admin_role_id = 'support_staff', status = 'suspended' WHERE email = 'kitti@pinto.co.th';

END $$;

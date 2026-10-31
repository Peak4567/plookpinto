-- ============================================================================
-- Migration: 20261026000100_pinto_agri_hub_admin_schema.sql
-- Description: Pinto Agri-Hub Granular Matrix RBAC, Cold-Chain Telemetry & KRI Rules
-- Reference: ADR 0004 & refweb screenshots (#1 through #9)
-- ============================================================================

BEGIN;

-- 1) Admin Roles & Department Registry
CREATE TABLE IF NOT EXISTS public.admin_roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.admin_roles (id, name, department)
VALUES
    ('super_admin',   'Super Admin',    'ฝ่ายบริหาร'),
    ('audit_manager', 'Audit Manager',  'ตรวจรับรองมาตรฐาน'),
    ('finance',       'Finance',        'การเงิน & บัญชี'),
    ('support_staff', 'Support Staff',  'ศูนย์บริการลูกค้า')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    department = EXCLUDED.department;

-- 2) 4-Dimensional Granular Permission Matrix per Module
CREATE TABLE IF NOT EXISTS public.admin_role_permissions (
    role_id TEXT NOT NULL REFERENCES public.admin_roles(id) ON DELETE CASCADE,
    module_key TEXT NOT NULL,
    can_read BOOLEAN DEFAULT false,
    can_write BOOLEAN DEFAULT false,
    can_approve BOOLEAN DEFAULT false,
    can_delete BOOLEAN DEFAULT false,
    PRIMARY KEY (role_id, module_key)
);

-- Seed Permissions for All 11 Modules
-- Modules: dashboard, products, stores, store_audit, finance, reviews_ai, chat, slips, admins, issues, kri

-- Super Admin: Full Access across all modules
INSERT INTO public.admin_role_permissions (role_id, module_key, can_read, can_write, can_approve, can_delete)
SELECT 'super_admin', m, true, true, true, true
FROM unnest(ARRAY[
    'dashboard', 'products', 'stores', 'store_audit', 'finance', 
    'reviews_ai', 'chat', 'slips', 'admins', 'issues', 'kri'
]) AS m
ON CONFLICT (role_id, module_key) DO UPDATE SET
    can_read = true, can_write = true, can_approve = true, can_delete = true;

-- Audit Manager: Matches refweb/#9 Admin Management.png
INSERT INTO public.admin_role_permissions (role_id, module_key, can_read, can_write, can_approve, can_delete)
VALUES
    ('audit_manager', 'dashboard',   true,  false, false, false),
    ('audit_manager', 'products',    true,  true,  true,  false),
    ('audit_manager', 'stores',      true,  true,  true,  false),
    ('audit_manager', 'store_audit', true,  true,  true,  true),
    ('audit_manager', 'finance',     true,  false, false, false),
    ('audit_manager', 'reviews_ai',  true,  true,  false, false),
    ('audit_manager', 'chat',        true,  true,  false, false),
    ('audit_manager', 'slips',       true,  false, true,  false),
    ('audit_manager', 'admins',      false, false, false, false),
    ('audit_manager', 'issues',      true,  true,  false, false),
    ('audit_manager', 'kri',         true,  true,  true,  false)
ON CONFLICT (role_id, module_key) DO UPDATE SET
    can_read = EXCLUDED.can_read,
    can_write = EXCLUDED.can_write,
    can_approve = EXCLUDED.can_approve,
    can_delete = EXCLUDED.can_delete;

-- Finance Role
INSERT INTO public.admin_role_permissions (role_id, module_key, can_read, can_write, can_approve, can_delete)
VALUES
    ('finance', 'dashboard',   true,  false, false, false),
    ('finance', 'products',    true,  false, false, false),
    ('finance', 'stores',      true,  false, false, false),
    ('finance', 'store_audit', true,  false, false, false),
    ('finance', 'finance',     true,  true,  true,  false),
    ('finance', 'reviews_ai',  false, false, false, false),
    ('finance', 'chat',        true,  true,  false, false),
    ('finance', 'slips',       true,  true,  true,  false),
    ('finance', 'admins',      false, false, false, false),
    ('finance', 'issues',      true,  false, false, false),
    ('finance', 'kri',         true,  false, false, false)
ON CONFLICT (role_id, module_key) DO UPDATE SET
    can_read = EXCLUDED.can_read,
    can_write = EXCLUDED.can_write,
    can_approve = EXCLUDED.can_approve,
    can_delete = EXCLUDED.can_delete;

-- Support Staff Role
INSERT INTO public.admin_role_permissions (role_id, module_key, can_read, can_write, can_approve, can_delete)
VALUES
    ('support_staff', 'dashboard',   true,  false, false, false),
    ('support_staff', 'products',    true,  false, false, false),
    ('support_staff', 'stores',      true,  false, false, false),
    ('support_staff', 'store_audit', false, false, false, false),
    ('support_staff', 'finance',     false, false, false, false),
    ('support_staff', 'reviews_ai',  true,  false, false, false),
    ('support_staff', 'chat',        true,  true,  false, false),
    ('support_staff', 'slips',       false, false, false, false),
    ('support_staff', 'admins',      false, false, false, false),
    ('support_staff', 'issues',      true,  true,  false, false),
    ('support_staff', 'kri',         false, false, false, false)
ON CONFLICT (role_id, module_key) DO UPDATE SET
    can_read = EXCLUDED.can_read,
    can_write = EXCLUDED.can_write,
    can_approve = EXCLUDED.can_approve,
    can_delete = EXCLUDED.can_delete;

-- 3) Associate users with admin roles
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS admin_role_id TEXT REFERENCES public.admin_roles(id);

-- 4) Cold Chain Logistics & Telemetry Table
CREATE TABLE IF NOT EXISTS public.shipment_cold_chain_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    logistics_code TEXT NOT NULL UNIQUE,
    waybill_number TEXT NOT NULL UNIQUE,
    origin_shop_id INTEGER REFERENCES public.shops(id) ON DELETE SET NULL,
    origin_name TEXT NOT NULL,
    destination_hub TEXT NOT NULL,
    carrier_type TEXT NOT NULL,
    target_temp_min NUMERIC NOT NULL,
    target_temp_max NUMERIC NOT NULL,
    sensor_temp NUMERIC NOT NULL,
    status TEXT NOT NULL,
    recorded_at TIMESTAMPTZ DEFAULT now()
);

-- Seed Sample Cold-Chain Log Data (matching refweb/#5 Finance & Logistics.png)
INSERT INTO public.shipment_cold_chain_logs (
    logistics_code, waybill_number, origin_name, destination_hub, carrier_type, target_temp_min, target_temp_max, sensor_temp, status, recorded_at
)
VALUES
    ('LOG-8821', 'WB-26-104882', 'สวนป้าเพ็ญ เชียงใหม่', 'คลัง KRI บางนา', 'Cold-chain 4°C', 2, 4, 4.2, 'กำลังขนส่ง', now() - interval '20 minutes'),
    ('LOG-8819', 'WB-26-104871', 'วิสาหกิจชุมชนแม่ทา', 'ครัวบ้านสวน อารีย์', 'Cold-chain 4°C', 2, 4, 3.8, 'ส่งถึงแล้ว', now() - interval '2 hours'),
    ('LOG-8814', 'WB-26-104850', 'สมาร์ทฟาร์ม สุพรรณบุรี', 'โรงแรมริมปิง', 'Cold-chain 10°C', 8, 10, 11.6, 'อุณหภูมิเกินเกณฑ์', now() - interval '45 minutes'),
    ('LOG-8810', 'KER-7781203',  'กลุ่มนาอินทรีย์ยโสธร', 'คาเฟ่ใบชา', 'Kerry Express', 20, 25, 23.5, 'ส่งถึงแล้ว', now() - interval '4 hours'),
    ('LOG-8806', 'WB-26-104839', 'สวนลุงชัย จันทบุรี', 'คลัง KRI บางนา', 'Cold-chain 13°C', 10, 13, 12.4, 'รอรับสินค้า', now() - interval '10 minutes')
ON CONFLICT (logistics_code) DO NOTHING;

-- 5) KRI Threshold Configuration Table
CREATE TABLE IF NOT EXISTS public.kri_threshold_rules (
    key TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.kri_threshold_rules (key, category, title, value)
VALUES
    ('cold_chain_temp', 'logistics', 'การควบคุมห่วงโซ่ความเย็น (Cold Chain)', '{
        "leafy_temp_min": 2,
        "leafy_temp_max": 4,
        "tropical_temp_min": 10,
        "tropical_temp_max": 13,
        "alert_duration_minutes": 15
    }'::jsonb),
    ('freshness_quality', 'quality', 'เกณฑ์ความสดและคุณภาพ', '{
        "min_brix": 12.0,
        "max_bruise_percent": 5,
        "max_harvest_age_hours": 48
    }'::jsonb),
    ('return_policy', 'policy', 'เงื่อนไขการส่งคืนสินค้า', '{
        "claim_window_hours": 24,
        "full_refund_qc_fail": true,
        "farm_penalty_fee_percent": 3
    }'::jsonb)
ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    updated_at = now();

COMMIT;

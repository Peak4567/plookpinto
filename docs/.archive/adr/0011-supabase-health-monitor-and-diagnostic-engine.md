---
title: "0011: Supabase Health Monitor and Diagnostic Engine"
type: adr
status: accepted
tags:
  - adr
  - supabase
  - devops
  - diagnostics
created: 2026-10-27
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[DATABASE-HEALTH-SPEC]]"
  - "[[0010-supabase-live-database-integration-and-mock-decoupling]]"
  - "[[0013-supabase-permission-remediation-and-service-role-governance]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0011: Supabase Health Monitor and Diagnostic Engine

## Status
Accepted

## Context
During live platform testing, administrators encountered a PostgreSQL permission restriction (`permission denied for table users`) caused by missing `SELECT` grants on `public.users` for the `anon` / `authenticated` roles in Supabase. Furthermore, missing environment variables (such as `SUPABASE_SERVICE_ROLE_KEY`) could silently restrict administrative GoTrue operations without immediate diagnostic feedback.

The [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] Web Admin lacked a dedicated diagnostic view showing:
1. Whether the application is actively and successfully connected to the Supabase PostgreSQL cluster (`ppuuyzsyroexgoluabon.supabase.co`).
2. Real-time API round-trip latency (ping in milliseconds).
3. Table-level read/write permissions and live row counts across essential business entities (`users`, `shops`, `products`, `orders`, `system_settings`, `shipment_cold_chain_logs`) ([[GLOSSARY#Table Permission Diagnostics|Table Permission Diagnostics]]).
4. Actionable self-healing remediation instructions (e.g., exact copyable SQL statements) when database grants or environment variables fail ([[GLOSSARY#Actionable Self-Healing Guidance|Actionable Self-Healing Guidance]]).

The product owner explicitly decided to establish a dedicated, comprehensive [[GLOSSARY#Supabase & Database Health Monitor|Supabase & Database Health Monitor]] within the Admin Settings module. Detailed in [[DATABASE-HEALTH-SPEC|DATABASE-HEALTH-SPEC.md]].

## Decision
1. **Navigation & Dedicated View**:
   - Introduce a 4th navigation tab in `SettingsNav`: **"ระบบและฐานข้อมูล (Database & Infra)"** mapped to `/settings/database`.
   - Add a compact connection status pill (`Connected` / `Degraded` / `Disconnected`) to `SettingsNav` to provide instant health visibility across all settings sub-pages.
2. **Diagnostic Server Action (`src/app/actions/health.ts`)**:
   - Implement `getDatabaseHealthDiagnostics()` executing a 4-tier health audit:
     - **Tier 1 (Network & Endpoint)**: Ping test to Supabase REST endpoint measuring round-trip latency in milliseconds.
     - **Tier 2 (PostgreSQL Core Connectivity)**: Execution of an atomic query to verify live connection state.
     - **Tier 3 (Table Permission & Entity Audit)**: Direct query checks verifying `SELECT` permissions and live row counts for `public.users`, `public.shops`, `public.products`, `public.orders`, `public.system_settings`, and `public.shipment_cold_chain_logs`.
     - **Tier 4 (Service Role Key Readiness)**: Audit verifying whether `SUPABASE_SERVICE_ROLE_KEY` is configured in `.env.local` for privileged GoTrue Auth operations.
3. **Actionable Self-Healing Guidance**:
   - When any diagnostic test fails (e.g. `permission denied for table ...` or missing keys), the UI will not only display the technical error message and code, but will also provide a syntax-highlighted, copyable SQL snippet (e.g. `GRANT SELECT ON TABLE public.users TO anon, authenticated;`) or environment file snippet to enable immediate resolution.
4. **Trigger & Polling Strategy**:
   - The diagnostic check executes automatically on initial page load.
   - A manual **"ทดสอบการเชื่อมต่อใหม่ (Re-test Connection)"** button allows on-demand verification after applying fixes without continuous background polling overhead.

## Consequences
- Administrators and developers have transparent, instant visibility into the status of all Supabase database connections and table permissions.
- Database permission anomalies are caught and diagnosed immediately with copyable fix scripts.
- Eliminates guesswork regarding whether an empty screen is due to legitimate 0-row database state or a database connection/permission failure.

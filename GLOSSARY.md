---
title: "PlookPinto Domain Glossary"
type: dictionary
status: active
tags:
  - glossary
  - domain-model
created: 2026-10-20
updated: 2026-10-30
related:
  - "[[MOC]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# PlookPinto Domain Glossary

PlookPinto is an agricultural e-commerce platform connecting local farmers with consumers, featuring escrow-based payments, quality control, and store verification.

## Language

**Web Admin Dashboard**:
The centralized web portal used by administrators and staff to review stores, audit transactions, and manage platform settings. (Defined in [[0001-web-admin-architecture|ADR 0001]])
_Avoid_: Backoffice, control panel, staff portal

**Shop Review**:
The evaluation process where an admin inspects a farmer's application and identity documents to decide whether to approve or reject store opening. (Defined in [[0002-web-admin-scope-and-auth|ADR 0002]])
_Avoid_: Store approval, KYC check

**Shop Status**:
The lifecycle state of a shop application (`pending`, `approved`, `rejected`). (Defined in [[0002-web-admin-scope-and-auth|ADR 0002]])
_Avoid_: Vendor state, store condition

**Admin**:
A platform user possessing `level = 'admin'` with full governance authority across all 11 modules. (Defined in [[0001-web-admin-architecture|ADR 0001]], [[0002-web-admin-scope-and-auth|ADR 0002]])
_Avoid_: Superuser, root

**Staff**:
A platform user possessing `level = 'staff'` authorized to handle physical pickup, fulfillment verification, and operational order tasks. (Defined in [[0001-web-admin-architecture|ADR 0001]])
_Avoid_: Worker, operator, moderator

**User Status**:
The active state of an account (`active`, `suspended`). Suspended accounts have their sessions and devices revoked. (Defined in [[0005-user-management-and-theme-system|ADR 0005]])
_Avoid_: User ban, deactivated

**KRI (Key Risk Indicator)**:
Operational metrics and threshold alerts monitoring store delivery delays, inbound receiving quality, and return rates. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: SLA, penalty points

**Pinto Agri-Hub**:
The official title and interface identity for the centralized agricultural operations and produce distribution portal, managing quality control, cold chain logistics, vendor certification, and escrow transactions. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Pinto Admin, Backoffice, Control Panel

**Granular Matrix RBAC**:
The multi-tiered role and permission architecture governing admin access. Classifies users into functional roles (Super Admin, Audit Manager, Finance, Support Staff) and enforces 4-dimensional permission flags (`can_read`, `can_write`, `can_approve`, `can_delete`) across each of the 11 platform modules. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Single Admin, Flat RBAC, Role Strings

**Produce Catalog**:
The top-level agricultural product registry tracking produce SKUs, agricultural certifications (GAP, Organic Thailand, PGS, Q-Mark), cold-chain storage conditions (Cold-chain 2-4°C, 10°C, dry storage), and warehouse stock. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Product list, Store items, Inventory page

**Cold Chain Logistics**:
The temperature-controlled produce transit pipeline connecting farms to the KRI hub and end buyers, tracked via sensor telemetry, Waybill identifiers, and threshold violation alerts (> 15 mins outside bounds). (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Normal delivery, parcel tracking

**Payout Batch**:
A consolidated settlement cycle (e.g., weekly cutoff) aggregating cleared escrow amounts across multiple registered farms for batch approval and bank disbursement. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Single payout, instant payout

**Produce Claim**:
The formal dispute ticket filed by a buyer regarding product freshness, transit delay, or quality criteria violations (e.g., fruit bruising > 5%, low Brix), triggering an investigation, farm response, and potential escrow refund. (Defined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]])
_Avoid_: Support ticket, general complaint, bug report

**Platform User Directory**:
The centralized administration screen and directory (`/users`) displaying and managing all registered accounts on PlookPinto, including buyers, farmers, staff, and administrators, with status control and direct account creation. (Defined in [[0005-user-management-and-theme-system|ADR 0005]])
_Avoid_: User list, Member accounts, Customer base

**Account Level**:
The fundamental classification of a user account (`level` column in `public.users`): `user` (buyers & farmers), `staff` (operational hub personnel), and `admin` (management & department heads). (Defined in [[0005-user-management-and-theme-system|ADR 0005]])
_Avoid_: User tier, permission group

**Theme Mode**:
The client-side visual presentation theme of the Pinto Agri-Hub portal supporting three discrete options: `light` (high-contrast daytime white `#ffffff`), `dark` (deep navy/slate `#0c0e14`), and `system` (automatic OS preference synchronization). (Defined in [[0005-user-management-and-theme-system|ADR 0005]])
_Avoid_: Night switch, skin mode

**Flat Depth**:
The structural UI elevation pattern that establishes visual hierarchy exclusively through calibrated surface color tones (Layer 0 canvas to Layer 4 active states) and crisp 1px borders, with all drop shadows (`box-shadow`) strictly prohibited. (Defined in [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]])
_Avoid_: Drop shadow elevation, skeuomorphism, floating glow

**Saturation Bounding (200–500)**:
The color token constraint requiring all semantic accents (status badges, metrics, icons) to remain strictly within the 200–500 saturation and lightness range (e.g. `emerald-400/500`, `sky-400`, `amber-400`, `rose-400`), prohibiting neon or muddy hues. (Defined in [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]])
_Avoid_: Neon glow, high-saturation accents, oversaturated highlights

**Pure White Typography**:
The typographic standard in Dark Mode where all primary titles, KPIs, and emphasized data points are rendered in `#ffffff` (`text-white`) for maximum contrast and readability against dark charcoal surfaces. (Defined in [[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]])
_Avoid_: Off-white headers, grayed-out titles

**Clean Overview Header**:
The minimalist page header pattern for `/` that eliminates secondary actions (period dropdowns, export triggers) and generic subtitles, presenting only breadcrumbs and the primary title for focused operational review. (Defined in [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]])
_Avoid_: Busy header, cluttered action toolbar

**De-cluttered Authentication**:
The streamlined `/login` interface stripped of third-party social buttons, external bypass links, and redundant copyright footers, focusing exclusively on secure credentials input, remember-me persistence, and floating status indicators. (Defined in [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]])
_Avoid_: Social-first login, OAuth-dependent admin auth

**Global Header Streamlining**:
The system-wide elimination of multi-language toggle dropdowns from the top navigation bar, locking the web admin portal to its designated operational language. (Defined in [[0007-refweb20-clean-flat-dark-styling-and-decoupling|ADR 0007]])
_Avoid_: Per-page language switcher, multi-locale toggle

**Single-Theme Darklock**:
The design policy enforcing an exclusive dark presentation (`#101010` background) across all web admin modules and disabling Light Mode UI controls until formally commissioned. (Defined in [[0008-custom-dark-palette-and-collapsible-sidebar|ADR 0008]])
_Avoid_: Dual-theme toggle, forced light mode

**Collapsible Sidebar Navigation**:
The interactive administration navigation rail that animates smoothly between an expanded layout (`w-64`) with full module labels and a compact icon-only rail (`w-[68px]`) with indicator dots to maximize table and chart workspace. (Defined in [[0008-custom-dark-palette-and-collapsible-sidebar|ADR 0008]])
_Avoid_: Static sidebar, fixed full navigation

**Compact Quick Operational Actions**:
The top-level operational entry strip on the Overview dashboard featuring streamlined, single-line action cards (Farm Audits, Payment Slips, and Orders) designed for immediate 1-click administrative dispatch without pushing primary metrics down the page. (Defined in [[0009-compact-above-the-fold-overview-layout|ADR 0009]])
_Avoid_: Giant banner buttons, multi-line action cards, bottom-stacked shortcuts

**Above-the-Fold Overview Layout**:
The streamlined dashboard architectural layout that positions critical operational actions, primary KPI metrics, and weekly distribution charts directly within the user's initial viewport by eliminating verbose hero banners and narrative paragraphs. (Defined in [[0009-compact-above-the-fold-overview-layout|ADR 0009]])
_Avoid_: Text-heavy dashboard, scroll-dependent operational overview

**Live Database Integration**:
Direct data synchronization between the Admin Web actions and Supabase PostgreSQL tables without falling back to in-memory fixtures or synthetic seed records. (Defined in [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010]])
_Avoid_: Mock sync, simulated backend, synthetic persistence

**Mock Decoupling**:
The systematic removal of hardcoded client-side mockup arrays (such as `SEED_PLATFORM_USERS` or `SEED_ORDERS`) in favor of authentic database queries and clean empty-state UI handling. (Defined in [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010]])
_Avoid_: Fake data fallback, hybrid mock mode

**Privileged Admin Client**:
The server-side Supabase client instance configured with `SUPABASE_SERVICE_ROLE_KEY` to execute administrative tasks (such as GoTrue user creation and service-level data management) without client-side permission restrictions. (Defined in [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010]])
_Avoid_: Superuser script, raw bypass client

**Supabase & Database Health Monitor**:
The dedicated diagnostic subsystem and UI tab located at `/settings/database` providing real-time telemetry, network latency measurements, PostgreSQL connectivity status, and table-level permission validation for the Pinto Agri-Hub platform. (Defined in [[0011-supabase-health-monitor-and-diagnostic-engine|ADR 0011]])
_Avoid_: Status page, server dashboard, ping tool

**Table Permission Diagnostics**:
The automated validation routine verifying whether PostgreSQL table grants (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) and Row Level Security (RLS) policies permit authorized platform operations across core application tables. (Defined in [[0011-supabase-health-monitor-and-diagnostic-engine|ADR 0011]])
_Avoid_: Table check, schema audit

**Actionable Self-Healing Guidance**:
The operational error reporting pattern that presents exact root causes, error codes, and directly copyable SQL remediation scripts when database permission or connectivity failures are detected. (Defined in [[0011-supabase-health-monitor-and-diagnostic-engine|ADR 0011]])
_Avoid_: Generic error alert, stack trace dump

**Exclusive Route Active Matching**:
The routing logic pattern ensuring parent and nested routes (e.g., `/stores` vs `/stores/audits`) do not trigger concurrent active highlight states in navigation sidebars by explicitly disambiguating subpaths. (Defined in [[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges|ADR 0012]])
_Avoid_: Greedy prefix match, multi-active tabs

**Dynamic Telemetry Badges**:
Live numerical indicator badges on navigation items (e.g. Farm Audits, Payment Slips, Issue Claims) calculated dynamically from real-time database counts, automatically suppressed (`display: none`) when the count is zero. (Defined in [[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges|ADR 0012]])
_Avoid_: Hardcoded badge, static count pill, zero-count clutter

**Live Operational Notification Feed**:
The real-time notification list rendered in the global header bell dropdown derived exclusively from authentic database alerts (such as temperature breaches in `shipment_cold_chain_logs` and pending farm verifications in `shops`). (Defined in [[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges|ADR 0012]])
_Avoid_: Mock notification list, dummy alerts

**Table Privilege Grants**:
The explicit PostgreSQL access rights (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) assigned to standard roles (`anon`, `authenticated`) on application tables to allow Next.js server actions to read and mutate operational data without incurring 42501 permission denial errors. (Defined in [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013]])
_Avoid_: Open table bypass, indiscriminate root permissions

**Service Role Delegation**:
The security architecture pattern where administrative actions requiring elevated privileges (such as auth management and system-wide overrides) conditionally utilize the `SUPABASE_SERVICE_ROLE_KEY` on the server runtime, falling back safely to scoped table mutations when unconfigured. (Defined in [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013]])
_Avoid_: Hardcoded secret key, client-side master key

**Hybrid User Provisioning**:
The user onboarding strategy where account creation from the management portal attempts to register an official Supabase Auth user via `auth.admin.createUser()` when service-role credentials exist, while reliably falling back to direct insertion into `public.users` to prevent admin workflow disruption in restricted environments. (Defined in [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013]])
_Avoid_: Strict Auth dependency, manual SQL user creation

**Seed Transaction Baseline**:
The realistic, minimum viable dataset of orders, payment transactions, payout cycles, and dispute tickets provisioned in the database to enable immediate end-to-end operational verification across admin approval workflows without waiting for external buyer activity. (Defined in [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013]])
_Avoid_: Synthetic fixture mocking, dummy in-memory stubs

**KRI Timeframe Selector**:
The localized 3-option segmented pill control (`รายสัปดาห์`, `รายเดือน`, `รายปี`) embedded directly within the KRI Produce Receiving Chart header on the Overview screen (`/`), allowing instant switching between weekly, monthly, and yearly receiving trends without cluttering the global page header. (Defined in [[0014-overview-chart-timeframe-granularity|ADR 0014]])
_Avoid_: Global period dropdown, page-header date filter, multi-level date picker

**Sparse Bucket Padding**:
The chart data preparation pattern where complete chronological intervals (e.g., all 12 calendar months or 7 rolling weeks) are strictly initialized with zero tonnage, allowing unpopulated periods to render as flat, empty baselines ("ปล่อยโล่ง") while maintaining complete, evenly spaced X-axis scale labels. (Defined in [[0015-live-kri-chart-aggregation-and-sparse-bucket-padding|ADR 0015]])
_Avoid_: Missing bucket compression, irregular axis truncation, synthetic fill-in

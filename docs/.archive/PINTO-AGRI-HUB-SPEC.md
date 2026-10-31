---
title: "Specification: Pinto Agri-Hub Web Admin Dashboard"
type: spec
status: active
tags:
  - spec
  - pinto-agri-hub
  - rbac
  - cold-chain
created: 2026-10-21
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0004-pinto-agri-hub-ui-and-matrix-rbac]]"
  - "[[WEB-ADMIN-MASTER-PLAN]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Pinto Agri-Hub Web Admin Dashboard

`triage: ready-for-agent`
**Decided in:** [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004: Pinto Agri-Hub UI & Matrix RBAC]]  
**Related Documents:** [[WEB-ADMIN-MASTER-PLAN|Master Implementation Plan]], [[GLOSSARY|Domain Glossary]]  


## Problem Statement

The PlookPinto agricultural platform connects hundreds of smallholder Thai farmers across 284 communities with fresh-produce consumers and culinary businesses. Currently, platform operations lack a centralized, high-fidelity administrative web dashboard to govern multi-party operations. Administrators face several operational bottlenecks:
1. **Inefficient Farm & Quality Audits**: Evaluating farmer applications and certification credentials (GAP, Organic Thailand, PGS) involves cumbersome manual verification without specialized document inspection tools (zooming/rotation) or automated audit trails.
2. **Cold-Chain & Freshness Vulnerabilities**: Fresh produce requires strict cold-chain transit (2–4°C for leafy vegetables, 10–13°C for tropical fruits). Operations teams lack a unified telemetry view to identify sensor temperature violations and enforce inbound KRI acceptance thresholds (e.g. minimum Brix, bruising rates).
3. **High-Risk Financial Reconciliation**: Verifying bank transfer slips against order ledgers and executing weekly farmer payout disbursements manually introduces risks of duplicate payments, human error, and cash flow delays.
4. **Coarse Access Control**: The previous system only offered binary role distinctions, preventing specialized departments (Management, Audit, Finance, Customer Support) from operating under least-privilege boundaries with audit accountability.

## Solution

Build the **Pinto Agri-Hub Web Admin Dashboard** (`plookpinto-admin`), a production-ready Next.js 15 (App Router, React 19) web application directly integrating with the shared Supabase PostgreSQL database, Supabase Storage, and Realtime channels. 

The portal delivers:
1. **Branded Agri-Hub Interface**: A cohesive 4-category information architecture (ภาพรวม, การจัดการ, สื่อสาร, ระบบ) with a responsive dark navy sidebar (`#0b1120`) and emerald green accents (`#00875A`) mirroring stakeholder-approved UI designs.
2. **Granular Matrix RBAC**: Departmental role governance (Super Admin, Audit Manager, Finance, Support Staff) enforcing 4-dimensional CRUD permissions (`can_read`, `can_write`, `can_approve`, `can_delete`) across all 11 modules.
3. **Interactive Inspection Tools**:
   - **Dual-Pane Slip Inspector**: Side-by-side comparison of customer payment receipts against order ledger amounts with zoom/rotate controls.
   - **Farm Certification Viewer**: High-resolution document viewer for national IDs and agricultural certificates with mandatory rejection notes.
4. **Cold-Chain & Telemetry Monitoring**: Real-time vehicle tracking, Waybill management, sensor temperature alerts, and automated KRI inbound threshold scoring.
5. **Real-time Operational Channels**: Live Helpdesk inbox for farmer communication with quick-reply templates, customer claim dispute workflows, and scheduled weekly payout batch processing.

---

## User Stories

### Authentication & Granular Access Governance
1. As an administrative staff member, I want to authenticate via email and password on a dedicated login screen, so that I can access administrative features without requiring mobile phone OTP.
2. As a Super Admin, I want to view a matrix of all administrative users, their assigned roles, departments, and last login timestamps, so that I maintain full oversight of portal activity.
3. As a Super Admin, I want to toggle granular module permissions (`can_read`, `can_write`, `can_approve`, `can_delete`) for each role, so that department personnel only execute authorized actions.
4. As a Super Admin, I want the system to block me from demoting or suspending my own account or the sole remaining Super Admin, so that administrative lockouts are impossible.
5. As a Support Staff member, I want the system to hide or disable approval actions (e.g., payout releases, certification sign-offs), so that I cannot inadvertently execute financial or governance mutations.
6. As an unauthorized user or unauthenticated visitor, I want any request to dashboard routes to be redirected to `/login`, so that internal operational data remains strictly confidential.

### Dashboard & Operational Overview (Module 1)
7. As an administrator, I want to view high-level KPI cards (Total GMV, Today's KRI Inbound Tonnage, Registered Farming Communities, Urgent Pending Approvals), so that I can immediately gauge daily operational velocity.
8. As an administrator, I want to view a weekly bar chart comparing organic vs. seasonal produce inbound tonnage, so that I can track volume trends against hub capacity.
9. As an administrator, I want to inspect a live inbound feed of incoming farm produce with quality check status and storage temperature tags, so that I can anticipate sorting bottlenecks.
10. As an administrator, I want to click urgent notification badges or KPI cards to jump directly to the relevant review queue, so that critical tasks are prioritized.

### Produce Catalog & Stock Control (Module 2b)
11. As an Audit Manager, I want to view a searchable produce catalog showing SKU codes, produce names, origin farms, certifications, price/kg, and stock levels, so that I can supervise platform-wide inventory.
12. As an Audit Manager, I want to filter produce by agricultural certification standard (All, GAP, Organic Thailand, PGS, Q-Mark), so that I can verify compliance across vendor offerings.
13. As an operations staff member, I want to see the designated storage condition (Cold-chain 2–4°C, Cold-chain 10°C, Dry Storage, Room Temperature) for each produce item, so that warehouse handling rules are respected.
14. As an operations staff member, I want produce rows to highlight status indicators (Available, Pending QC, Low Stock), so that replenishment or inspection can be triggered promptly.

### Store & Farm Management (Module 2)
15. As an Audit Manager, I want to view all registered farms as summary cards displaying active product counts, agreed platform commission rates (e.g. 8% Fair-trade), and certifications, so that I can evaluate vendor performance.
16. As an administrator, I want to edit farm profile metadata and commission rates, so that customized commercial agreements can be maintained.
17. As an administrator, I want to temporarily suspend or close a farm store with a structured reason, so that non-compliant sellers cannot receive new orders.
18. As an administrator, I want to initiate a direct chat with a farm owner directly from their farm card, so that vendor inquiries can be resolved without navigating away.

### Farm Certification & Store Audits (Module 4)
19. As an Audit Manager, I want to view a queue of pending store applications and certification renewals showing certification numbers, issuing government bodies, and submission dates, so that pending audits are processed systematically.
20. As an Audit Manager, I want to open a high-resolution modal to zoom, pan, and rotate farmer national ID cards and land/farming certificates by 90 degrees, so that illegible or questionable documents can be scrutinized thoroughly.
21. As an Audit Manager, I want to approve a verified farm certification with a single action, so that the farm status is updated to `approved` and their produce catalog is unlocked for consumer purchase.
22. As an Audit Manager, I want to reject a non-compliant application with mandatory rejection notes, so that the applicant receives constructive feedback.
23. As a farmer applicant, I want to receive an instant push notification and inbox message when my store audit is approved or rejected, so that I am informed of my application status immediately.

### Order Fulfillment & Oversight
24. As an operations staff member, I want to view a centralized list of customer orders with customer names, delivery destinations, payment status, and order totals, so that fulfillment progress can be monitored.
25. As an operations staff member, I want to inspect order item breakdowns, scheduled pickup time slots, and handover logs, so that physical fulfillment delays are identified.

### Payment Slip & Top-up Verification (Module 8)
26. As a Finance officer, I want to view a dedicated queue of submitted bank transfer receipts showing order IDs, buyer names, payment banks, transfer amounts, order totals, and timestamps, so that unverified orders are processed rapidly.
27. As a Finance officer, I want a dual-pane inspection modal showing the uploaded slip image on one side and the order ledger on the other, so that I can visually verify amounts without switching windows.
28. As a Finance officer, I want the system to flag amount discrepancies automatically (e.g., Transfer ฿8,900 vs. Order ฿9,800), so that underpaid orders are halted before fulfillment.
29. As a Finance officer, I want to confirm verified slips with a single click, so that the transaction status moves to `completed` and escrow funds are acknowledged.
30. As a Finance officer, I want to reject invalid slips with structured rejection feedback, so that buyers are prompted to upload valid proof.

### Pinto Store Vendor Live Chat (Module 7)
31. As a Support Staff member, I want a split-pane helpdesk interface listing vendor conversations on the left with unread count badges and the active message thread on the right, so that vendor communication is handled smoothly.
32. As a Support Staff member, I want new vendor chat messages to appear in real-time via WebSockets without manual page refresh, so that conversational latency is eliminated.
33. As a Support Staff member, I want one-click Quick Reply buttons (e.g., "Received inspection documents", "Passed KRI inbound criteria", "Please provide additional slip"), so that common responses are dispatched instantly.
34. As a Support Staff member, I want to attach and send images directly inside the chat window, so that visual instructions can be exchanged with farmers.

### Customer Issue Claims & Dispute Resolution (Module 10)
35. As a Support Staff member, I want to view all customer claim tickets with ticket IDs, problem topics, customer names, involved farms, urgency levels (High, Medium, Low), and statuses, so that customer grievances are prioritized.
36. As a Support Staff member, I want to view claim details including customer evidence photos of damaged produce (e.g., bruising > 5%, transit delay > 6 hours), so that claims can be validated objectively.
37. As a Support Staff member, I want to trigger an escrow refund or replacement authorization from within the claim interface, so that valid disputes are resolved according to platform policy.

### KRI & Inbound Quality Rules (Module 11)
38. As an Audit Manager, I want to configure platform-wide Cold-Chain temperature thresholds (e.g. Leafy greens 2–4°C, Tropical fruits 10–13°C) and alert duration limits (> 15 minutes), so that environmental safeguards are dynamically calibrated.
39. As an Audit Manager, I want to configure freshness criteria (Minimum fruit Brix 12.0, Maximum bruising 5%, Maximum post-harvest age ≤ 48 hours), so that inbound receiving personnel maintain uniform quality benchmarks.
40. As an administrator, I want to review return and compensation policies (24-hour return claim window, 100% compensation on QC failure, 3% farm penalty fee), so that commercial dispute rules remain consistent.

### Finance, Cold-Chain Logistics & Payout Batches (Module 5)
41. As a Finance officer, I want to monitor active cold-chain transit vehicles with Logistics IDs, origin farms, destination hubs, temperature readings, and Waybill numbers, so that temperature violations are detected mid-transit.
42. As a Finance officer, I want the system to flag shipments whose temperatures exceed safety bounds (e.g., 11.6°C against a 10°C limit) with prominent visual warnings, so that perishable goods can be intercepted.
43. As a Finance officer, I want to view scheduled weekly Payout Batches (e.g., Cycle #44, ฿1,245,000 across 58 farms) showing total escrow due, so that bulk disbursements are reviewed prior to release.
44. As a Finance officer, I want to approve a payout cycle with a single batch action, so that cleared escrow funds are disbursed to registered farm bank accounts and logged in audit trails.
45. As a Finance officer, I want to export financial summaries, platform revenue, and payout records as CSV files, so that corporate accounting reconciliation can proceed offline.

### Website CMS, User Moderation & AI Configuration (Modules 3 & 6)
46. As an administrator, I want to view a table of registered platform users and suspend or unsuspend suspicious accounts, so that bad actors are swiftly isolated.
47. As an administrator, I want to configure application version policies (`latest_version`, `min_supported_version`) and toggle system maintenance mode, so that mobile clients can be directed gracefully during upgrades.
48. As an administrator, I want to update platform Terms of Service and Privacy Policy markdown text, so that legal requirements are kept current.
49. As an administrator, I want to moderate product customer reviews and hide defamatory or inappropriate entries, so that marketplace trust is preserved.
50. As an administrator, I want to adjust AI Assistant settings (Model selection, Temperature, System Prompts, daily user quotas) and store API keys securely in Supabase Vault, so that the AI shopping advisor remains performant and cost-controlled.

---

## Implementation Decisions

### Modules Built and Modified
- **New Web Admin Project**: Scaffolding `plookpinto-admin` using Next.js 15 (App Router, React 19), TypeScript 5.8+, Tailwind CSS, and shadcn/ui.
- **Root Monorepo Tooling**: Update `package.json` at project root with concurrent execution scripts (`dev:admin`, `build:admin`).
- **Database Migrations**: Add PostgreSQL schema extensions in `supabase/migrations/` for Granular RBAC, Cold-Chain telemetry, and KRI rules.

### Architectural & Security Decisions
- **Unified Portal with Granular Matrix RBAC**: Replace the flat `level = 'admin'` assumption with a multi-role governance system:
  - Roles: `Super Admin`, `Audit Manager`, `Finance`, `Support Staff`.
  - Permissions: 4 boolean flags (`can_read`, `can_write`, `can_approve`, `can_delete`) evaluated on each of the 11 modules.
  - Server-side Next.js Middleware and Server Actions enforce role permissions, blocking client tampering.
- **Client/Server Data Access Pattern**:
  - Privilege Mutations (approving shops, releasing payouts, modifying RBAC) run strictly via Next.js Server Actions using the Supabase Service Role client or Security Definer RPCs.
  - Read queries and real-time WebSocket subscriptions operate via `@supabase/ssr` with the administrator's JWT session.
  - Sensitive secrets (`SUPABASE_SERVICE_ROLE_KEY`, AI Vault keys) are strictly contained within server-side execution.
- **Information Architecture (4 Main Groups)**:
  - **ภาพรวม**: `/` (Dashboard overview, KPIs, Live Inbound feed)
  - **การจัดการ**: `/products` (Produce Catalog), `/stores` (Store Cards), `/stores/audits` (Certification Audits), `/orders` (Orders), `/slips` (Payment Slip Verification)
  - **สื่อสาร**: `/chat/stores` (Pinto Store Vendor Chat), `/chat/issues` (Produce Claim Tickets)
  - **ระบบ**: `/kri` (KRI Inbound & Freshness Rules), `/reports` (Finance, Cold-chain, Payout Schedule), `/settings` (Admin Management Matrix, Website CMS, AI Settings)

### Schema Additions

```sql
-- Role and Permission Matrix
CREATE TABLE public.admin_roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE public.admin_role_permissions (
    role_id TEXT REFERENCES public.admin_roles(id) ON DELETE CASCADE,
    module_key TEXT NOT NULL,
    can_read BOOLEAN DEFAULT false,
    can_write BOOLEAN DEFAULT false,
    can_approve BOOLEAN DEFAULT false,
    can_delete BOOLEAN DEFAULT false,
    PRIMARY KEY (role_id, module_key)
);

-- Cold Chain Telemetry & Waybill Tracking
CREATE TABLE public.shipment_cold_chain_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    logistics_code TEXT NOT NULL UNIQUE,
    waybill_number TEXT NOT NULL UNIQUE,
    origin_shop_id INTEGER REFERENCES public.shops(id),
    destination_hub TEXT NOT NULL,
    carrier_type TEXT NOT NULL,
    target_temp_min NUMERIC NOT NULL,
    target_temp_max NUMERIC NOT NULL,
    sensor_temp NUMERIC NOT NULL,
    status TEXT NOT NULL,
    recorded_at TIMESTAMPTZ DEFAULT now()
);

-- KRI Threshold Configuration
CREATE TABLE public.kri_threshold_rules (
    key TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now(),
    updated_by UUID REFERENCES auth.users(id)
);
```

---

## Testing Decisions

### Testing Philosophy & Seams
A good test exercises external behavior through the highest available public boundary rather than verifying internal implementation details or private component state.
- **Primary Seam (System Boundary)**: The Next.js App Router boundary (Server Actions and Route Handlers) invoked with authentic Supabase Auth session tokens.
- **Database RPC Seam**: PostgreSQL test harness in `supabase/tests/pglite/` executing SQL transactions against security definer functions (`admin_review_shop`, `admin_mark_payout_paid`, `confirm_payment`), verifying RLS policies and unauthorized access rejections.
- **Client E2E Seam**: Browser-level end-to-end testing verifying:
  1. Login authentication and route guarding redirects.
  2. Document viewer zoom and rotation controls.
  3. Side-by-side slip verification modal behavior and amount mismatch alerts.
  4. Real-time message reception in vendor live chat threads.

### Modules Tested
- **RBAC Guarding**: Verify non-admin or unauthorized role requests return 403 Forbidden on write/approve routes.
- **Shop Audit Flow**: Verify status transitions to `approved` or `rejected`, audit log creation, and push notification queue insertion.
- **Payment Slip Verification**: Verify amount matching logic, rejection handling, and escrow transaction confirmation.
- **KRI Telemetry Alerting**: Verify shipments with out-of-range sensor readings trigger alert state flags.
- **Payout Batches**: Verify batch aggregation, double-payout prevention, and adjustment application.

### Prior Art in Codebase
- `supabase/tests/pglite/smoke_47_qc.sql`: Validates QC acceptance, rejection reasons, and stock ledger adjustments.
- `supabase/tests/pglite/smoke_49_kri.sql`: Validates KRI calculation, date grouping, and tracking targets.
- `supabase/tests/pglite/smoke_45b_coupon_payout_fixes.sql`: Validates payout adjustments and escrow disbursement guards.

---

## Out of Scope

1. **Native Mobile App Modifications**: No functional code changes to Expo mobile applications in `plookpinto-frontend`, except consuming existing database tables and push notifications.
2. **Payment Gateway Settlement Automation**: Actual Automated Clearing House (ACH) or direct bank API integrations; payout cycles are recorded and batched in database state, with disbursement triggers handled via existing `plookpinto-backend`.
3. **Hardware Sensor Ingestion Pipelines**: Physical IoT edge firmware programming; the web admin consumes telemetry records persisted into `shipment_cold_chain_logs`.
4. **Third-Party Logistics Fleet Dispatch**: Route optimization and GPS turn-by-turn navigation algorithms for delivery drivers.

---

## Further Notes

- **Design System Consistency**: The web application will follow shadcn/ui design tokens using CSS variables customized for the Pinto Agri-Hub palette:
  - Sidebar: `#0b1120` (Dark Navy)
  - Brand Primary: `#00875A` (Deep Emerald)
  - Card & Surfaces: `#FFFFFF` and `#F8FAFC`
- **Asset Preservation**: UI icons, Pinto logos, and status badges from `refweb` will be structured in `public/assets/` to ensure 100% visual fidelity with the design references.

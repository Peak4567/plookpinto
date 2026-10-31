---
title: "0004: Pinto Agri-Hub Visual Alignment, Granular Matrix RBAC, and Cold-Chain Domain"
type: adr
status: accepted
tags:
  - adr
  - rbac
  - logistics
  - cold-chain
  - domain
created: 2026-10-21
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[PINTO-AGRI-HUB-SPEC]]"
  - "[[WEB-ADMIN-MASTER-PLAN]]"
  - "[[0002-web-admin-scope-and-auth]]"
  - "[[0005-user-management-and-theme-system]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0004: Pinto Agri-Hub Visual Alignment, Granular Matrix RBAC, and Cold-Chain Domain

## Status
Accepted

## Context
Following a comprehensive review of the production UI reference designs (`refweb/#1` through `#9`) against the initial [[WEB-ADMIN-MASTER-PLAN|WEB-ADMIN-MASTER-PLAN.md]] (which previously specified a single `admin` role and flat module-number navigation), several critical architectural improvements were identified and accepted:
1. The platform identity and visual layout is **[[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]]** (ระบบบริหารจัดการ & ตรวจสอบผลผลิต), featuring a dark navy sidebar (`#0b1120`) and emerald green accents (`#00875A`), organized into 4 distinct operational categories (ภาพรวม, การจัดการ, สื่อสาร, ระบบ).
2. The authorization model must support **[[GLOSSARY#Granular Matrix RBAC|Granular Matrix RBAC]]** as explicitly specified in UI screen `#9 Admin Management`, replacing the preliminary single-admin model with department roles (`Super Admin`, `Audit Manager`, `Finance`, `Support Staff`) and 4-dimensional permission flags (`can_read`, `can_write`, `can_approve`, `can_delete`) across all 11 modules.
3. Agricultural domain specializations require first-class representation:
   - "[[GLOSSARY#Produce Catalog|Produce Catalog]]" (`/products`) elevated to a primary management route with certification standards (GAP, Organic, PGS, Q-Mark) and cold-chain storage conditions.
   - "[[GLOSSARY#Cold Chain Logistics|Cold Chain Logistics]]" tracking vehicles, sensor temperature readings, and Waybill identifiers.
   - "[[GLOSSARY#Payout Batch|Payout Batches]]" consolidating weekly farm settlements for batch approval.
   - "[[GLOSSARY#Produce Claim|Produce Claims]]" managing freshness, transit delay, and quality criteria disputes.
4. "Website CMS" and "AI Assistant Config" are consolidated under `/settings/*` sub-routes to maintain a clean 10-item sidebar while supporting all 11 modules.

Detailed in [[PINTO-AGRI-HUB-SPEC|PINTO-AGRI-HUB-SPEC.md]].

## Decision
1. **Navigation Hierarchy & Route Mapping**: Realign `plookpinto-admin` Next.js App Router paths to match `refweb`:
   - `/(dashboard)/page.tsx`: [1] Dashboard Overview
   - `/(dashboard)/products/page.tsx`: [2b] [[GLOSSARY#Produce Catalog|Produce Catalog]] (Produce, SKUs, Cold-chain temps, Stocks, Reviews)
   - `/(dashboard)/stores/page.tsx`: [2] Store & Farm Management
   - `/(dashboard)/stores/audits/page.tsx`: [4] Farm Certification Audits (GAP / Organic / PGS inspection)
   - `/(dashboard)/orders/page.tsx`: Orders Management
   - `/(dashboard)/slips/page.tsx`: [8] Payment Slip Verification (Side-by-side inspector)
   - `/(dashboard)/chat/stores/page.tsx`: [7] Pinto Store Vendor Live Chat
   - `/(dashboard)/chat/issues/page.tsx`: [10] [[GLOSSARY#Produce Claim|Produce Claim]] & Issue Tickets
   - `/(dashboard)/kri/page.tsx`: [11] [[GLOSSARY#KRI (Key Risk Indicator)|KRI Quality & Inbound Receiving Rules]]
   - `/(dashboard)/reports/page.tsx`: [5] Finance, Logistics & [[GLOSSARY#Payout Batch|Payout Batches]]
   - `/(dashboard)/settings/page.tsx`: [9] [[GLOSSARY#Granular Matrix RBAC|Granular Admin RBAC]], [3] CMS Policies, and [6] AI Assistant Settings.
2. **Database Schema Enhancements**:
   - Introduce `admin_roles` and `admin_role_permissions` to persist granular capability flags per module.
   - Introduce `shipment_cold_chain_logs` storing waybill numbers, carrier types, destination hubs, and telemetry temperatures.
   - Introduce `kri_threshold_rules` storing temperature tolerances, minimum Brix, and maximum bruise percentages.
3. **Permission Enforcement**: Next.js Server Actions and Supabase RPCs evaluate the active administrator's module permission (`can_write`, `can_approve`, `can_delete`) prior to executing mutations.

## Consequences
- The administrative interface completely mirrors the stakeholder-approved visual mockups in `refweb`.
- Full auditability and least-privilege security across different operational departments (Finance, Audit, Support).
- Concrete domain modeling for fresh agricultural produce, temperature logging, and quality compliance.

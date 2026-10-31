---
title: "0002: Web Admin Scope, Review Standards, and Unified Admin Role"
type: adr
status: accepted
tags:
  - adr
  - scope
  - kyc
  - auth
created: 2026-10-20
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0001-web-admin-architecture]]"
  - "[[0003-admin-auth-and-interface-standards]]"
  - "[[0004-pinto-agri-hub-ui-and-matrix-rbac]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0002: Web Admin Scope, Review Standards, and Unified Admin Role

## Status
Accepted

## Context
The user confirmed the operational requirements for the [[GLOSSARY#Web Admin Dashboard|Web Admin Dashboard]]:
1. All 11 modules specified in the system checklist are in scope for the complete web portal.
2. The user experience for [[GLOSSARY#Shop Review|Shop Review]] must provide high-fidelity document inspection (zooming and rotating farmer registration and national ID cards) and require mandatory rejection reasons.
3. Access control for the web portal is unified under the `admin` role (no separate staff portal on this web dashboard). A dedicated web login interface is required. (See also [[0003-admin-auth-and-interface-standards|ADR 0003]] and [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]]).
4. Review decisions must dispatch realtime alerts to vendor mobile devices.

## Decision
1. **Full 11-Module Scope**: Architecture and page hierarchy will directly reflect all 11 modules from the checklist:
   - Module 1: Dashboard (KPIs, Order & Revenue Charts)
   - Module 2: Store Management (List, Add, Edit, Delete, Promotions)
   - Module 3: Website CMS & Settings (Users, App Policies, App Versioning, Maintenance)
   - Module 4: Store Audit & Approvals (KYC Review, Approve/Reject Store Applications)
   - Module 5: Finance & Logistics (Escrow Reconciliation, Payouts, Shipping Data)
   - Module 6: Product Reviews & AI Assistant Configuration (Prompt, Model, OpenRouter Key)
   - Module 7: Chat System (Pinto Store & Vendor Discussions)
   - Module 8: Transfer & Top-up Verification (Automatic Webhooks & Slip Verification)
   - Module 9: Dedicated Admin Management (Admin Accounts, Audit Logs)
   - Module 10: Issue Reporting Chat (Dedicated Customer & Vendor Support)
   - Module 11: KRI & Delivery Rules (Inbound Receiving, Handover Times, QC Rules)
2. **Unified Admin RBAC**: Authentication uses Supabase Auth restricted strictly to accounts where `public.users.level = 'admin'`. Non-admin accounts attempting login are rejected by Next.js middleware and API route guards.
3. **Mandatory Audit Trail**: All approvals and rejections execute against PostgreSQL RPCs (`admin_review_shop`, etc.) requiring structured justification notes and triggering automated push notifications via `public.push_outbox` and `public.inbox`.

## Consequences
- Single role simplifies authorization logic while maintaining database-level security definer enforcement.
- Immediate mobile feedback loop for vendors when their stores or products are approved or rejected.

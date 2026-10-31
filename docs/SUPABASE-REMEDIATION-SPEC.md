---
title: "Technical Specification: Supabase Permission Remediation & Operational Baseline"
type: spec
status: active
tags:
  - spec
  - postgresql
  - rls
  - permissions
created: 2026-10-29
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0013-supabase-permission-remediation-and-service-role-governance]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Technical Specification: Supabase Permission Remediation & Operational Baseline

**Status**: Ready for Implementation  
**ADR Reference**: [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013: Supabase Permission Remediation]]  
**Domain Terms**: [[GLOSSARY#Table Privilege Grants|Table Privilege Grants]], [[GLOSSARY#Service Role Delegation|Service Role Delegation]], [[GLOSSARY#Hybrid User Provisioning|Hybrid User Provisioning]]  
**Target Systems**:
- Database: Supabase PostgreSQL (`ppuuyzsyroexgoluabon`)
- Admin Portal: Next.js 16.4.3 Turbopack (`plookpinto-admin`)


---

## 1. Objective & Requirements

Remediate all permission-blocked tables and provision realistic transaction baseline data in Supabase so that every administrative screen in the Pinto Agri-Hub portal is 100% operational with live read/write capabilities:
1. **Permission Remediation**:
   - Grant `SELECT, INSERT, UPDATE, DELETE` on `payments`, `payouts`, `ai_settings`, `legal_documents` to `anon` and `authenticated`.
   - Disable RLS on these 4 administrative tables.
2. **Hybrid User Provisioning (`/users`)**:
   - Refactor `createUserAction` in [`src/app/actions/users.ts`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/app/actions/users.ts) to gracefully provision into `public.users` when `SUPABASE_SERVICE_ROLE_KEY` is not present, without throwing unhandled Auth API errors.
3. **Transaction Baseline Data Seeding**:
   - Seed realistic operational records into empty tables:
     - `orders` & `order_items`: 1 order with status `pending_payment` (for `/slips` verification testing), 1 with `paid` / `completed`.
     - `payments`: 1 payment record matching the pending order.
     - `payouts`: 1 pending payout batch (for `/reports` approval testing).
     - `tickets`: 1 ticket with status `open` and 1 with `in_progress` (for `/chat/issues` dispute resolution testing).
     - `home_banners`: 1 active promotional banner.
     - `ai_settings`: Ensure baseline record with id 1 exists and is editable.
4. **Server Action & UI Alignment**:
   - In [`finance.ts`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/app/actions/finance.ts), ensure `payments` and `payouts` queries execute without permission errors and accurately compute GMV and net profit.
   - In [`settings.ts`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/app/actions/settings.ts), ensure `ai_settings` and `legal_documents` load and update directly against Supabase.
   - In [`health.ts`](file:///c:/Users/tatar/Projects/plookpinto/plookpinto-admin/src/app/actions/health.ts), expand `MONITORED_TABLES` to monitor `payments`, `payouts`, `ai_settings`, `legal_documents`, and `tickets`.
5. **Quality & Verification**:
   - All existing 220 tests plus new integration tests must pass.
   - Zero TypeScript compilation errors (`npx tsc --noEmit`).
   - Clean Next.js static build (`npm run build`).

---

## 2. Architecture & Implementation Plan

```
┌─────────────────────────────────────────────────────────────┐
│                 Pinto Agri-Hub Web Admin                     │
│  (/users, /orders, /slips, /reports, /settings/*, /chat/*)  │
└──────────────────────────────┬──────────────────────────────┘
                               │
                Next.js Server Actions (Node.js)
         (createClient / createAdminClient with fallback)
                               │
            ┌──────────────────┴──────────────────┐
            ▼                                     ▼
   [Public Admin Tables]               [Transaction Baseline]
 - payments (GRANTed)                - orders (pending/paid)
 - payouts (GRANTed)                 - order_items (linked)
 - ai_settings (GRANTed)             - payments (pending slip)
 - legal_documents (GRANTed)         - payouts (pending batch)
 - users (Hybrid Provisioning)       - tickets (dispute claims)
```

---

## 3. Negative Constraints (What NOT to Do)
- Do NOT commit sensitive API secret keys or service role keys directly to git repositories.
- Do NOT revert or overwrite existing user accounts or shop data in Supabase.
- Do NOT introduce any drop shadows (`box-shadow`) into UI components (Flat Design ADR 0008).
- Do NOT use in-memory mock arrays when database queries succeed.

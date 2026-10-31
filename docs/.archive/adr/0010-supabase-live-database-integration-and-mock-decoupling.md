---
title: "0010: Supabase Live Database Integration and Mock Decoupling"
type: adr
status: accepted
tags:
  - adr
  - supabase
  - database
  - backend
created: 2026-10-26
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[SUPABASE-INTEGRATION-SPEC]]"
  - "[[0001-web-admin-architecture]]"
  - "[[0011-supabase-health-monitor-and-diagnostic-engine]]"
  - "[[0013-supabase-permission-remediation-and-service-role-governance]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0010: Supabase Live Database Integration and Mock Decoupling

## Status
Accepted

## Context
During the platform audit, the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] Web Admin was discovered to have a hybrid and inconsistent data layer:
1. **User Management (`/users`)**: The server action `getPlatformUsers()` queried live rows from `public.users` (12 records), but artificially merged 5 hardcoded mock users (`SEED_PLATFORM_USERS`) into the returned dataset. When administrators attempted to alter user statuses or assign roles to these mock accounts, the actions threw errors because target IDs did not exist in PostgreSQL.
2. **Missing Service Role Key**: `createAdminClient()` defaulted to `NEXT_PUBLIC_SUPABASE_ANON_KEY` when `SUPABASE_SERVICE_ROLE_KEY` was missing from `.env.local`. Consequently, privileged Supabase GoTrue Auth calls (such as `auth.admin.createUser`) failed due to lack of administrative authorization.
3. **Pervasive Mock Pollution in Remaining Modules**:
   - Products (`/products`), Stores (`/stores`), Audits (`/stores/audits`), and Slips (`/slips`) appended or fell back to mock data arrays.
   - Orders (`/orders`), Financial Reports (`/reports`), Chat (`/chat/stores`), Issues (`/chat/issues`), CMS Settings (`/settings/cms`), and AI Settings (`/settings/ai`) were 100% disconnected from the database, operating entirely on in-memory fixtures despite the existence of corresponding tables (`orders`, `tickets`, `conversations`, `system_settings`, `ai_settings`) in Supabase.
4. **Empty State vs Mock Fallback**: Several tables currently contain 0 rows. Instead of gracefully rendering an empty state ("No orders yet"), the system previously defaulted to mock data, giving false impressions of system activity.

The product owner explicitly decided ("yes all") to eliminate mock arrays ([[GLOSSARY#Mock Decoupling|Mock Decoupling]]), connect all administrative features directly to the authentic Supabase PostgreSQL database ([[GLOSSARY#Live Database Integration|Live Database Integration]]), mandate the `SUPABASE_SERVICE_ROLE_KEY` ([[GLOSSARY#Privileged Admin Client|Privileged Admin Client]]), and structure the roadmap into a comprehensive specification and executable development tickets. Full details in [[SUPABASE-INTEGRATION-SPEC|SUPABASE-INTEGRATION-SPEC.md]].

## Decision
1. **Mock Decoupling Principle**:
   - Hardcoded seed arrays (`SEED_PLATFORM_USERS`, `SEED_ORDERS`, `DEFAULT_PRODUCE`, `SEED_ISSUES`, etc.) will be eliminated from application actions.
   - If a database query returns an empty set (`[]`), the UI must display a standard, styled Empty State instead of falling back to fake fixtures.
2. **Phased Execution**:
   - **Phase 1 (Immediate Focus)**: Platform User Directory (`/users` & `actions/users.ts`).
     - Remove `SEED_PLATFORM_USERS` entirely.
     - Enforce `SUPABASE_SERVICE_ROLE_KEY` for administrative user provisioning.
     - Direct query and mutation to `public.users` and GoTrue `auth.users`.
   - **Phase 2 (Catalog & Operations)**: Stores, Store Audits, Products.
   - **Phase 3 (Transactions & Logistics)**: Orders, Slips, Financial Reports & Cold-Chain Telemetry.
   - **Phase 4 (Engagement & Governance)**: Store Chat, Dispute Issues, CMS Policy, AI Assistant Settings, and Dashboard Overview live aggregation.
3. **Dual Client Architecture**:
   - **Standard Server Client (`createClient()`)**: Reads and user-scoped mutations leveraging cookie sessions.
   - **Privileged Admin Client (`createAdminClient()`)**: Backend server actions only, using `SUPABASE_SERVICE_ROLE_KEY` to administer GoTrue Auth, bypass restrictive RLS where appropriate, and record system audit logs.
4. **Specification & Ticket Decomposition**:
   - The architectural requirements are documented in [[SUPABASE-INTEGRATION-SPEC|SUPABASE-INTEGRATION-SPEC.md]].
   - Implementation tasks are broken down into granular, test-driven tickets in `docs/SUPABASE-INTEGRATION-TICKETS.md`.

## Consequences
- The admin dashboard reflects 100% genuine data from the Supabase PostgreSQL database.
- Actions (status toggling, role changes, user creation) operate deterministically with verifiable database transactions.
- Zero confusion between demo data and production accounts.
- Initial views on empty tables will show legitimate empty states until live traffic or seed migrations occur.

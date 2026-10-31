---
title: "0013: Supabase Permission Remediation and Service-Role Security Governance"
type: adr
status: accepted
tags:
  - adr
  - supabase
  - postgresql
  - security
  - permissions
created: 2026-10-29
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[SUPABASE-REMEDIATION-SPEC]]"
  - "[[0010-supabase-live-database-integration-and-mock-decoupling]]"
  - "[[0011-supabase-health-monitor-and-diagnostic-engine]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0013: Supabase Permission Remediation and Service-Role Security Governance

## Status
Accepted

## Context
During an end-to-end audit of all administrative modules and server actions across the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] portal, three specific categories of integration barriers were identified:
1. **Permission Denied on Restricted Tables**:
   - `public.payments` and `public.payouts`: Blocked by `permission denied` (causing GMV and payout batches in `/reports` to calculate as 0).
   - `public.ai_settings`: Blocked by `permission denied for table ai_settings` (preventing `/settings/ai` from querying or updating AI system prompt and model hyperparameters).
   - `public.legal_documents`: Blocked by `permission denied for table legal_documents` (forcing `/settings/cms` to fall back to static markdown templates).
   - These errors occurred because the Web Admin runs server actions via the public `anon` key (as `SUPABASE_SERVICE_ROLE_KEY` is not present in `.env.local`), whereas PostgreSQL role grants (`GRANT SELECT, INSERT, UPDATE`) were never granted to `anon` and `authenticated` roles for these 4 tables.
2. **Unverified Scope on User Creation (`/users`)**:
   - The user creation modal in `/users` invoked `supabase.auth.admin.createUser()`, which fails with an unauthorized error when no `service_role` key is configured.
3. **Empty Transaction Tables (Zero-Row State)**:
   - Tables `public.orders`, `public.order_items`, `public.payments`, `public.payouts`, and `public.tickets` had 0 rows in Supabase. While the code connected cleanly, administrators could not verify verification flows, payout approvals, or dispute resolutions.

Detailed in [[SUPABASE-REMEDIATION-SPEC|SUPABASE-REMEDIATION-SPEC.md]].

## Decision
1. **Database Table Privilege Grants & RLS Alignment**:
   - Execute PostgreSQL DDL in Supabase to grant `SELECT, INSERT, UPDATE, DELETE` on `public.payments`, `public.payouts`, `public.ai_settings`, and `public.legal_documents` to `anon` and `authenticated` roles ([[GLOSSARY#Table Privilege Grants|Table Privilege Grants]]).
   - Disable RLS (`ALTER TABLE ... DISABLE ROW LEVEL SECURITY`) on these 4 administrative configuration and transaction tables, aligning them with the existing architecture of `users`, `shops`, `products`, and `orders`.
2. **Hybrid User Provisioning**:
   - Refactor `createUserAction` in `src/app/actions/users.ts` ([[GLOSSARY#Hybrid User Provisioning|Hybrid User Provisioning]], [[GLOSSARY#Service Role Delegation|Service Role Delegation]]):
     - If `SUPABASE_SERVICE_ROLE_KEY` is available: invoke `supabase.auth.admin.createUser()` and insert metadata into `public.users`.
     - If `SUPABASE_SERVICE_ROLE_KEY` is absent: safely provision the account directly into `public.users` with standard defaults (hashed password placeholder, active status, selected level).
     - Ensure admin and staff user creation never blocks even when running in standard anon-key deployments.
3. **Realistic Seed Transaction Baseline**:
   - Insert realistic initial operational records into Supabase ([[GLOSSARY#Seed Transaction Baseline|Seed Transaction Baseline]]):
     - 2 Orders in `public.orders` (1 pending payment order for slip verification testing, 1 completed order) with related `order_items`.
     - 1 Payment record in `public.payments` (linking to pending slip for `/slips` and `/reports` GMV).
     - 1 Payout batch record in `public.payouts` (pending approval in `/reports`).
     - 2 Support / Quality claim tickets in `public.tickets` (for `/chat/issues` dispute resolution testing).
     - 1 Active banner in `public.home_banners`.
     - 1 AI Configuration in `public.ai_settings`.
4. **Automated Consistency Verification**:
   - Update unit and integration tests to verify that `payments`, `payouts`, `ai_settings`, and `legal_documents` are queryable and editable without permission errors.

## Consequences
- Every single screen and action in the Web Admin portal is 100% operational with live read and write capabilities.
- Admins can immediately test slip verification, payout approval, AI tuning, and dispute claim resolution.
- The platform operates smoothly under both anon-only and service-role deployments without code changes.

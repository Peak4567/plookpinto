---
title: "0001: Web Admin Architecture and Technology Stack"
type: adr
status: accepted
tags:
  - adr
  - architecture
  - frontend
  - database
created: 2026-10-20
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[WEB-ADMIN-MASTER-PLAN]]"
  - "[[0002-web-admin-scope-and-auth]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0001: Web Admin Architecture and Technology Stack

## Status
Accepted

## Context
The PlookPinto ecosystem consists of an Expo mobile app (`plookpinto-frontend`), an Express backend (`plookpinto-backend`), and a PostgreSQL database managed via Supabase with extensive SQL RPC functions and RLS policies. The team requires an administrative web portal ([[GLOSSARY#Web Admin Dashboard|Web Admin Dashboard]]) to manage 11 business modules, starting with store and product reviews/audits, user moderation, financial reconciliations, and platform configuration.

Detailed in [[WEB-ADMIN-MASTER-PLAN|WEB-ADMIN-MASTER-PLAN.md]].

## Decision
1. **Monorepo Structure**: Place the web admin application within `plookpinto-admin` inside the existing repository to share generated Supabase TypeScript types, database schemas, and developer tooling.
2. **Frontend & Fullstack Stack**: Build `plookpinto-admin` using **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, **shadcn/ui**, and **TanStack Table**.
3. **Data Access Pattern**: Connect directly to Supabase PostgreSQL using `@supabase/ssr` / `@supabase/supabase-js` for operational CRUD and RPC invocation (`admin_list_shop_requests`, `admin_review_shop`, `admin_set_user_status`, etc.). Use Next.js Server Actions with Supabase Service Role for privileged admin mutations, while delegating complex escrow payment processing to the dedicated `plookpinto-backend`. (See [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010]]).
4. **Authentication & RBAC**: Utilize Supabase Auth integrated with the existing `users.level` schema (`admin` and `staff`), secured via Next.js Middleware and database RPC permission guards (`app.require_admin()`, `app.require_staff()`). Later refined in [[0004-pinto-agri-hub-ui-and-matrix-rbac|ADR 0004]].

## Consequences
- Fast time-to-market by reusing existing tested SQL RPCs without duplicating 11 CRUD endpoints in Express.
- High security: sensitive credentials (`SUPABASE_SERVICE_ROLE_KEY`) remain strictly within Next.js server boundaries.
- Consistent developer experience across TypeScript, React, and Supabase across the entire codebase.

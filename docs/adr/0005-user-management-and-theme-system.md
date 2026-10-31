---
title: "0005: Platform User Management and Global Dark/Light Theme System"
type: adr
status: accepted
tags:
  - adr
  - users
  - theming
  - darkmode
created: 2026-10-22
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0004-pinto-agri-hub-ui-and-matrix-rbac]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0005: Platform User Management and Global Dark/Light Theme System

## Status
Accepted

## Context
As the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] dashboard matures, administrators require two fundamental operational capabilities:
1. **Comprehensive User Management (`/users`)**: Administrators need to manage all user accounts across the platform—not merely administrative colleagues in `/settings`, but also consumers, buyers, farmers, and operational staff ([[GLOSSARY#Platform User Directory|Platform User Directory]]). The system must support immediate account creation (adding new users with pre-configured credentials directly into Supabase Auth and `public.users`), searching, filtering by role/level ([[GLOSSARY#Account Level|Account Level]]) and status ([[GLOSSARY#User Status|User Status]]), and toggling suspension states without risk of super admin self-lockout.
2. **Global Dark / Light Theme System**: Operational staff and field auditors use the dashboard across varying ambient lighting environments (daylight outdoors, cold storage warehouses, night-shift logistics hubs). The portal requires a fluid, accessible theme engine allowing users to toggle between Light mode (`#ffffff`, `#f8fafc`), Dark mode (`#0b1120`, `#0f172a`, `#1e293b`), and automatic System matching ([[GLOSSARY#Theme Mode|Theme Mode]]), persisted in `localStorage` without flash of unstyled content (FOUC).

## Decision
1. **User Management Screen & Server Actions**:
   - Create a dedicated route `/(dashboard)/users/page.tsx` linked from the primary sidebar under "การจัดการ".
   - Implement tabbed classification:
     - All Users (ทั้งหมด)
     - General Users & Farmers (ผู้ใช้งาน & เกษตรกร - `level = 'user'`)
     - Staff & Administrators (เจ้าหน้าที่ & แอดมิน - `level = 'admin'`, `staff`)
   - Provide an Add User Modal (`createUserAction`) that validates input and registers the user directly via Supabase Admin / Service Role into `auth.users` and `public.users`, assigning `email_confirmed_at = now()` and initial status. (See [[0013-supabase-permission-remediation-and-service-role-governance|ADR 0013]] for fallback).
   - Enforce RBAC Safeguards: prevent non-super-admins from mutating admin levels, and block the last super admin from suspending or deleting themselves.
2. **Global Theme Engine Architecture**:
   - Implement `ThemeProvider` and `useTheme` hook supporting `light`, `dark`, and `system` modes.
   - Add inline theme hydration script in `layout.tsx` to read `localStorage.getItem('pinto_theme')` and immediately apply the `.dark` class to `document.documentElement`, preventing FOUC.
   - Introduce an interactive Sun/Moon micro-interaction toggle in the `Header` component and in the `/settings` interface.
   - Align Tailwind CSS v4 variables in `globals.css` to dynamically swap surface colors, borders, and text contrasts in `.dark`.

## Consequences
- Single pane of glass for all platform identity and account governance.
- Enhanced ergonomics and accessibility across all lighting conditions.
- Strict auditability and preservation of RBAC integrity across user mutations.

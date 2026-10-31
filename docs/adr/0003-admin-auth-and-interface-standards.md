---
title: "0003: Admin Authentication Credentials and Interface Standards"
type: adr
status: accepted
tags:
  - adr
  - auth
  - ui-ux
  - inspector
created: 2026-10-20
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0001-web-admin-architecture]]"
  - "[[0002-web-admin-scope-and-auth]]"
  - "[[AUTH-MIGRATION-DESIGN]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0003: Admin Authentication Credentials and Interface Standards

## Status
Accepted

## Context
Following the decision to enforce a single `admin` role for the [[GLOSSARY#Web Admin Dashboard|Web Admin Dashboard]], authentication credentials and UI layout standards for data-heavy and realtime modules (Modules 7, 8, 10) needed to be finalized. Full migration design in [[AUTH-MIGRATION-DESIGN|AUTH-MIGRATION-DESIGN.md]].

## Decision
1. **Email + Password Authentication**: The Web Admin portal will exclusively use Email + Password via Supabase Auth (differentiated from the consumer mobile app which uses Phone OTP, documented in [[OTP|OTP.md]]).
2. **Initial Admin Bootstrapping**: Provide an idempotent SQL seed script to create and elevate the first root administrator in `auth.users` and `public.users` (`level = 'admin'`).
3. **Side-by-Side Slip Verification (Module 8)**: Design an interactive dual-pane inspector showing the uploaded payment receipt/slip with zoom/rotate controls opposite the ledger/order details for instant approval or rejection.
4. **Unified Helpdesk Chat Inbox (Modules 7 & 10)**: Implement a split-pane ticketing interface (contact/store queue with unread badges on the left, live WebSocket chat thread on the right) covering vendor discussions and user support tickets.

## Consequences
- Desktop-friendly administrative access without requiring phone SMS OTP delivery.
- Streamlined operational workflows minimizing context-switching for auditing and support staff.

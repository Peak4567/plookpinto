---
title: "0007: Refweb20 Clean Flat Dark Styling and Decoupling"
type: adr
status: accepted
tags:
  - adr
  - ui-ux
  - minimal
  - refweb20
created: 2026-10-24
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[ANIQ-UI-FLAT-SPEC]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0007: Refweb20 Clean Flat Dark Styling and Decoupling

## Status
Accepted

## Context
Following stakeholder review of the latest visual reference (`refweb20/dashboardnew.png` and `refweb20/loginnew.png`), explicit cut-out markings (red X and strikethroughs) were provided to streamline the user interface across the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] portal.

The stakeholder confirmed the following design adjustments:
1. **Elimination of Multi-Language Dropdowns**: Remove the `[EN/TH]` language switcher from the Top Header across all pages (both `/login` and the dashboard layout) ([[GLOSSARY#Global Header Streamlining|Global Header Streamlining]]).
2. **Minimalist Overview Page Header (`/`)**: Remove the period filter dropdown (`[This Month ∨]`), the export button (`[Export]`), and the subtitle under "Overview" to maintain a clean breadcrumb + title layout ([[GLOSSARY#Clean Overview Header|Clean Overview Header]]).
3. **Focused Authentication Experience (`/login`)**: Strip out third-party social login buttons (Google & Apple) along with the "Or continue with" divider, remove the "Forgot your password?" link, remove the top-left logo, and remove the footer copyright ([[GLOSSARY#De-cluttered Authentication|De-cluttered Authentication]]). Retain exclusively the centered credentials card, "Remember me" checkbox, pure white pill Sign In button, top-right theme toggle, and dual floating toast status alerts.
4. **Exclusion of Template Mockup Widgets**: The giant red X over the reference dashboard content excludes generic template mockup widgets (such as weather forecast, personal clock, quick tasks, personal calendar, and mock donut charts). Pinto Agri-Hub's authentic agricultural domain metrics (GMV revenue, cold-chain telemetry, inbound quality tonnage, farm network metrics, Recharts weekly organic vs seasonal analytics, and recent produce inbound feeds) are retained and styled strictly in the Aniq-ui Dark Flat aesthetic ([[0006-aniq-ui-flat-design-and-darkmode-guidelines|ADR 0006]]).
5. **System-wide Dark Mode & Zero Drop Shadows**: Enforce the 5-layer surface color hierarchy (Canvas `#0c0e14`, Bars `#12151e`, Cards `#171a26`, Recessed `#1e2232`, Hover `#282e42`), pure white primary typography (`#ffffff`), saturation 200–500 badges, and complete zero-shadow (`box-shadow: none !important`) across all 18 routes.

## Decision
1. Update `src/app/(auth)/login/page.tsx` to remove the top-left branding, language selector, forgot-password link, social SSO buttons, and footer copyright.
2. Update `src/components/layout/header.tsx` to remove the language switcher dropdown.
3. Update `src/app/(dashboard)/page.tsx` to remove the period dropdown, export button, and subtitle from the page header.
4. Standardize all 18 routes to maintain strict flat depth and dark mode color parity.
5. Update unit test suites (`login.test.ts`, `layout.test.ts`, `dashboard.test.ts`) to enforce the clean removal of all struck-out items and verify zero regressions.

## Consequences
- High-efficiency, clutter-free user interface focused strictly on core agricultural operations and credentials authentication.
- Faster rendering and reduced DOM complexity across all dashboard screens.
- Full consistency with the stakeholder-approved `refweb20` specifications.

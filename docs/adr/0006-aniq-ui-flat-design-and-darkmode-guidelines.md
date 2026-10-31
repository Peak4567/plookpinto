---
title: "0006: Aniq-ui Flat Design System and Dark Mode Architecture"
type: adr
status: accepted
tags:
  - adr
  - ui-ux
  - flat-design
  - darkmode
created: 2026-10-23
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[ANIQ-UI-FLAT-SPEC]]"
  - "[[0005-user-management-and-theme-system]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0006: Aniq-ui Flat Design System and Dark Mode Architecture

## Status
Accepted

## Context
Following a design review based on user-provided reference images (Aniq-ui Design System), the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] dashboard requires a major UI styling transformation to achieve a sleek, modern, enterprise-grade flat aesthetic. Detailed specification in [[ANIQ-UI-FLAT-SPEC|ANIQ-UI-FLAT-SPEC.md]].

The stakeholder outlined strict design constraints:
1. **Never use pure black for background**: Pure `#000000` causes eye strain and OLED smearing; background must use deep neutral charcoal (`#0c0e14`).
2. **Limit saturation range between 200–500**: Accent, semantic, and badge colors must remain within the 200–500 saturation spectrum ([[GLOSSARY#Saturation Bounding (200–500)|Saturation Bounding]]) (e.g., `emerald-400`, `sky-400`, `amber-400`, `rose-400`). Fluorescent neon colors or muddy >600 dark shades are prohibited.
3. **Use pure white color for text**: Primary titles, headlines, KPI figures, and emphasized text in Dark Mode must use pure white `#ffffff` (`text-white`) for crisp readability ([[GLOSSARY#Pure White Typography|Pure White Typography]]).
4. **Never use shadows and go flat design**: All drop shadows (`box-shadow`, `shadow-*`) must be eliminated across the entire application ([[GLOSSARY#Flat Depth|Flat Depth]]).
5. **Always consider the depth of components**: Depth must be established solely through a 5-layer surface color hierarchy and crisp 1px borders (`border-white/[0.08]` or `border-slate-800`).
6. **Retain Agricultural Domain Content**: The dashboard layout adopts the Aniq-ui header, sidebar, and breadcrumbs, while preserving Pinto Agri-Hub's authentic agricultural operational data (GMV, cold-chain telemetry, KRI quality tonnage, farm community metrics, and Recharts weekly analytics).
7. **Allow the switch mode**: Seamless toggle between Dark, Light, and System modes with zero flash of unstyled content (anti-FOUC).

## Decision
1. **Layered Surface Elevation Hierarchy (Flat Depth)**:
   - **Layer 0 (Canvas)**: `#0c0e14`
   - **Layer 1 (Sidebar & Header)**: `#12151e` with `border-slate-800/80`
   - **Layer 2 (Cards, Modals & Panels)**: `#171a26` with `border-slate-800` or `border-white/[0.08]`
   - **Layer 3 (Inputs, Table Headers, Sub-widgets)**: `#1e2232` with `border-slate-700/60`
   - **Layer 4 (Active Navigation Pills, Hover Highlights)**: `#282e42` or `bg-white text-zinc-950` for high-impact CTA buttons
2. **Login Screen Overhaul (`/login`)**:
   - Recreate the login page to mirror Image 1: floating flat card, pure white sign-in button, subtle grid background, icon-prefixed recessed inputs, language/theme selectors, and dual toast indicators.
3. **Dashboard Layout & Overview Transformation (`/`)**:
   - Restyle header with global search shortcut (`Search... ⌘K`), language selector, theme toggle, and notification bell.
   - Refactor sidebar with clean section headers (`MAIN`, `ADMIN`, `OPS`), active flat capsule pills, and bottom logout.
   - Retain all Pinto Agri-Hub agricultural metrics and Recharts bar charts, styling them with flat 1px borders, zero shadows, pure white numbers, and saturation 200–500 status indicators.
4. **Theme Synchronization**:
   - Update `globals.css` to define flat design tokens and enforce `box-shadow: none !important` in dark mode.

## Consequences
- High-contrast, glare-free visual interface suitable for long operational shifts.
- Complete adherence to modern Flat Design without heavy drop shadow overhead.
- Consistent visual language across authentication, overview, and management modules.

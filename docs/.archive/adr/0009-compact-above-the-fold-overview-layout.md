---
title: "0009: Compact Above-the-Fold Overview Layout and Text Streamlining"
type: adr
status: accepted
tags:
  - adr
  - ui-ux
  - layout
  - dashboard
created: 2026-10-25
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
  - "[[0008-custom-dark-palette-and-collapsible-sidebar]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0009: Compact Above-the-Fold Overview Layout and Text Streamlining

## Status
Accepted

## Context
The [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] dashboard overview screen (`/`) previously placed primary operational action shortcuts at the very bottom of the page, below a verbose Hero Operational Banner, 4 KPI cards, and a weekly distribution chart. Consequently, administrators had to scroll extensively to reach key daily tasks (Farm Audits, Payment Slips, and Orders). Furthermore, the hero banner contained multi-sentence narrative copy that added vertical height without providing real-time actionable data.

To make the overview screen concise, focused, and immediately actionable within the initial viewport ([[GLOSSARY#Above-the-Fold Overview Layout|Above-the-Fold Overview Layout]]), the user specified:
1. Move operational shortcuts ([[GLOSSARY#Compact Quick Operational Actions|Compact Quick Operational Actions]]) to the very top.
2. Follow immediately with the primary operational metrics and charts.
3. Completely cut the verbose hero banner and narrative marketing text.
4. Streamline shortcut cards into compact, single-line actionable units.

## Decision
1. **Vertical Reordering**:
   - **Row 1**: Minimalist Header & Breadcrumbs (`Home > Dashboard` + `Overview / ภาพรวมศูนย์กระจายผลผลิต`).
   - **Row 2**: **Compact Quick Operational Actions** (`/stores/audits`, `/slips`, `/orders`) arranged in a 3-column responsive grid with single-line labels, compact icons, and hover indicators.
   - **Row 3**: **4 Flat KPI Stat Cards** (GMV Revenue ฿482,900, KRI Inbound Tonnage 14.8 ตัน, Active Farm Network 48 สวน, Inbound QC Pass Rate 98.4%).
   - **Row 4**: **Recharts Weekly Bar Chart** (Organic `#45B887` vs Seasonal `#70C8B0`, 2 cols) alongside **Live Inbound Feed** (1 col) in a balanced 2:1 grid.
2. **Elimination of Hero Banner**:
   - Completely remove the large hero card, descriptive paragraphs, and redundant marketing text to preserve vertical viewport space.
3. **Typography & Spacing Condensation**:
   - Reduce spacing between sections from `space-y-6` to tight `space-y-5`.
   - Ensure all critical controls, KPIs, and weekly volume charts are visible without excessive vertical scrolling.
4. **Testing & Verification**:
   - Update `src/__tests__/dashboard.test.ts` to reflect the new vertical hierarchy, compact shortcut styling, and the absence of the eliminated hero container.

## Consequences
- Administrators can dispatch daily audits, review payment slips, and manage incoming orders in 1 click immediately upon logging in.

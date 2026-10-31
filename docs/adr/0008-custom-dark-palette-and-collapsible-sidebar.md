---
title: "0008: Custom Dark Palette and Collapsible Sidebar Navigation"
type: adr
status: accepted
tags:
  - adr
  - darkmode
  - sidebar
  - ui-ux
created: 2026-10-25
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0006-aniq-ui-flat-design-and-darkmode-guidelines]]"
  - "[[0007-refweb20-clean-flat-dark-styling-and-decoupling]]"
  - "[[0009-compact-above-the-fold-overview-layout]]"
  - "[[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# 0008: Custom Dark Palette and Collapsible Sidebar Navigation

## Status
Accepted

## Context
Following stakeholder requirements for the [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] admin web portal, the design system requires a refined dark palette, single-theme darklock enforcement, and an interactive collapsible sidebar navigation:
1. **Dedicated Dark Theme Color Palette**:
   - **Main Background (Layer 0)**: `#101010`
   - **Sidebar / Header (Layer 1)**: `#151515`
   - **Card Background (Layer 2)**: `#191919`
   - **Elevated / Recessed Surface (Layer 3)**: `#202020`
   - **Hover / Active Surface (Layer 4)**: `#303030`
   - **Border / Divider**: `#2A2A2A`
   - **Primary Text**: `#F5F5F5`
   - **Secondary Text**: `#B8B8B8`
   - **Muted Text**: `#858585`
   - **Primary Button**: `#E5E5E5` (text `#101010`)
   - **Accent Palette**:
     - Blue: `#5B8DEF`
     - Green: `#45B887`
     - Mint: `#70C8B0`
     - Neutral Gray: `#A7A7A7`
     - Soft Rose: `#fb7185` (reserved for critical/warning alerts)
2. **Single-Theme Darklock**:
   - Light mode is temporarily deactivated and disabled until further commissioning ([[GLOSSARY#Single-Theme Darklock|Single-Theme Darklock]]).
   - Theme toggle controls are removed from the global header and login screen.
   - `<html class="dark">` is enforced system-wide.
3. **Collapsible Sidebar Navigation**:
   - A toggle button (`PanelLeft`) is integrated into the Top Header adjacent to the brand logo ([[GLOSSARY#Collapsible Sidebar Navigation|Collapsible Sidebar Navigation]]).

## Decision
1. Apply the precise `#101010` custom dark token map across `globals.css` and Tailwind theme configurations.
2. Disable the Light/Dark mode toggling switch, locking runtime theme state to dark.
3. Implement `isCollapsed` state with smooth CSS transitions (`w-64` expanded vs `w-[68px]` collapsed), persistent via `localStorage`.

## Consequences
- High-contrast, fatigue-free dark UI perfectly aligned with stakeholder color specifications.
- Workspace expansion for complex tables (Produce Catalog, Orders, Slips) via sidebar collapse.

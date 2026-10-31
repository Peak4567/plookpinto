---
title: "PlookPinto Knowledge Hub & Map of Content (MOC)"
type: hub
status: active
tags:
  - moc
  - index
  - architecture
created: 2026-10-30
updated: 2026-10-30
---

# PlookPinto Knowledge Hub & Map of Content (MOC)

ยินดีต้อนรับสู่ศูนย์กลางโครงข่ายความรู้ (Knowledge Graph) ของระบบ **PlookPinto**
ไฟล์นี้ทำหน้าที่เป็น **Hub Node** หลักของ Obsidian Vault สำหรับเชื่อมโยงสถาปัตยกรรม, การตัดสินใจทางเทคนิค (ADR), โดเมนคำศัพท์, และข้อกำหนดของระบบทั้งหมด

---

## 🧭 System Knowledge Map (Graph Topology)

```mermaid
graph TD
    MOC["[[MOC|🧭 Master MOC Hub]]"]

    %% Domain Cluster
    GLOSSARY["[[GLOSSARY|📚 Domain Glossary]]"]
    MOC --> GLOSSARY

    %% ADR Clusters
    subgraph ADRs ["🏛️ Architecture Decision Records (0001 - 0014)"]
        ADR01["[[0001-web-admin-architecture|0001: Web Admin Tech Stack]]"]
        ADR02["[[0002-web-admin-scope-and-auth|0002: Scope & Review Standards]]"]
        ADR03["[[0003-admin-auth-and-interface-standards|0003: Auth & Inspector Standards]]"]
        ADR04["[[0004-pinto-agri-hub-ui-and-matrix-rbac|0004: Agri-Hub & Matrix RBAC]]"]
        ADR05["[[0005-user-management-and-theme-system|0005: User Directory & Theme]]"]
        ADR06["[[0006-aniq-ui-flat-design-and-darkmode-guidelines|0006: Flat Design System]]"]
        ADR07["[[0007-refweb20-clean-flat-dark-styling-and-decoupling|0007: Refweb20 Flat Streamlining]]"]
        ADR08["[[0008-custom-dark-palette-and-collapsible-sidebar|0008: Custom Darklock & Sidebar]]"]
        ADR09["[[0009-compact-above-the-fold-overview-layout|0009: Compact Above-the-Fold Overview]]"]
        ADR10["[[0010-supabase-live-database-integration-and-mock-decoupling|0010: Supabase Live DB Integration]]"]
        ADR11["[[0011-supabase-health-monitor-and-diagnostic-engine|0011: Supabase Health Engine]]"]
        ADR12["[[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges|0012: Exclusive Routing & Badges]]"]
        ADR13["[[0013-supabase-permission-remediation-and-service-role-governance|0013: Permission Remediation & RLS]]"]
        ADR14["[[0014-overview-chart-timeframe-granularity|0014: Overview Chart Timeframe Granularity]]"]
    end

    MOC --> ADRs

    %% Technical Specs Cluster
    subgraph Specs ["📐 Technical Specifications & Design"]
        SPEC_MASTER["[[WEB-ADMIN-MASTER-PLAN|Master Plan: Pinto Agri-Hub]]"]
        SPEC_HUB["[[PINTO-AGRI-HUB-SPEC|Pinto Agri-Hub Spec]]"]
        SPEC_AUTH["[[AUTH-MIGRATION-DESIGN|Auth Migration Design]]"]
        SPEC_SUPLIVE["[[SUPABASE-INTEGRATION-SPEC|Supabase Integration Spec]]"]
        SPEC_SUPREM["[[SUPABASE-REMEDIATION-SPEC|Supabase Remediation Spec]]"]
        SPEC_HEALTH["[[DATABASE-HEALTH-SPEC|Database Health Monitor Spec]]"]
        SPEC_TELEMETRY["[[SIDEBAR-TELEMETRY-SPEC|Sidebar Telemetry Spec]]"]
        SPEC_FLAT["[[ANIQ-UI-FLAT-SPEC|Aniq Flat UI Design Spec]]"]
        SPEC_CHART["[[OVERVIEW-CHART-TIMEFRAME-SPEC|Overview Chart Timeframe Spec]]"]
        SPEC_ORDER["[[ORDER_FLOW_SPEC|Order Flow Spec]]"]
        SPEC_PAYMENT["[[PAYMENT_SPEC|Payment Escrow Spec]]"]
    end

    MOC --> Specs

    %% Operations & Execution Cluster
    subgraph Operations ["🚀 Execution Plans & Roadmaps"]
        PLAN_V3["[[PORT-V3-PLAN|Port V3 Comprehensive Plan]]"]
        PLAN_AUTHDEPLOY["[[AUTH-DEPLOY-STEPS|Auth Deploy Steps]]"]
        PLAN_OTP["[[OTP|OTP Verification Guide]]"]
        PLAN_OWNER["[[OWNER-TODO|Owner Operational Checklist]]"]
    end

    MOC --> Operations

    %% Cross Links
    ADR04 -.-> GLOSSARY
    ADR04 -.-> SPEC_HUB
    ADR06 -.-> SPEC_FLAT
    ADR10 -.-> SPEC_SUPLIVE
    ADR11 -.-> SPEC_HEALTH
    ADR12 -.-> SPEC_TELEMETRY
    ADR13 -.-> SPEC_SUPREM
    ADR14 -.-> SPEC_CHART
    SPEC_MASTER -.-> ADR01
    SPEC_MASTER -.-> ADR04
```

---

## 1. 📚 Domain Model & Vocabulary
ระบบ PlookPinto ยึดถือคำศัพท์มาตรฐานที่นิยามไว้อย่างเป็นทางการใน [[GLOSSARY|Domain Glossary]]:
- **Platform Identity**: [[GLOSSARY#Pinto Agri-Hub|Pinto Agri-Hub]] (ระบบบริหารจัดการ & ตรวจสอบผลผลิตการเกษตร)
- **Security & Roles**: [[GLOSSARY#Admin|Admin]], [[GLOSSARY#Staff|Staff]], [[GLOSSARY#Granular Matrix RBAC|Granular Matrix RBAC]], [[GLOSSARY#Privileged Admin Client|Privileged Admin Client]]
- **Operations & Logistics**: [[GLOSSARY#Produce Catalog|Produce Catalog]], [[GLOSSARY#Cold Chain Logistics|Cold Chain Logistics]], [[GLOSSARY#KRI (Key Risk Indicator)|KRI]], [[GLOSSARY#KRI Timeframe Selector|KRI Timeframe Selector]], [[GLOSSARY#Payout Batch|Payout Batch]], [[GLOSSARY#Produce Claim|Produce Claim]]
- **UI & Flat Design**: [[GLOSSARY#Flat Depth|Flat Depth]], [[GLOSSARY#Saturation Bounding (200–500)|Saturation Bounding]], [[GLOSSARY#Pure White Typography|Pure White Typography]], [[GLOSSARY#Single-Theme Darklock|Single-Theme Darklock]]
- **Data & Supabase**: [[GLOSSARY#Live Database Integration|Live Database Integration]], [[GLOSSARY#Mock Decoupling|Mock Decoupling]], [[GLOSSARY#Supabase & Database Health Monitor|Database Health Monitor]]

---

## 2. 🏛️ Architecture Decision Records (ADRs)

| ADR | ชื่อบันทึกการตัดสินใจ | สถานะ | โดเมนที่เกี่ยวข้อง | เอกสารเชื่อมโยง |
| :--- | :--- | :---: | :--- | :--- |
| [[0001-web-admin-architecture\|ADR 0001]] | Web Admin Tech Stack (Next.js 15 + Supabase) | `Accepted` | Architecture, Tech Stack | [[WEB-ADMIN-MASTER-PLAN]] |
| [[0002-web-admin-scope-and-auth\|ADR 0002]] | Full 11 Modules Scope & Document Review Standards | `Accepted` | Scope, KYC Review | [[WEB-ADMIN-MASTER-PLAN]] |
| [[0003-admin-auth-and-interface-standards\|ADR 0003]] | Email/Password Admin Auth & Dual-Pane Slip Inspector | `Accepted` | Auth, Slips, Chat | [[AUTH-MIGRATION-DESIGN]] |
| [[0004-pinto-agri-hub-ui-and-matrix-rbac\|ADR 0004]] | Pinto Agri-Hub Identity & Granular Matrix RBAC | `Accepted` | RBAC, Cold Chain, KRI | [[PINTO-AGRI-HUB-SPEC]], [[GLOSSARY]] |
| [[0005-user-management-and-theme-system\|ADR 0005]] | User Management Directory & Theme System | `Accepted` | Users, Theming | [[GLOSSARY]] |
| [[0006-aniq-ui-flat-design-and-darkmode-guidelines\|ADR 0006]] | Aniq-ui Flat Design System (Zero Shadows) | `Accepted` | Flat UI, Design System | [[ANIQ-UI-FLAT-SPEC]] |
| [[0007-refweb20-clean-flat-dark-styling-and-decoupling\|ADR 0007]] | Refweb20 Minimalist Clean Styling & Cutouts | `Accepted` | UI Refinement | [[ANIQ-UI-FLAT-SPEC]] |
| [[0008-custom-dark-palette-and-collapsible-sidebar\|ADR 0008]] | Custom Darklock (#101010) & Collapsible Sidebar | `Accepted` | Dark Mode, Navigation | [[GLOSSARY]] |
| [[0009-compact-above-the-fold-overview-layout\|ADR 0009]] | Compact Above-the-Fold Overview Layout | `Accepted` | Dashboard UX | [[GLOSSARY]] |
| [[0010-supabase-live-database-integration-and-mock-decoupling\|ADR 0010]] | Supabase Live DB Integration & Mock Decoupling | `Accepted` | Supabase, Data Layer | [[SUPABASE-INTEGRATION-SPEC]] |
| [[0011-supabase-health-monitor-and-diagnostic-engine\|ADR 0011]] | Supabase & Database Diagnostic Health Engine | `Accepted` | Diagnostics, DevOps | [[DATABASE-HEALTH-SPEC]] |
| [[0012-sidebar-exclusive-route-matching-and-live-telemetry-badges\|ADR 0012]] | Exclusive Route Matching & Dynamic Badges | `Accepted` | Sidebar, Telemetry | [[SIDEBAR-TELEMETRY-SPEC]] |
| [[0013-supabase-permission-remediation-and-service-role-governance\|ADR 0013]] | Permission Remediation & Service Role Governance | `Accepted` | PostgreSQL, Permissions | [[SUPABASE-REMEDIATION-SPEC]] |
| [[0014-overview-chart-timeframe-granularity\|ADR 0014]] | Overview Chart Timeframe Granularity (Weekly, Monthly, Yearly) | `Accepted` | Overview, Charts, Flat UI | [[OVERVIEW-CHART-TIMEFRAME-SPEC]] |

---

## 3. 📐 Technical Specifications & Design Docs

- **Master Plan**: [[WEB-ADMIN-MASTER-PLAN|Pinto Agri-Hub Web Admin Master Implementation Plan]]
- **Operational Specs**:
  - [[PINTO-AGRI-HUB-SPEC|Pinto Agri-Hub Operational & RBAC Spec]]
  - [[AUTH-MIGRATION-DESIGN|Supabase Auth Migration & Email/Password Architecture]]
  - [[SUPABASE-INTEGRATION-SPEC|Live Supabase Data Layer & Mock Decoupling Specification]]
  - [[SUPABASE-REMEDIATION-SPEC|PostgreSQL Permission Grants & Baseline Seed Data]]
  - [[DATABASE-HEALTH-SPEC|Database Diagnostic Engine & Realtime Latency Monitor]]
  - [[SIDEBAR-TELEMETRY-SPEC|Exclusive Route Matching & Live Badge Calculation]]
  - [[ANIQ-UI-FLAT-SPEC|Aniq-ui 5-Layer Flat Surface & Saturation Bounding Guide]]
  - [[OVERVIEW-CHART-TIMEFRAME-SPEC|Overview KRI Inbound Chart Timeframe Granularity Specification]]
  - [[ORDER_FLOW_SPEC|Agricultural Order & Delivery Flow Specification]]
  - [[PAYMENT_SPEC|Escrow Payment Reconciliation Specification]]

---

## 4. 🚀 Execution & Deployment Roadmaps

- [[PORT-V3-PLAN|Port V3 Master Execution Plan]]
- [[AUTH-DEPLOY-STEPS|Production Auth Deployment & SQL Migration Runbook]]
- [[OTP|SMS & Phone OTP Verification Implementation]]
- [[OWNER-TODO|Owner Task Checklist & Environment Readiness]]

---

## ⚡ Obsidian Dataview Queries (Optional Plugin)

```dataview
TABLE status AS "สถานะ", tags AS "Tags", created AS "วันที่บันทึก"
FROM #adr
SORT file.name ASC
```

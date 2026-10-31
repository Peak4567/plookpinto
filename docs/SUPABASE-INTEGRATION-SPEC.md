---
title: "Specification: Supabase Live Database Integration & Mock Decoupling"
type: spec
status: active
tags:
  - spec
  - supabase
  - live-db
  - mock-decoupling
created: 2026-10-26
updated: 2026-10-30
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[0010-supabase-live-database-integration-and-mock-decoupling]]"
---

[← กลับสู่หน้าสารบัญหลัก ([[MOC|Knowledge Hub / MOC]])]

# Specification: Supabase Live Database Integration & Mock Decoupling

`status: approved`  
**Decided in:** [[0010-supabase-live-database-integration-and-mock-decoupling|ADR 0010: Supabase Live Database Integration]]  
**Domain Terms:** [[GLOSSARY#Live Database Integration|Live Database Integration]], [[GLOSSARY#Mock Decoupling|Mock Decoupling]], [[GLOSSARY#Privileged Admin Client|Privileged Admin Client]]  
`target: plookpinto-admin`


---

## 1. Overview & Objectives

This specification details the comprehensive transition of the **Pinto Agri-Hub Web Admin Dashboard** (`plookpinto-admin`) from a hybrid/mock state to a 100% authentic **Live Database Integration** backed by Supabase PostgreSQL and GoTrue Auth.

### Core Objectives:
1. **Zero Mock Pollution (Mock Decoupling)**: Completely eradicate all hardcoded in-memory seed arrays (`SEED_PLATFORM_USERS`, `SEED_ORDERS`, `DEFAULT_PRODUCE`, `SEED_CONVERSATIONS`, etc.) across all 14 modules of the admin portal.
2. **Authentic Data Fidelity**: The web admin interface must reflect the exact rows, relations, and states present in the Supabase PostgreSQL database.
3. **Graceful Empty State Handling**: For database tables that currently contain zero records (e.g., `orders`, `tickets`), the application must display a clear, structured empty state rather than masking reality with synthetic records.
4. **Administrative Security & Key Hierarchy**: Properly integrate `SUPABASE_SERVICE_ROLE_KEY` to empower the Privileged Admin Client for GoTrue Auth management and administrative mutations while maintaining safety against unauthorized exposure.
5. **Phase 1 Priority Execution**: Immediate end-to-end implementation and verification of the **Platform User Directory** (`/users`).

---

## 2. Supabase Client Architecture & Environment Setup

The application employs a 3-tier client architecture:

```
┌────────────────────────────────────────────────────────┐
│                   Browser UI Client                    │
│   src/lib/supabase/client.ts (Anon Key)                │
│   - Manages active user session in cookies/local       │
└──────────────────────────┬─────────────────────────────┘
                           │
┌──────────────────────────▼─────────────────────────────┐
│                 Server Action Client                   │
│   src/lib/supabase/server.ts (Cookie Auth + RLS)       │
│   - Handles authenticated queries under user context   │
└──────────────────────────┬─────────────────────────────┘
                           │
┌──────────────────────────▼─────────────────────────────┐
│                Privileged Admin Client                 │
│   src/lib/supabase/admin.ts (SUPABASE_SERVICE_ROLE_KEY)│
│   - Used exclusively in trusted Server Actions         │
│   - Provisions GoTrue users (auth.admin.createUser)    │
│   - Performs administrative updates & audit logging   │
└────────────────────────────────────────────────────────┘
```

### Environment Variable Requirements (`plookpinto-admin/.env.local`):
```env
NEXT_PUBLIC_SUPABASE_URL=https://ppuuyzsyroexgoluabon.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q
SUPABASE_SERVICE_ROLE_KEY=ey... [Required for Privileged Admin Client]
```

---

## 3. Detailed Module Specifications

### Phase 1: Platform User Directory (`/users`) — [P0 Priority]

#### Database Schema Bindings:
- **Primary Table**: `public.users`
  - Columns: `id`, `username`, `email`, `first_name`, `last_name`, `phone`, `level`, `admin_role_id`, `status`, `wallet_balance`, `created_at`, `avatar_url`, `auth_user_id`, `updated_at`.
- **Joined Relations**:
  - `admin_roles:admin_role_id (name, department)`
  - `shops (id, shop_name, user_id)` (to identify farmers and store owners)
- **Auth Provider**: Supabase GoTrue `auth.users`

#### Server Actions Contract (`src/app/actions/users.ts`):

1. **`getPlatformUsers()`**:
   - Query: `supabase.from("users").select(...)` ordered by `id ASC`.
   - Shop Mapping: Fetch `shops` and associate `shop_name` to corresponding `user_id`.
   - **Crucial Rule**: Delete `SEED_PLATFORM_USERS`. Never merge mock users into the database query result.
   - Return: `{ data: PlatformUserRecord[], error: string | null }`.
   - On DB error: Return `{ data: [], error: error.message }` to allow UI error banner presentation.

2. **`createPlatformUserAction(payload: NewUserPayload)`**:
   - Validation: Validate required email format, password length (>= 6 chars), and mandatory first/last names via `validateNewUserPayload(payload)`.
   - Step 1 (GoTrue Auth): Invoke `adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { ... } })`.
   - Step 2 (`public.users` Upsert): Upsert the record into `public.users` linking `auth_user_id` and setting `level`, `admin_role_id`, and `status: 'active'`.
   - Cache Revalidation: Trigger `revalidatePath("/users")` and `revalidatePath("/settings")`.
   - Return: `{ success: boolean, error: string | null }`.

3. **`updateUserStatusAction(actorEmail: string, targetUserId: number, newStatus: AccountStatus)`**:
   - Verify actor exists and has appropriate administrative authority.
   - If target user has `level === 'admin'`, enforce `canModifyAdmin` safeguards (prevent suspending the last Super Admin).
   - Execute: `adminClient.from("users").update({ status: newStatus, updated_at }).eq("id", targetUserId)`.
   - Cache Revalidation: `revalidatePath("/users")`.

4. **`updateUserRoleAction(actorEmail: string, targetUserId: number, newLevel: AccountLevel, newRoleId?: string)`**:
   - Verify actor is Super Admin (`admin_role_id === 'super_admin'`).
   - If demoting a Super Admin, verify count of remaining active Super Admins > 1.
   - Execute: `adminClient.from("users").update({ level: newLevel, admin_role_id: newRoleId, updated_at }).eq("id", targetUserId)`.
   - Cache Revalidation: `revalidatePath("/users")` and `revalidatePath("/settings")`.

#### User Interface (`src/app/(dashboard)/users/page.tsx`):
- Compute KPI cards dynamically from the live `users` array (Total Users, Farmers/Buyers, Staff/Admins, Suspended).
- When `users.length === 0` and not loading, render the empty state:
  ```tsx
  <tr>
    <td colSpan={7} className="py-12 text-center text-slate-400">
      ไม่พบข้อมูลผู้ใช้งานในระบบ Supabase
    </td>
  </tr>
  ```
- Instant UI refresh via `loadData()` after successful creation, status toggle, or role change.

---

### Phase 2: Catalog & Vendor Management (`/products`, `/stores`, `/stores/audits`, `/kri`)

| Module | Route | Action File | DB Table(s) | Implementation Directives |
|---|---|---|---|---|
| **Products** | `/products` | `actions/products.ts` | `public.products` | Eliminate `DEFAULT_PRODUCE`. Calculate stock metrics (total SKUs, low stock) dynamically from live product rows. |
| **Stores** | `/stores` | `actions/stores.ts` | `public.shops`, `public.users` | Eliminate `SEED_STORES`. Map real store statuses (`pending`, `approved`, `rejected`) and link owners. |
| **Store Audits** | `/stores/audits` | `actions/audits.ts` | `public.shops` | Query `shops` where `status = 'pending'`. Eliminate `DEFAULT_AUDITS`. Render clean empty state when no pending applications exist. |
| **KRI Rules** | `/kri` | `actions/kri.ts` | `public.kri_threshold_rules` | Maintain 100% live queries and verify schema integrity. |

---

### Phase 3: Transactions & Fulfillment (`/orders`, `/slips`, `/reports`)

| Module | Route | Action File | DB Table(s) | Implementation Directives |
|---|---|---|---|---|
| **Orders** | `/orders` | `actions/orders.ts` | `public.orders`, `public.order_items` | Replace `SEED_ORDERS` with live query joining `orders` and `order_items`. Render structured Empty State when orders table is empty. Implement `updateOrderStatusAction` targeting `orders.status`. |
| **Payment Slips** | `/slips` | `actions/slips.ts` | `public.orders`, `public.payments` | Query orders awaiting verification (`status = 'pending'`). Eliminate `SEED_SLIPS`. Implement verification action updating `escrow_status` and `status`. |
| **Financial Reports** | `/reports` | `actions/finance.ts` | `public.payments`, `public.payouts`, `public.shipment_cold_chain_logs` | Replace static `SUMMARY_DATA` and `SEED_SHIPMENTS` with live aggregates from `payments` (GMV calculation) and `shipment_cold_chain_logs`. |

---

### Phase 4: Communications, CMS, AI & Overview (`/chat/*`, `/settings/*`, `/`)

| Module | Route | Action File | DB Table(s) | Implementation Directives |
|---|---|---|---|---|
| **Store Chat** | `/chat/stores` | `actions/chat.ts` | `public.conversations`, `public.messages` | Replace `SEED_CONVERSATIONS` & `SEED_MESSAGES` with Supabase queries. Implement real message dispatch via `messages` table insert. |
| **Issues Tickets** | `/chat/issues` | `actions/issues.ts` | `public.tickets`, `public.orders` | Query `tickets` joined with `orders`. Eliminate `SEED_ISSUES`. |
| **CMS & Moderation** | `/settings/cms` | `actions/settings.ts` | `public.system_settings`, `public.product_reviews` | Read and write version policy to `system_settings` (id=1). Moderate reviews directly in `product_reviews`. Eliminate `SEED_POLICY` & `SEED_REVIEWS`. |
| **AI Settings** | `/settings/ai` | `actions/settings.ts` | `public.ai_settings` | Read and update prompt, model, temperature, and quotas in `ai_settings` (row id=1). Eliminate `SEED_AI`. |
| **Dashboard Overview** | `/` | `(dashboard)/page.tsx` | Multiple tables | Transform client component to fetch live KPI stats (total products, registered farms, active users, orders) via a consolidated overview action. |

---

## 4. Verification and Acceptance Criteria

1. **User Module Verification (`/users`)**:
   - `getPlatformUsers()` returns exactly 12 records (matching the current count of `public.users` in Supabase). Zero seed accounts (IDs 101–105) appear in the table.
   - Status toggle on any user persists directly to PostgreSQL (`status = 'suspended'` or `status = 'active'`).
   - Role change on an admin or user persists directly to `public.users.level` and `admin_role_id`.
   - Creating a new user registers the account in GoTrue Auth and upserts into `public.users`.
2. **Regression & Safety**:
   - All existing automated unit tests (`npm run test` or `vitest`) pass.
   - TypeScript compilation succeeds without errors (`npx tsc --noEmit`).
   - System RBAC safeguards (protecting the last Super Admin) remain strictly enforced.

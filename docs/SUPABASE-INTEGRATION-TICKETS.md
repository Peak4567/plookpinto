# Development Tickets: Supabase Live Database Integration & Mock Decoupling

**Source Spec**: [`docs/SUPABASE-INTEGRATION-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/SUPABASE-INTEGRATION-SPEC.md)  
**ADR Reference**: [`docs/adr/0010-supabase-live-database-integration-and-mock-decoupling.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0010-supabase-live-database-integration-and-mock-decoupling.md)  
**Domain Terms**: [`GLOSSARY.md`](file:///c:/Users/tatar/Projects/plookpinto/GLOSSARY.md)  
**Status**: Ready for Implementation

---

## Ticket Summary Table

| Ticket ID | Title | Target Files | Priority | Status |
|:---|:---|:---|:---:|:---:|
| **TICK-DB-01** | Privileged Admin Client & Key Configuration | `src/lib/supabase/admin.ts`, `.env.local` | P0 (Blocker) | **Completed** |
| **TICK-DB-02** | User Management Live DB Connection & Mock Decoupling | `src/app/actions/users.ts`, `users/page.tsx` | P0 | **Completed** |
| **TICK-DB-03** | User Live Database Test Suite & Verification | `src/__tests__/users.test.ts` | P0 | **Completed** |
| **TICK-DB-04** | Products & Stores Live Catalog Decoupling | `actions/products.ts`, `actions/stores.ts`, `actions/audits.ts` | P1 | **Completed** |
| **TICK-DB-05** | Orders, Slips & Financial Reports Live Integration | `actions/orders.ts`, `actions/slips.ts`, `actions/finance.ts` | P1 | **Completed** |
| **TICK-DB-06** | Vendor Chat, Issues, CMS & AI Settings Live Sync | `actions/chat.ts`, `actions/issues.ts`, `actions/settings.ts` | P2 | **Completed** |
| **TICK-DB-07** | Dashboard Overview Live Aggregate Telemetry | `src/app/(dashboard)/page.tsx`, `actions/dashboard.ts` | P2 | **Completed** |

---

### Ticket 1: Privileged Admin Client & Key Configuration (`TICK-DB-01`)
- **Objective**: Ensure `createAdminClient()` properly detects `SUPABASE_SERVICE_ROLE_KEY` and falls back gracefully with an informative error if unconfigured.
- **Scope & Files**:
  - `plookpinto-admin/src/lib/supabase/admin.ts`
  - `plookpinto-admin/.env.local.example`
- **Tasks**:
  1. Update `src/lib/supabase/admin.ts` to explicitly check for `SUPABASE_SERVICE_ROLE_KEY`.
  2. If `SUPABASE_SERVICE_ROLE_KEY` is missing in a privileged context, log a clear warning rather than silently falling back to anon key without notice.
  3. Update `.env.local.example` documentation with instructions on obtaining the Service Role Key from the Supabase Project Dashboard.
- **Definition of Done**: `createAdminClient()` initializes with valid service credentials when supplied; server actions requiring administrative GoTrue API have necessary privileges.

---

### Ticket 2: User Management Live DB Connection & Mock Decoupling (`TICK-DB-02`)
- **Objective**: Connect the `/users` screen 100% to live Supabase database tables (`public.users`, `public.shops`, `public.admin_roles`), completely removing `SEED_PLATFORM_USERS`.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/users.ts`
  - `plookpinto-admin/src/app/(dashboard)/users/page.tsx`
  - `plookpinto-admin/src/lib/users/types.ts`
- **Tasks**:
  1. In `src/app/actions/users.ts`:
     - Completely delete the `SEED_PLATFORM_USERS` constant array.
     - Refactor `getPlatformUsers()` to query `public.users` directly, join `admin_roles`, map `shops` by `user_id`, and return the pure database records.
     - If database returns an error, return `{ data: [], error: error.message }` without falling back to fake users.
     - Ensure `createPlatformUserAction` safely handles GoTrue registration and `public.users` upsert with proper error message propagation.
     - Ensure `updateUserStatusAction` and `updateUserRoleAction` operate exclusively on real database IDs.
  2. In `src/app/(dashboard)/users/page.tsx`:
     - Calculate KPI cards (Total Users, Farmers/Buyers, Staff/Admins, Suspended) dynamically from the live database dataset.
     - Add empty state message when `users.length === 0` ("ไม่พบข้อมูลผู้ใช้งานในระบบ Supabase").
- **Definition of Done**: Loading `/users` displays exactly the 12 live database records; zero mock seed users appear; toggling status and changing roles updates Supabase directly.

---

### Ticket 3: User Live Database Test Suite & Verification (`TICK-DB-03`)
- **Objective**: Update automated test suites to verify that `actions/users.ts` and `/users` page behave correctly without relying on hardcoded mock arrays.
- **Scope & Files**:
  - `plookpinto-admin/src/__tests__/users.test.ts`
  - `plookpinto-admin/src/__tests__/consistency.test.ts`
- **Tasks**:
  1. Update `src/__tests__/users.test.ts` to mock Supabase client responses rather than asserting on `SEED_PLATFORM_USERS` values.
  2. Verify that filtering and search logic in `filterPlatformUsers` handles live user data formats.
  3. Verify that `validateNewUserPayload` catches missing emails, invalid passwords, and empty names.
  4. Run `npm test` inside `plookpinto-admin` and verify all tests pass.
- **Definition of Done**: 100% passing test suite with zero failures; TypeScript compiles cleanly.

---

### Ticket 4: Products & Stores Live Catalog Decoupling (`TICK-DB-04`)
- **Objective**: Connect `/products`, `/stores`, and `/stores/audits` to `public.products` and `public.shops`, removing `DEFAULT_PRODUCE`, `SEED_STORES`, and `DEFAULT_AUDITS`.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/products.ts`
  - `plookpinto-admin/src/app/actions/stores.ts`
  - `plookpinto-admin/src/app/actions/audits.ts`
- **Tasks**:
  1. In `actions/products.ts`: Remove `DEFAULT_PRODUCE` and hardcoded metric constants (e.g. `1248`); calculate total SKUs and stock metrics from live table rows.
  2. In `actions/stores.ts`: Remove `SEED_STORES`; query `public.shops` and join store owners from `public.users`.
  3. In `actions/audits.ts`: Remove `DEFAULT_AUDITS`; query `shops` where `status = 'pending'`. Render empty state when 0 applications are pending.
- **Definition of Done**: Product catalog and store directory display real records from Supabase; empty states render gracefully when counts are zero.

---

### Ticket 5: Orders, Slips & Financial Reports Live Integration (`TICK-DB-05`)
- **Objective**: Connect `/orders`, `/slips`, and `/reports` to `public.orders`, `public.order_items`, `public.payments`, and `public.shipment_cold_chain_logs`.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/orders.ts`
  - `plookpinto-admin/src/app/actions/slips.ts`
  - `plookpinto-admin/src/app/actions/finance.ts`
- **Tasks**:
  1. In `actions/orders.ts`: Eliminate `SEED_ORDERS`. Implement live query to `public.orders` joining `order_items`. Implement `updateOrderStatusAction` targeting `orders.status`.
  2. In `actions/slips.ts`: Eliminate `SEED_SLIPS`. Query orders requiring payment verification (`orders.status = 'pending'`).
  3. In `actions/finance.ts`: Eliminate static `SUMMARY_DATA` and `SEED_BATCHES`. Query `payments` for GMV and `shipment_cold_chain_logs` for transit temperatures.
- **Definition of Done**: Orders and financial summaries reflect database data; actions persist directly to Supabase tables.

---

### Ticket 6: Vendor Chat, Issues, CMS & AI Settings Live Sync (`TICK-DB-06`)
- **Objective**: Connect communication channels, support tickets, and system settings to Supabase tables.
- **Scope & Files**:
  - `plookpinto-admin/src/app/actions/chat.ts` (`conversations`, `messages`)
  - `plookpinto-admin/src/app/actions/issues.ts` (`tickets`, `orders`)
  - `plookpinto-admin/src/app/actions/settings.ts` (`system_settings`, `product_reviews`, `ai_settings`)
- **Tasks**:
  1. In `actions/chat.ts`: Eliminate `SEED_CONVERSATIONS` & `SEED_MESSAGES`. Read and write chat messages to `public.messages`.
  2. In `actions/issues.ts`: Eliminate `SEED_ISSUES`. Query and resolve tickets in `public.tickets`.
  3. In `actions/settings.ts`: Read/write version policies from `public.system_settings` (id=1); read/write AI parameters from `public.ai_settings` (id=1); moderate `public.product_reviews`.
- **Definition of Done**: Chat messages, issue tickets, and CMS/AI settings read and write to Supabase PostgreSQL without in-memory state.

---

### Ticket 7: Dashboard Overview Live Aggregate Telemetry (`TICK-DB-07`)
- **Objective**: Transform the main dashboard overview page (`/`) from a static client mockup into a live operational control center.
- **Scope & Files**:
  - `plookpinto-admin/src/app/(dashboard)/page.tsx`
  - `plookpinto-admin/src/app/actions/dashboard.ts` (create new action)
- **Tasks**:
  1. Create `src/app/actions/dashboard.ts` to aggregate real-time counts from `users`, `products`, `orders`, and `shops`.
  2. Query weekly order volumes for the Recharts bar chart.
  3. In `src/app/(dashboard)/page.tsx`: Fetch live metrics on load, replacing static mock arrays.
- **Definition of Done**: Dashboard overview renders actual database statistics and live inbound operational data upon login.

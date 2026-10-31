# Development Tickets: Supabase Permission Remediation & Operational Baseline

**Source Spec**: [`docs/SUPABASE-REMEDIATION-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/SUPABASE-REMEDIATION-SPEC.md)  
**ADR Reference**: [`docs/adr/0013-supabase-permission-remediation-and-service-role-governance.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0013-supabase-permission-remediation-and-service-role-governance.md)  
**Status**: Ready for Implementation  

---

## Ticket Summary Table

| Ticket ID | Title | Target Files / Systems | Priority | Status |
|:---|:---|:---|:---:|:---:|
| **TICK-REM-01** | Database Table Grants & RLS Deactivation | Supabase PostgreSQL DDL | P0 (Blocker) | **Completed** |
| **TICK-REM-02** | Transaction Baseline Seeding (Orders, Payments, Payouts, Tickets) | Supabase PostgreSQL DML | P0 | **Completed** |
| **TICK-REM-03** | Hybrid User Provisioning in User Actions | `src/app/actions/users.ts` | P0 | **Completed** |
| **TICK-REM-04** | Live Sync for Finance, AI Settings & Legal Documents | `src/app/actions/finance.ts`, `settings.ts` | P0 | **Completed** |
| **TICK-REM-05** | Health Diagnostics Table Expansion & Test Suite Verification | `src/app/actions/health.ts`, `src/__tests__/health.test.ts` | P0 | **Completed** |

---

### Ticket 1: Database Table Grants & RLS Deactivation (`TICK-REM-01`)
- **Objective**: Grant full table access to `anon` and `authenticated` roles on `payments`, `payouts`, `ai_settings`, `legal_documents`, and disable RLS.
- **SQL Execution**:
  ```sql
  GRANT ALL ON TABLE public.payments TO anon, authenticated;
  GRANT ALL ON TABLE public.payouts TO anon, authenticated;
  GRANT ALL ON TABLE public.ai_settings TO anon, authenticated;
  GRANT ALL ON TABLE public.legal_documents TO anon, authenticated;
  ALTER TABLE public.payments DISABLE ROW LEVEL SECURITY;
  ALTER TABLE public.payouts DISABLE ROW LEVEL SECURITY;
  ALTER TABLE public.ai_settings DISABLE ROW LEVEL SECURITY;
  ALTER TABLE public.legal_documents DISABLE ROW LEVEL SECURITY;
  ```
- **Definition of Done**: Querying these tables via `createClient()` with the anon key succeeds without `permission denied`.

---

### Ticket 2: Transaction Baseline Seeding (`TICK-REM-02`)
- **Objective**: Seed realistic data into `orders`, `order_items`, `payments`, `payouts`, and `tickets`.
- **Definition of Done**: At least 1 pending payment order appears in `/slips` and `/orders`, 1 pending payout appears in `/reports`, and 1 dispute ticket appears in `/chat/issues`.

---

### Ticket 3: Hybrid User Provisioning (`TICK-REM-03`)
- **Objective**: Update `createUserAction` in `src/app/actions/users.ts` so that when `hasServiceRoleKey()` is false, user creation safely inserts into `public.users` directly with default metadata instead of failing with an unhandled Auth API error.
- **Definition of Done**: Admin can create a new user from the modal even when `SUPABASE_SERVICE_ROLE_KEY` is not present in `.env.local`.

---

### Ticket 4: Live Sync for Finance, AI Settings & Legal Documents (`TICK-REM-04`)
- **Objective**: Ensure `finance.ts` and `settings.ts` properly read and write to the unblocked tables.
- **Definition of Done**: Updating AI temperature or system prompt in `/settings/ai` saves to `public.ai_settings`; `/reports` shows live GMV and payout batches.

---

### Ticket 5: Health Diagnostics Table Expansion & Verification (`TICK-REM-05`)
- **Objective**: Add `payments`, `payouts`, `ai_settings`, `legal_documents`, and `tickets` to `MONITORED_TABLES` in `health.ts` and verify via test suite.
- **Definition of Done**: `/settings/database` shows all core tables as healthy, 0 test regressions (`npm test`), and 0 TypeScript errors.

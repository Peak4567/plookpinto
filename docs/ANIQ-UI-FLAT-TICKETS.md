# Development Tickets: Aniq-ui Flat Design & Dark Mode Transformation

**Source Spec**: [`docs/ANIQ-UI-FLAT-SPEC.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/ANIQ-UI-FLAT-SPEC.md)  
**ADR Reference**: [`docs/adr/0006-aniq-ui-flat-design-and-darkmode-guidelines.md`](file:///c:/Users/tatar/Projects/plookpinto/docs/adr/0006-aniq-ui-flat-design-and-darkmode-guidelines.md)  
**Status**: Ready for Implementation

---

## Ticket Summary Table

| Ticket ID | Title | Scope / Target Files | Priority | Status |
|---|---|---|---|---|
| **TICK-UI-01** | Core Design Tokens & Flat Zero-Shadow Styling | `src/app/globals.css`, `tailwind.config` | P0 (Blocker) | Completed |
| **TICK-UI-02** | Login Screen (`/login`) Overhaul Matching Image 1 | `src/app/(auth)/login/page.tsx` | P0 | Completed |
| **TICK-UI-03** | Global Header & Flat Sidebar Matching Image 2 | `header.tsx`, `sidebar.tsx`, `dashboard/layout.tsx` | P1 | Completed |
| **TICK-UI-04** | Dashboard Overview (`/`) Flat Transformation | `src/app/(dashboard)/page.tsx` | P1 | Completed |
| **TICK-UI-05** | Management Screens Consistency & Verification | `users/page.tsx`, `settings/page.tsx`, tests & build | P1 | Completed |

---

### Ticket 1: Core Design Tokens & Flat Zero-Shadow Styling (`TICK-UI-01`)
- **Objective**: Establish the 5-layer flat surface elevation system, eliminate all drop shadows in dark mode, and enforce saturation 200–500 constraints.
- **Tasks**:
  1. Update `src/app/globals.css` with exact tokens:
     - Layer 0 Canvas: `#0c0e14`
     - Layer 1 Bars: `#12151e`
     - Layer 2 Cards: `#171a26`
     - Layer 3 Recessed: `#1e2232`
     - Layer 4 Hover/Active: `#282e42`
     - Text Primary: `#ffffff`
     - Text Muted: `#94a3b8` / `#a1a1aa`
  2. Add global flat override in dark mode:
     ```css
     .dark, .dark * {
       box-shadow: none !important;
       text-shadow: none !important;
     }
     ```
  3. Configure semantic color boundaries for 200–500 saturation (Emerald, Sky, Amber, Rose, Purple).
  4. Ensure Light Mode tokens remain crisp and flat (`#f8fafc`, `#ffffff`, `#e2e8f0`).
- **Definition of Done**: Zero box shadows exist on any component in dark mode; all surface layers clearly distinguish depth.

---

### Ticket 2: Login Screen (`/login`) Overhaul Matching Image 1 (`TICK-UI-02`)
- **Objective**: Redesign `/login` to replicate the Aniq-ui floating card and background grid from Image 1.
- **Tasks**:
  1. Implement deep charcoal canvas `#0c0e14` with subtle SVG grid lines backdrop.
  2. Add top-right controls: Language dropdown (`🇺🇸 EN ∨`) and `ThemeToggle`.
  3. Add dual floating toast indicators on top-right:
     - Blue info toast: "Your personal demo admin is ready." (thin blue bottom bar).
     - Green success toast: "Successfully signed in!" (thin green bottom bar).
  4. Implement centered floating flat card:
     - Rounded corners (`rounded-3xl`), border `border-white/[0.08]`, background `#171a26`, zero shadow.
     - Center top recessed Key badge icon.
     - Title "Welcome Back" in pure white `#ffffff`, subtitle "Please sign in to continue".
     - Recessed inputs (`#1e2232`) with Mail and Lock icons, and password show/hide eye toggle.
     - Checkbox "Remember me" + "Forgot your password?" link.
     - Solid pure white Sign In pill button: `bg-white text-zinc-950 font-bold hover:bg-zinc-100`.
     - Divider `Or continue with` + Google & Apple flat buttons.
     - Footer copyright: "© 2026 Pinto Agri-Hub. All rights reserved."
- **Definition of Done**: Login screen visually mirrors Image 1; authenticates successfully with `plookpinto@admin.com` / `admin123`.

---

### Ticket 3: Global Header & Flat Sidebar Matching Image 2 (`TICK-UI-03`)
- **Objective**: Realign top header and left sidebar to match Image 2 (Aniq-ui layout).
- **Tasks**:
  1. Top Header (`src/components/layout/header.tsx`):
     - Aniq-ui style brand logo + "Pinto Agri-Hub".
     - Flat search box with shortcut badge `Search... ⌘K`.
     - Right controls: Language (`🇺🇸 EN ∨`), `ThemeToggle` (Sun/Moon), Bell with red notification badge, Admin profile pill (`PA Pinto Admin ∨`).
     - Flat surface `#12151e`, border `border-b border-slate-800/80`, no drop shadows.
  2. Sidebar (`src/components/layout/sidebar.tsx`):
     - Categories: `MAIN`, `ADMIN`, `OPS & DATA`.
     - Active item: Flat rounded-xl capsule pill (`bg-white/10 text-white font-bold`).
     - Inactive items: Slate text with smooth hover transitions.
     - Bottom section: Logout button with icon.
     - Flat surface `#12151e`, border `border-r border-slate-800/80`.
- **Definition of Done**: Header and sidebar display clean flat aesthetic matching Image 2; all navigation routes work smoothly.

---

### Ticket 4: Dashboard Overview Screen (`/`) Flat Transformation (`TICK-UI-04`)
- **Objective**: Re-style the overview screen with Aniq-ui flat design while preserving all Pinto Agri-Hub agricultural metrics.
- **Tasks**:
  1. Breadcrumb: `🏠 > Dashboard`.
  2. Header: Title "Overview" / "ภาพรวมศูนย์กระจายผลผลิต" in `#ffffff` + subtitle + Action buttons (`📅 This Month ∨`, `📥 Export`).
  3. Hero Operational Banner: Flat container `#171a26` with border `border-slate-800`, displaying live hub telemetry and receiving status.
  4. 4 KPI Stat Cards:
     - GMV Revenue, KRI Inbound Tonnage, Registered Communities, Inbound QC Pass Rate.
     - Pure white numbers (`#ffffff`), saturation 200–500 growth pills (`+12%`, `+8%`), flat 1px border.
  5. Recharts Weekly Bar Chart:
     - Style grid lines, axes, tooltip, and bars in flat dark mode with saturation 200–500 accents (`emerald-400`, `sky-400`) and pure white text.
  6. Recent Inbound Produce Feed:
     - Flat table with cold-chain temperature tags and KRI status badges.
- **Definition of Done**: Dashboard overview adheres to flat dark mode rules without any generic filler widgets; displays live agricultural data.

---

### Ticket 5: Consistency Across Management Modules & Verification (`TICK-UI-05`)
- **Objective**: Verify that `/users`, `/stores`, `/orders`, `/products`, `/slips`, and `/settings` conform to the flat zero-shadow standard, and verify dual-theme switching.
- **Tasks**:
  1. Inspect and remove any residual `shadow-*` across dashboard modules.
  2. Verify Dark, Light, and System theme toggling works seamlessly without FOUC.
  3. Run all unit tests (`npm test --prefix plookpinto-admin`).
  4. Run production build (`npm run build --prefix plookpinto-admin`) to ensure all 18 routes compile cleanly.
- **Definition of Done**: 100% of unit tests pass; production build succeeds with 0 errors.

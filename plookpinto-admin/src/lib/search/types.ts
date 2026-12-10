export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  category: "Navigation" | "Orders" | "Review" | "Stores & Catalog";
  href: string;
  keywords: string[];
  isRecent?: boolean;
}

export const PLATFORM_SEARCH_INDEX: SearchResultItem[] = [
  {
    id: "nav-overview",
    title: "Overview Dashboard",
    subtitle: "Real-time revenue, orders, Shop Review queue, and wallet telemetry",
    category: "Navigation",
    href: "/",
    keywords: ["overview", "dashboard", "home", "kpi", "metrics", "summary"],
  },
  {
    id: "nav-users",
    title: "Users & Accounts",
    subtitle: "Manage buyers, sellers, staff QC, and administrator accounts",
    category: "Navigation",
    href: "/users",
    keywords: ["users", "accounts", "members", "buyers", "sellers", "admin"],
  },
  {
    id: "nav-wallet",
    title: "Wallet & Payment Gateways",
    subtitle: "Adjust user wallets and configure KBank QR & TrueMoney QR tokens",
    category: "Navigation",
    href: "/wallet",
    keywords: ["wallet", "topup", "kbank", "truemoney", "qr", "gateway", "token", "balance"],
  },
  {
    id: "nav-slips",
    title: "Payment Slips",
    subtitle: "Verify bank transfer slips and confirm order settlements",
    category: "Review",
    href: "/slips",
    keywords: ["slips", "payment", "transfer", "receipt", "verify", "escrow"],
  },
  {
    id: "nav-farm-audits",
    title: "Shop Review",
    subtitle: "Review and approve new farm/shop applications and quality standards",
    category: "Review",
    href: "/stores/audits",
    keywords: ["shop review", "audits", "farm audits", "approve", "gap", "organic"],
  },
  {
    id: "nav-orders",
    title: "Orders",
    subtitle: "Track customer orders, fulfillment statuses, and delivery hubs",
    category: "Orders",
    href: "/orders",
    keywords: ["orders", "fulfillment", "delivery", "sales", "checkout"],
  },
  {
    id: "nav-products",
    title: "Produce Catalog",
    subtitle: "Browse and moderate farm produce listings, pricing, and inventory",
    category: "Stores & Catalog",
    href: "/products",
    keywords: ["products", "produce", "catalog", "inventory", "stock", "vegetables"],
  },
  {
    id: "nav-stores",
    title: "Stores & Farms",
    subtitle: "Manage approved student farms, store profiles, and commission settings",
    category: "Stores & Catalog",
    href: "/stores",
    keywords: ["stores", "farms", "shops", "vendors", "sellers"],
  },
  {
    id: "nav-chat-stores",
    title: "Store Chat",
    subtitle: "Message farm owners directly in real time",
    category: "Navigation",
    href: "/chat/stores",
    keywords: ["chat", "messages", "store chat", "support", "conversation"],
  },
  {
    id: "nav-chat-issues",
    title: "Issue Claims",
    subtitle: "Resolve customer disputes, damaged produce claims, and refunds",
    category: "Review",
    href: "/chat/issues",
    keywords: ["issues", "claims", "tickets", "refunds", "disputes", "complaints"],
  },
  {
    id: "nav-kri",
    title: "KRI & Logistics",
    subtitle: "Cold-chain temperature thresholds, freshness rules, and quality alerts",
    category: "Navigation",
    href: "/kri",
    keywords: ["kri", "logistics", "cold chain", "temperature", "quality", "rules"],
  },
  {
    id: "nav-reports",
    title: "Finance & Reports",
    subtitle: "Platform GMV, payouts, cold-chain logs, and CSV exports",
    category: "Navigation",
    href: "/reports",
    keywords: ["finance", "reports", "payouts", "revenue", "csv", "analytics"],
  },
  {
    id: "nav-settings-rbac",
    title: "Admin Settings & RBAC",
    subtitle: "Configure admin roles and module access permissions",
    category: "Navigation",
    href: "/settings",
    keywords: ["settings", "rbac", "roles", "permissions", "team", "admin"],
  },
  {
    id: "nav-settings-cms",
    title: "CMS & Legal Policies",
    subtitle: "Manage app versions, maintenance mode, and legal documents",
    category: "Navigation",
    href: "/settings/cms",
    keywords: ["cms", "legal", "terms", "privacy", "maintenance", "version"],
  },
  {
    id: "nav-settings-ai",
    title: "AI Assistant & Vault",
    subtitle: "Configure Gemini AI assistant behavior and system prompts",
    category: "Navigation",
    href: "/settings/ai",
    keywords: ["ai", "gemini", "assistant", "copilot", "prompt"],
  },
  {
    id: "nav-settings-db",
    title: "Database & Infrastructure",
    subtitle: "Inspect live Supabase database latency and service health",
    category: "Navigation",
    href: "/settings/database",
    keywords: ["database", "supabase", "health", "status", "infra"],
  },
];

export function searchPlatform(query: string): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return PLATFORM_SEARCH_INDEX.slice(0, 6);
  }

  const results = PLATFORM_SEARCH_INDEX.filter((item) => {
    if (item.title.toLowerCase().includes(q)) return true;
    if (item.subtitle.toLowerCase().includes(q)) return true;
    return item.keywords.some((kw) => kw.toLowerCase().includes(q) || q.includes(kw.toLowerCase()));
  });

  return results.sort((a, b) => {
    const aStartsWith = a.title.toLowerCase().startsWith(q) ? 0 : 1;
    const bStartsWith = b.title.toLowerCase().startsWith(q) ? 0 : 1;
    return aStartsWith - bStartsWith;
  });
}

export function getSuggestionParts(
  title: string,
  query: string
): { before: string; match: string; after: string } {
  const q = query.trim().toLowerCase();
  if (!q) return { before: "", match: "", after: title };
  const idx = title.toLowerCase().indexOf(q);
  if (idx === -1) return { before: "", match: "", after: title };
  return {
    before: title.slice(0, idx),
    match: title.slice(idx, idx + q.length),
    after: title.slice(idx + q.length),
  };
}

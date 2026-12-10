"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, FileText, Bot, Database, Wallet } from "lucide-react";

export function SettingsNav() {
  const pathname = usePathname();

  const tabs = [
    {
      label: "Roles & Access (RBAC)",
      href: "/settings",
      icon: ShieldCheck,
      active: pathname === "/settings",
    },
    {
      label: "CMS & Legal Policies",
      href: "/settings/cms",
      icon: FileText,
      active: pathname === "/settings/cms",
    },
    {
      label: "AI Assistant & Vault",
      href: "/settings/ai",
      icon: Bot,
      active: pathname === "/settings/ai",
    },
    {
      label: "Wallet & Gateways",
      href: "/wallet?tab=gateways",
      icon: Wallet,
      active: pathname === "/wallet",
    },
    {
      label: "Database & Health",
      href: "/settings/database",
      icon: Database,
      active: pathname === "/settings/database",
    },
  ];

  return (
    <div className="flex items-center justify-between border-b border-[#E5EAE5] mb-6 overflow-x-auto">
      <div className="flex gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`pb-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
                tab.active
                  ? "border-[#2E7D32] text-[#1B5E20]"
                  : "border-transparent text-[#666666] hover:text-[#1F1F1F] hover:border-[#C8E6C9]"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="pb-3 hidden sm:flex items-center gap-2">
        <Link
          href="/settings/database"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9] hover:bg-[#DDF3D9] transition-colors"
        >
          <span className="w-2 h-2 rounded-full bg-[#2E7D32] animate-pulse" />
          <span>Supabase Live</span>
        </Link>
      </div>
    </div>
  );
}

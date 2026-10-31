"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, FileText, Bot, Database } from "lucide-react";

export function SettingsNav() {
  const pathname = usePathname();

  const tabs = [
    {
      label: "ผู้ดูแลระบบ & สิทธิ์การเข้าถึง (Matrix RBAC)",
      href: "/settings",
      icon: ShieldCheck,
      active: pathname === "/settings",
    },
    {
      label: "เนื้อหาเว็บไซต์ & จัดการผู้ใช้ (CMS)",
      href: "/settings/cms",
      icon: FileText,
      active: pathname === "/settings/cms",
    },
    {
      label: "ผู้ช่วย AI & ความปลอดภัย (AI Vault)",
      href: "/settings/ai",
      icon: Bot,
      active: pathname === "/settings/ai",
    },
    {
      label: "ระบบและฐานข้อมูล (Database & Infra)",
      href: "/settings/database",
      icon: Database,
      active: pathname === "/settings/database",
    },
  ];

  return (
    <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#2A2A2A] mb-6 overflow-x-auto shadow-none">
      <div className="flex gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`pb-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-all whitespace-nowrap shadow-none ${
                tab.active
                  ? "border-emerald-600 text-emerald-800 dark:text-emerald-400 dark:border-emerald-400"
                  : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20"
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
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-[#202020] text-[#45B887] border border-[#2A2A2A] hover:border-[#45B887]/50 transition-colors shadow-none"
        >
          <span className="w-2 h-2 rounded-full bg-[#45B887] animate-pulse" />
          <span>Supabase Live</span>
        </Link>
      </div>
    </div>
  );
}

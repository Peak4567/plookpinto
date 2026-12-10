"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  getSidebarTelemetryBadges,
  type SidebarTelemetryBadges,
} from "@/app/actions/telemetry";
import { isSidebarItemActive } from "@/lib/nav/active";
import { useSidebar } from "./dashboard-shell";
import {
  LayoutDashboard,
  Sparkles,
  Users,
  Package,
  Store,
  ShieldCheck,
  ShoppingBag,
  Receipt,
  Wallet,
  Settings,
  Sliders,
  FileBarChart,
  MessageSquare,
  AlertCircle,
  LogOut,
} from "lucide-react";

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: "pendingAudits" | "pendingSlips" | "openIssues";
  badgeVariant?: "green" | "mint" | "blue" | "rose";
}

interface NavGroup {
  groupName: string;
  items: NavItem[];
}

const navigationGroups: NavGroup[] = [
  {
    groupName: "MAIN",
    items: [
      { title: "Overview", href: "/", icon: LayoutDashboard },
      { title: "AI Assistant", href: "/settings/ai", icon: Sparkles },
      { title: "Users", href: "/users", icon: Users },
      { title: "Produce Catalog", href: "/products", icon: Package },
    ],
  },
  {
    groupName: "ADMIN",
    items: [
      { title: "Stores & Farms", href: "/stores", icon: Store },
      {
        title: "Shop Review",
        href: "/stores/audits",
        icon: ShieldCheck,
        badgeKey: "pendingAudits",
        badgeVariant: "mint",
      },
      { title: "Orders", href: "/orders", icon: ShoppingBag },
      {
        title: "Payment Slips",
        href: "/slips",
        icon: Receipt,
        badgeKey: "pendingSlips",
        badgeVariant: "rose",
      },
      { title: "Wallet & Gateways", href: "/wallet", icon: Wallet },
      { title: "Admin Settings", href: "/settings", icon: Settings },
    ],
  },
  {
    groupName: "OPS & DATA",
    items: [
      { title: "KRI & Logistics", href: "/kri", icon: Sliders },
      { title: "Finance & Reports", href: "/reports", icon: FileBarChart },
      { title: "Store Chat", href: "/chat/stores", icon: MessageSquare },
      {
        title: "Issue Claims",
        href: "/chat/issues",
        icon: AlertCircle,
        badgeKey: "openIssues",
        badgeVariant: "rose",
      },
    ],
  },
];

export { isSidebarItemActive };

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { isCollapsed } = useSidebar();
  const [badges, setBadges] = useState<SidebarTelemetryBadges>({
    pendingAudits: 0,
    pendingSlips: 0,
    openIssues: 0,
  });

  useEffect(() => {
    getSidebarTelemetryBadges()
      .then((res) => {
        if (res.data) setBadges(res.data);
      })
      .catch(() => {});
  }, [pathname]);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  return (
    <aside
      className={`${
        isCollapsed ? "w-[68px]" : "w-64"
      } bg-white border-r border-[#E5EAE5] text-[#424242] flex flex-col h-full shrink-0 select-none transition-all duration-300 ease-in-out z-20`}
    >
      <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {navigationGroups.map((group, groupIdx) => (
          <div key={group.groupName}>
            {isCollapsed ? (
              groupIdx > 0 && <div className="my-2 border-t border-[#EEEEEE]" />
            ) : (
              <div className="text-[10px] font-bold text-[#9E9E9E] uppercase tracking-wider px-3 mb-2">
                {group.groupName}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = isSidebarItemActive(item.href, pathname);
                const Icon = item.icon;

                const itemBadgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;
                const hasBadge = itemBadgeCount > 0;
                const badgeLabel = String(itemBadgeCount);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.title}
                    className={`relative flex items-center ${
                      isCollapsed
                        ? "justify-center px-2 py-3"
                        : "justify-between px-3.5 py-2.5"
                    } rounded-xl text-xs font-semibold transition ${
                      isActive
                        ? "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9] font-bold"
                        : "text-[#424242] hover:bg-[#F6F6F6] hover:text-[#1F1F1F] border border-transparent"
                    }`}
                  >
                    <div className={`flex items-center ${isCollapsed ? "justify-center" : "gap-3"}`}>
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-[#2E7D32]" : "text-[#666666]"
                        }`}
                      />
                      {!isCollapsed && <span className="truncate">{item.title}</span>}
                    </div>

                    {hasBadge &&
                      (isCollapsed ? (
                        <span
                          aria-label={`${badgeLabel} notifications`}
                          className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                            item.badgeVariant === "rose"
                              ? "bg-[#D92D20]"
                              : item.badgeVariant === "mint"
                              ? "bg-[#0F766E]"
                              : "bg-[#2E7D32]"
                          }`}
                        />
                      ) : (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            item.badgeVariant === "rose"
                              ? "bg-[#FEECEB] text-[#D92D20] border border-[#FECACA]"
                              : item.badgeVariant === "mint"
                              ? "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                              : "bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]"
                          }`}
                        >
                          {badgeLabel}
                        </span>
                      ))}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-[#EEEEEE] bg-white flex flex-col gap-2">
        <button
          onClick={handleLogout}
          type="button"
          title="Sign Out"
          className={`w-full flex items-center ${
            isCollapsed ? "justify-center px-2" : "gap-2.5 px-3"
          } py-2 rounded-xl text-xs font-semibold text-[#666666] hover:text-[#D92D20] hover:bg-[#FEECEB] transition-colors cursor-pointer`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </aside>
  );
}

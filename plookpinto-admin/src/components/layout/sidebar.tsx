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
        title: "Farm Audits",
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
    pendingAudits: 1,
    pendingSlips: 0,
    openIssues: 0,
  });

  const loadBadges = async () => {
    try {
      const res = await getSidebarTelemetryBadges();
      if (res.data) {
        setBadges(res.data);
      }
    } catch (err) {
      console.warn("Failed to load telemetry badges:", err);
    }
  };

  useEffect(() => {
    loadBadges();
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
      } bg-[#151515] border-r border-[#2A2A2A] text-[#B8B8B8] flex flex-col h-full shrink-0 shadow-none select-none transition-all duration-300 ease-in-out z-20`}
    >
      {/* Navigation Links */}
      <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {navigationGroups.map((group, groupIdx) => (
          <div key={group.groupName}>
            {isCollapsed ? (
              groupIdx > 0 && <div className="my-2 border-t border-[#2A2A2A]" />
            ) : (
              <div className="text-[11px] font-bold text-[#858585] uppercase tracking-wider px-3 mb-2">
                {group.groupName}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = isSidebarItemActive(item.href, pathname);
                const Icon = item.icon;

                // Dynamic badge calculation (Suppressed if 0)
                let itemBadgeCount = 0;
                if (item.badgeKey) {
                  itemBadgeCount = badges[item.badgeKey] || 0;
                }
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
                        ? "bg-[#303030] text-[#F5F5F5] font-bold shadow-none"
                        : "text-[#B8B8B8] hover:bg-[#303030]/60 hover:text-[#F5F5F5]"
                    }`}
                  >
                    <div className={`flex items-center ${isCollapsed ? "justify-center" : "gap-3"}`}>
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-[#45B887]" : "text-[#B8B8B8]"
                        }`}
                      />
                      {!isCollapsed && (
                        <span className="truncate">{item.title}</span>
                      )}
                    </div>

                    {hasBadge && (
                      isCollapsed ? (
                        <span
                          aria-label={`${badgeLabel} notifications`}
                          className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                            item.badgeVariant === "rose"
                              ? "bg-[#fb7185]"
                              : item.badgeVariant === "mint"
                              ? "bg-[#70C8B0]"
                              : "bg-[#45B887]"
                          }`}
                        />
                      ) : (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            isActive
                              ? "bg-white/20 text-[#F5F5F5]"
                              : item.badgeVariant === "rose"
                              ? "bg-[#fb7185]/15 text-[#fb7185] border border-[#fb7185]/30"
                              : item.badgeVariant === "mint"
                              ? "bg-[#70C8B0]/15 text-[#70C8B0] border border-[#70C8B0]/30"
                              : "bg-[#45B887]/15 text-[#45B887] border border-[#45B887]/30"
                          } shadow-none`}
                        >
                          {badgeLabel}
                        </span>
                      )
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer User Info & Logout Button */}
      <div className="p-3 border-t border-[#2A2A2A] bg-[#151515] flex flex-col gap-2">
        <button
          onClick={handleLogout}
          type="button"
          title="ออกจากระบบ (Sign Out)"
          className={`w-full flex items-center ${
            isCollapsed ? "justify-center px-2" : "gap-2.5 px-3"
          } py-2 rounded-xl text-xs font-semibold text-[#858585] hover:text-[#fb7185] hover:bg-[#fb7185]/10 transition-colors shadow-none cursor-pointer`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!isCollapsed && <span>ออกจากระบบ</span>}
        </button>
      </div>
    </aside>
  );
}

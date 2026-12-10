"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Bell,
  AlertTriangle,
  Receipt,
  ShieldAlert,
  CheckCheck,
  Clock,
  X,
  ArrowUpRight,
  ChevronDown,
  Settings,
  Sparkles,
  LogOut,
  PanelLeft,
  Leaf,
} from "lucide-react";
import {
  searchPlatform,
  getSuggestionParts,
  type SearchResultItem,
} from "@/lib/search/types";
import { useSidebar } from "./dashboard-shell";
import { createClient } from "@/lib/supabase/client";
import { getLiveHeaderNotifications } from "@/app/actions/telemetry";

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  href: string;
  type: "critical" | "warning" | "info";
  unread: boolean;
}

const DEFAULT_RECENT_SEARCHES: string[] = [
  "Wallet & Gateways",
  "Shop Review",
  "Orders",
  "Users",
];

export function Header() {
  const router = useRouter();
  const { isCollapsed, toggleSidebar } = useSidebar();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [recentSearches, setRecentSearches] = useState<string[]>(DEFAULT_RECENT_SEARCHES);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [adminEmail, setAdminEmail] = useState("plookpinto@admin.com");
  const profileRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => n.unread).length;
  const searchResults = searchPlatform(searchQuery);

  useEffect(() => {
    getLiveHeaderNotifications()
      .then((res) => {
        if (res.data) {
          setNotifications(res.data);
        }
      })
      .catch(() => {});

    const supabase = createClient();
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (data?.user?.email) {
          setAdminEmail(data.user.email);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleGlobalOpen = () => {
      setIsNotifOpen((prev) => !prev);
    };
    window.addEventListener("open-notifications", handleGlobalOpen);
    return () => window.removeEventListener("open-notifications", handleGlobalOpen);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
  };

  const handleSelectNotif = (notif: NotificationItem) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, unread: false } : n))
    );
    setIsNotifOpen(false);
    router.push(notif.href);
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    if (!recentSearches.includes(item.title)) {
      setRecentSearches((prev) => [item.title, ...prev.slice(0, 4)]);
    }
    setIsSearchOpen(false);
    setSearchQuery("");
    setSelectedIndex(-1);
    router.push(item.href);
  };

  const handleRemoveRecent = (e: React.MouseEvent, text: string) => {
    e.stopPropagation();
    setRecentSearches((prev) => prev.filter((r) => r !== text));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearchOpen) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        setIsSearchOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < searchResults.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : searchResults.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < searchResults.length) {
        handleSelectSearchResult(searchResults[selectedIndex]);
      } else if (searchResults.length > 0) {
        handleSelectSearchResult(searchResults[0]);
      }
    } else if (e.key === "Escape") {
      setIsSearchOpen(false);
      setSelectedIndex(-1);
      searchInputRef.current?.blur();
    }
  };

  return (
    <header
      className="h-16 px-6 border-b border-[#E5EAE5] flex items-center justify-between shrink-0 relative z-30 select-none"
      style={{
        background: "linear-gradient(90deg, #FFFFFF 0%, #FFF7FA 55%, #F2FBF3 100%)",
      }}
    >
      {/* Left: Brand Emblem + Title + Sidebar Collapse */}
      <div className="flex items-center gap-3 sm:gap-4">
        <Link href="/" className="flex items-center gap-2.5 group select-none">
          <div className="w-9 h-9 rounded-xl bg-[#2E7D32] text-white flex items-center justify-center shadow-sm group-hover:bg-[#1B5E20] transition">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#1B5E20] leading-tight tracking-tight">
              Pinto Agri-Hub
            </div>
            <div className="text-[10px] font-medium text-[#666666] leading-tight">
              PlookPinto Admin Console
            </div>
          </div>
        </Link>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          className="p-2 rounded-xl bg-white hover:bg-[#E8F5E9] text-[#424242] hover:text-[#2E7D32] border border-[#E5EAE5] transition cursor-pointer ml-1"
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Right: Search + Notifications + Profile */}
      <div className="flex items-center gap-3">
        <div
          ref={searchContainerRef}
          className={`relative w-60 sm:w-72 md:w-80 lg:w-96 transition-all hidden sm:block ${
            isSearchOpen ? "z-50" : "z-20"
          }`}
        >
          <div
            className={`flex items-center w-full px-3.5 py-2 border transition-all rounded-xl ${
              isSearchOpen
                ? "bg-white border-[#2E7D32] ring-2 ring-[#2E7D32]/10"
                : "bg-white/90 hover:bg-white border-[#E5EAE5]"
            }`}
          >
            <Search className="w-4 h-4 text-[#2E7D32] shrink-0 mr-2.5" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search pages, orders, stores... ⌘K"
              value={searchQuery}
              onFocus={() => {
                setIsSearchOpen(true);
                setSelectedIndex(-1);
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
                setSelectedIndex(-1);
              }}
              onKeyDown={handleKeyDown}
              className="w-full text-xs text-[#1F1F1F] placeholder-[#9E9E9E] bg-transparent focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedIndex(-1);
                  searchInputRef.current?.focus();
                }}
                className="w-4 h-4 rounded-full text-[#666666] hover:text-[#1F1F1F] flex items-center justify-center shrink-0 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden md:inline-flex items-center text-[10px] bg-[#F6F6F6] border border-[#E5EAE5] text-[#666666] px-1.5 py-0.5 rounded font-mono font-medium">
                ⌘K
              </kbd>
            )}
          </div>

          {isSearchOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-full bg-white border border-[#E5EAE5] rounded-2xl shadow-lg overflow-hidden z-50">
              <div className="py-1.5 max-h-[380px] overflow-y-auto">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-5 text-center text-xs text-[#666666]">
                    No results found for &ldquo;{searchQuery}&rdquo;
                  </div>
                ) : (
                  searchResults.map((item, index) => {
                    const isSelected = selectedIndex === index;
                    const parts = getSuggestionParts(item.title, searchQuery);

                    return (
                      <div
                        key={item.id}
                        onMouseEnter={() => setSelectedIndex(index)}
                        onClick={() => handleSelectSearchResult(item)}
                        className={`px-3.5 py-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                          isSelected ? "bg-[#E8F5E9]" : "hover:bg-[#F6F6F6]"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-2">
                          <Search
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected ? "text-[#2E7D32]" : "text-[#9E9E9E]"
                            }`}
                          />
                          <div className="min-w-0 truncate">
                            <span className="text-xs leading-normal">
                              {parts.before && (
                                <span className="font-normal text-[#424242]">
                                  {parts.before}
                                </span>
                              )}
                              <span className="font-bold text-[#1B5E20]">{parts.match}</span>
                              <span className="font-semibold text-[#1F1F1F]">{parts.after}</span>
                            </span>
                            <span className="text-[11px] text-[#666666] block truncate">
                              {item.subtitle}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              item.category === "Navigation"
                                ? "bg-[#E8F5E9] text-[#1B5E20]"
                                : item.category === "Review"
                                ? "bg-[#FEF3C7] text-[#B45309]"
                                : "bg-[#DBEAFE] text-[#1D4ED8]"
                            }`}
                          >
                            {item.category}
                          </span>
                          <ArrowUpRight
                            className={`w-3.5 h-3.5 ${
                              isSelected ? "text-[#2E7D32] opacity-100" : "text-[#9E9E9E] opacity-40"
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {!searchQuery && recentSearches.length > 0 && (
                <div className="p-3 bg-[#F6F6F6] border-t border-[#EEEEEE]">
                  <div className="text-[10px] font-bold text-[#666666] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Clock className="w-3 h-3" />
                    <span>Recent Searches</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recentSearches.map((term, i) => (
                      <span
                        key={i}
                        onClick={() => {
                          setSearchQuery(term);
                          searchInputRef.current?.focus();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-white border border-[#E5EAE5] text-[#424242] hover:border-[#2E7D32] hover:text-[#2E7D32] cursor-pointer transition"
                      >
                        <span>{term}</span>
                        <button
                          type="button"
                          onClick={(e) => handleRemoveRecent(e, term)}
                          className="hover:text-[#D92D20] p-0.5 rounded-full"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="px-3.5 py-2 bg-white border-t border-[#EEEEEE] flex items-center justify-between text-[10px] text-[#666666]">
                <span>Use ↑ ↓ keys to navigate</span>
                <span>Enter to open · Esc to close</span>
              </div>
            </div>
          )}
        </div>

        {/* Notifications + Profile */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setIsNotifOpen((prev) => !prev)}
              className={`relative p-2 rounded-xl border transition cursor-pointer ${
                isNotifOpen
                  ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#2E7D32]"
                  : "bg-white border-[#E5EAE5] text-[#424242] hover:bg-[#E8F5E9] hover:text-[#2E7D32]"
              }`}
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#D92D20] text-white text-[9px] flex items-center justify-center font-bold">
                  {unreadCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-lg border border-[#E5EAE5] overflow-hidden z-50">
                <div className="p-3.5 border-b border-[#EEEEEE] bg-[#F6F6F6] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold text-[#1F1F1F]">System Alerts</h3>
                    {unreadCount > 0 && (
                      <span className="text-[10px] bg-[#FEECEB] text-[#D92D20] font-bold px-2 py-0.5 rounded-full border border-[#FECACA]">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllAsRead}
                      className="text-[11px] text-[#2E7D32] hover:text-[#1B5E20] font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Mark all read</span>
                    </button>
                  )}
                </div>

                <div className="max-h-[360px] overflow-y-auto divide-y divide-[#EEEEEE]">
                  {notifications.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#666666]">
                      All caught up — no pending alerts right now.
                    </div>
                  ) : (
                    notifications.map((notif) => (
                      <div
                        key={notif.id}
                        onClick={() => handleSelectNotif(notif)}
                        className={`p-3.5 hover:bg-[#F6F6F6] transition-colors cursor-pointer flex items-start gap-3 ${
                          notif.unread ? "bg-[#E8F5E9]/35" : ""
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            notif.type === "critical"
                              ? "bg-[#FEECEB] text-[#D92D20] border border-[#FECACA]"
                              : notif.type === "warning"
                              ? "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]"
                              : "bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE]"
                          }`}
                        >
                          {notif.type === "critical" ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : notif.type === "warning" ? (
                            <Receipt className="w-4 h-4" />
                          ) : (
                            <ShieldAlert className="w-4 h-4" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-0.5">
                            <h4 className="text-xs font-bold truncate text-[#1F1F1F]">
                              {notif.title}
                            </h4>
                            <span className="text-[10px] text-[#666666] shrink-0 ml-2">
                              {notif.time}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#666666] line-clamp-2 leading-relaxed">
                            {notif.detail}
                          </p>
                        </div>

                        {notif.unread && (
                          <span className="w-2 h-2 rounded-full bg-[#D92D20] shrink-0 mt-1.5" />
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="p-2.5 bg-[#F6F6F6] border-t border-[#EEEEEE] text-center">
                  <span className="text-[10px] text-[#666666] font-medium">
                    Click an alert to open the related module
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setIsProfileOpen((prev) => !prev)}
              className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full border border-[#E5EAE5] bg-white hover:bg-[#E8F5E9] transition cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] flex items-center justify-center text-[#1B5E20] font-bold text-xs shrink-0">
                PA
              </div>
              <span className="text-xs font-bold text-[#1F1F1F] hidden md:inline">
                Pinto Admin
              </span>
              <ChevronDown className="w-3 h-3 text-[#666666]" />
            </button>

            {isProfileOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-white rounded-2xl shadow-lg border border-[#E5EAE5] p-2 z-50">
                <div className="px-3 py-2 border-b border-[#EEEEEE] mb-1">
                  <div className="text-xs font-bold text-[#1F1F1F]">Pinto Admin</div>
                  <div className="text-[11px] text-[#2E7D32] font-semibold">Super Admin</div>
                  <div className="text-[10px] text-[#666666] truncate">{adminEmail}</div>
                </div>

                <Link
                  href="/settings"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#424242] hover:bg-[#E8F5E9] hover:text-[#1B5E20] transition"
                >
                  <Settings className="w-3.5 h-3.5 text-[#2E7D32]" />
                  <span>Admin Settings & RBAC</span>
                </Link>

                <Link
                  href="/settings/ai"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#424242] hover:bg-[#E8F5E9] hover:text-[#1B5E20] transition"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#2E7D32]" />
                  <span>AI Assistant</span>
                </Link>

                <div className="border-t border-[#EEEEEE] my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    handleLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#D92D20] hover:bg-[#FEECEB] transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

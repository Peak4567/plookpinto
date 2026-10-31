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
  Check,
  Settings,
  Sparkles,
  LogOut,
  PanelLeft,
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

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-1",
    title: "อุณหภูมิเกินเกณฑ์ (LOG-8814)",
    detail: "รถขนส่งสมาร์ทฟาร์ม สุพรรณบุรี อุณหภูมิขึ้นสูง 11.6°C (เกณฑ์ ≤ 10°C)",
    time: "5 นาทีที่แล้ว",
    href: "/reports",
    type: "critical",
    unread: true,
  },
  {
    id: "notif-2",
    title: "สลิปโอนเงินรอตรวจสอบ 5 รายการ",
    detail: "คำสั่งซื้อ ORD-2026-0901 มียอดโอน ฿3,200 แนบสลิปใหม่รอเจ้าหน้าที่ยืนยัน",
    time: "15 นาทีที่แล้ว",
    href: "/slips",
    type: "warning",
    unread: true,
  },
  {
    id: "notif-3",
    title: "คำร้องเคลมผลผลิตใหม่ (#IS-2061)",
    detail: "โรงแรมริมปิง แจ้งเมลอนมีรอยช้ำเกินเกณฑ์ 5% ขออนุมัติคืนเงิน Escrow",
    time: "30 นาทีที่แล้ว",
    href: "/chat/issues",
    type: "critical",
    unread: true,
  },
];

const DEFAULT_RECENT_SEARCHES: string[] = [
  "ตรวจสลิป",
  "ตรวจสอบฟาร์ม",
  "คำสั่งซื้อ",
  "เมลอนฮิโกะ",
];

export function Header() {
  const router = useRouter();
  const { isCollapsed, toggleSidebar } = useSidebar();

  // Notifications state
  const [notifications, setNotifications] =
    useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [recentSearches, setRecentSearches] =
    useState<string[]>(DEFAULT_RECENT_SEARCHES);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Profile dropdown state
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => n.unread).length;
  const searchResults = searchPlatform(searchQuery);

  // Fetch live notifications from Supabase
  useEffect(() => {
    getLiveHeaderNotifications().then((res) => {
      if (res.data && res.data.length > 0) {
        setNotifications(res.data);
      }
    });
  }, []);

  // Global notification listener
  useEffect(() => {
    const handleGlobalOpen = () => {
      setIsNotifOpen((prev) => !prev);
    };
    window.addEventListener("open-notifications", handleGlobalOpen);
    return () =>
      window.removeEventListener("open-notifications", handleGlobalOpen);
  }, []);

  // Global ⌘K / Ctrl+K keyboard shortcut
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

  // Click outside listener for all dropdowns
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        notifRef.current &&
        !notifRef.current.contains(event.target as Node)
      ) {
        setIsNotifOpen(false);
      }
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchOpen(false);
      }
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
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
      setSelectedIndex((prev) =>
        prev < searchResults.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        prev > 0 ? prev - 1 : searchResults.length - 1
      );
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
    <header className="h-16 px-6 bg-[#151515] border-b border-[#2A2A2A] flex items-center justify-between shrink-0 relative z-30 transition-colors shadow-none select-none">
      {/* Left: Brand Emblem + Title + Sidebar Collapse Toggle */}
      <div className="flex items-center gap-3 sm:gap-4">
        <Link href="/" className="flex items-center gap-3 group select-none">
          <div className="w-8 h-8 rounded-lg bg-[#45B887]/20 border border-[#45B887]/40 flex items-center justify-center text-[#45B887] font-bold text-lg group-hover:bg-[#45B887]/30 transition shadow-none">
            P
          </div>
          <span className="text-base font-bold text-[#F5F5F5] tracking-wide">
            Pinto Agri-Hub
          </span>
        </Link>

        {/* Sidebar Collapse Toggle Button */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={isCollapsed ? "ขยายแถบเมนู (Expand Sidebar)" : "พับแถบเมนู (Collapse Sidebar)"}
          className="p-1.5 sm:p-2 rounded-xl bg-[#202020] hover:bg-[#303030] text-[#B8B8B8] hover:text-[#F5F5F5] border border-[#2A2A2A] transition cursor-pointer select-none shadow-none ml-1"
          title={isCollapsed ? "ขยายแถบเมนู (Expand)" : "พับแถบเมนู (Collapse)"}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Center/Right: Flat Search Input Box matching Image 2 */}
      <div className="flex items-center gap-3">
        <div
          ref={searchContainerRef}
          className={`relative w-60 sm:w-72 md:w-80 lg:w-96 transition-all hidden sm:block ${
            isSearchOpen ? "z-50" : "z-20"
          }`}
        >
          <div
            className={`flex items-center w-full px-3.5 py-1.5 border transition-all rounded-xl shadow-none ${
              isSearchOpen
                ? "bg-white dark:bg-[#202020] border-slate-300 dark:border-white/20"
                : "bg-slate-100 dark:bg-[#202020] hover:bg-slate-200/60 dark:hover:bg-[#303030] border-slate-200 dark:border-[#2A2A2A]"
            }`}
          >
            <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2.5" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search... ⌘K"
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
              className="w-full text-xs text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 bg-transparent focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedIndex(-1);
                  searchInputRef.current?.focus();
                }}
                className="w-4 h-4 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center justify-center shrink-0 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden md:inline-flex items-center text-[10px] bg-slate-200 dark:bg-white/10 border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400 px-1.5 py-0.5 rounded font-mono font-medium shadow-none">
                ⌘K
              </kbd>
            )}
          </div>

          {/* Autocomplete Dropdown - Flat Layer 2 Surface (#191919) */}
          {isSearchOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-full bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl shadow-none overflow-hidden animate-in fade-in duration-100 z-50">
              {/* Suggestions List */}
              <div className="py-1.5 max-h-[380px] overflow-y-auto">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-5 text-center text-xs text-slate-400 dark:text-slate-500">
                    ไม่พบคำค้นหาที่ตรงกับ &ldquo;{searchQuery}&rdquo;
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
                        className={`px-3.5 py-2 flex items-center justify-between cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-slate-100 dark:bg-[#303030]"
                            : "hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-2">
                          <Search
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected
                                ? "text-emerald-500 dark:text-emerald-400"
                                : "text-slate-400"
                            }`}
                          />
                          <div className="min-w-0 truncate">
                            <span className="text-xs leading-normal">
                              {parts.before && (
                                <span className="font-normal text-slate-600 dark:text-slate-400">
                                  {parts.before}
                                </span>
                              )}
                              <span className="font-bold text-slate-900 dark:text-white">
                                {parts.match}
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-300">
                                {parts.after}
                              </span>
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                              {item.subtitle}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              item.category === "เมนูระบบ"
                                ? "bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                : item.category === "ตรวจสอบ"
                                ? "bg-amber-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/30"
                                : "bg-sky-500/15 text-sky-500 dark:text-sky-400 border border-sky-500/30"
                            }`}
                          >
                            {item.category}
                          </span>
                          <ArrowUpRight
                            className={`w-3.5 h-3.5 ${
                              isSelected
                                ? "text-emerald-500 dark:text-emerald-400 opacity-100"
                                : "text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100"
                            } transition`}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Recent Searches */}
              {!searchQuery && recentSearches.length > 0 && (
                <div className="p-3 bg-slate-50 dark:bg-[#202020] border-t border-slate-200 dark:border-[#2A2A2A]">
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>คำค้นหาล่าสุด</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recentSearches.map((term, i) => (
                      <span
                        key={i}
                        onClick={() => {
                          setSearchQuery(term);
                          searchInputRef.current?.focus();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-white dark:bg-[#303030] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-500 dark:hover:text-emerald-400 cursor-pointer shadow-none transition"
                      >
                        <span>{term}</span>
                        <button
                          type="button"
                          onClick={(e) => handleRemoveRecent(e, term)}
                          className="hover:text-rose-500 dark:hover:text-rose-400 p-0.5 rounded-full"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Keyboard Navigation Helper */}
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-[#151515] border-t border-slate-200 dark:border-[#2A2A2A] flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
                <span>
                  ใช้แป้นพิมพ์{" "}
                  <kbd className="px-1 py-0.5 bg-white dark:bg-[#202020] border border-slate-200 dark:border-slate-700 rounded font-mono">
                    ↑
                  </kbd>{" "}
                  <kbd className="px-1 py-0.5 bg-white dark:bg-[#202020] border border-slate-200 dark:border-slate-700 rounded font-mono">
                    ↓
                  </kbd>
                </span>
                <span>
                  กด{" "}
                  <kbd className="px-1 py-0.5 bg-white dark:bg-[#202020] border border-slate-200 dark:border-slate-700 rounded font-mono">
                    Enter
                  </kbd>{" "}
                  เปิด •{" "}
                  <kbd className="px-1 py-0.5 bg-white dark:bg-[#202020] border border-slate-200 dark:border-slate-700 rounded font-mono">
                    Esc
                  </kbd>{" "}
                  ปิด
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right Controls matching Image 2 */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Notification Button with red unread badge 1 */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setIsNotifOpen((prev) => !prev)}
              className={`relative p-2 rounded-xl border transition cursor-pointer select-none shadow-none ${
                isNotifOpen
                  ? "bg-emerald-50 dark:bg-white/10 border-emerald-300 dark:border-white/20 text-emerald-700 dark:text-white"
                  : "bg-slate-50 dark:bg-[#202020] border-slate-200 dark:border-[#2A2A2A] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#303030]"
              }`}
              title="การแจ้งเตือน"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] flex items-center justify-center font-bold shadow-none">
                  {unreadCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#191919] rounded-2xl shadow-none border border-slate-200 dark:border-[#2A2A2A] overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150">
                {/* Notification Panel Header */}
                <div className="p-3.5 border-b border-slate-100 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold text-slate-800 dark:text-white">
                      การแจ้งเตือนระบบ
                    </h3>
                    {unreadCount > 0 && (
                      <span className="text-[10px] bg-rose-500/15 text-rose-500 dark:text-rose-400 font-bold px-2 py-0.5 rounded-full border border-rose-500/30">
                        {unreadCount} ใหม่
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllAsRead}
                      className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>อ่านทั้งหมด</span>
                    </button>
                  )}
                </div>

                {/* Notification Items */}
                <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                  {notifications.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      ไม่มีการแจ้งเตือนในขณะนี้
                    </div>
                  ) : (
                    notifications.map((notif) => (
                      <div
                        key={notif.id}
                        onClick={() => handleSelectNotif(notif)}
                        className={`p-3.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer flex items-start gap-3 relative ${
                          notif.unread
                            ? "bg-slate-50/50 dark:bg-white/[0.02]"
                            : ""
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            notif.type === "critical"
                              ? "bg-rose-500/15 text-rose-500 dark:text-rose-400 border border-rose-500/30"
                              : notif.type === "warning"
                              ? "bg-amber-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/30"
                              : "bg-sky-500/15 text-sky-500 dark:text-sky-400 border border-sky-500/30"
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
                            <h4
                              className={`text-xs font-bold truncate ${
                                notif.unread
                                  ? "text-slate-900 dark:text-white"
                                  : "text-slate-700 dark:text-slate-300"
                              }`}
                            >
                              {notif.title}
                            </h4>
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0 ml-2">
                              {notif.time}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {notif.detail}
                          </p>
                        </div>

                        {notif.unread && (
                          <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0 mt-1.5" />
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Footer */}
                <div className="p-2.5 bg-slate-50 dark:bg-[#202020] border-t border-slate-100 dark:border-[#2A2A2A] text-center">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                    คลิกที่รายการเพื่อเปิดหน้างานที่เกี่ยวข้อง
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Admin Profile Pill: PA Pinto Admin ∨ */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setIsProfileOpen((prev) => !prev)}
              className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full border border-slate-200 dark:border-[#2A2A2A] bg-slate-50 dark:bg-[#202020] hover:bg-slate-100 dark:hover:bg-[#303030] transition cursor-pointer select-none shadow-none"
            >
              <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold text-xs shrink-0">
                PA
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-white hidden md:inline">
                Pinto Admin
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isProfileOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#191919] rounded-2xl shadow-none border border-slate-200 dark:border-[#2A2A2A] p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-2 border-b border-slate-100 dark:border-[#2A2A2A]/80 mb-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Pinto Admin
                  </div>
                  <div className="text-[11px] text-emerald-500 dark:text-emerald-400 font-medium">
                    Super Admin
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                    plookpinto@admin.com
                  </div>
                </div>

                <Link
                  href="/settings"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition"
                >
                  <Settings className="w-3.5 h-3.5 text-slate-400" />
                  <span>ตั้งค่าระบบ & ทีมงาน</span>
                </Link>

                <Link
                  href="/settings/ai"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition"
                >
                  <Sparkles className="w-3.5 h-3.5 text-slate-400" />
                  <span>ผู้ช่วย AI (Copilot)</span>
                </Link>

                <div className="border-t border-slate-100 dark:border-[#2A2A2A]/80 my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    handleLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>ออกจากระบบ (Logout)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}


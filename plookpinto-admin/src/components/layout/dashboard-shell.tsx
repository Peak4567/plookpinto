"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

interface SidebarContextType {
  isCollapsed: boolean;
  toggleSidebar: () => void;
}

const SidebarContext = createContext<SidebarContextType>({
  isCollapsed: false,
  toggleSidebar: () => {},
});

export function useSidebar() {
  return useContext(SidebarContext);
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pinto_sidebar_collapsed");
      if (saved === "true") {
        setIsCollapsed(true);
      }
    } catch {}
    setMounted(true);
  }, []);

  const toggleSidebar = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("pinto_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  };

  return (
    <SidebarContext.Provider value={{ isCollapsed, toggleSidebar }}>
      <div className="bg-[#101010] text-[#F5F5F5] min-h-screen flex flex-col h-screen overflow-hidden transition-colors duration-200">
        <Header />
        <div className="flex flex-1 min-h-0 overflow-hidden relative">
          <Sidebar />
          <main className="flex-1 overflow-y-auto p-6 lg:p-8 bg-[#101010] text-[#F5F5F5]">
            {children}
          </main>
        </div>
      </div>
    </SidebarContext.Provider>
  );
}

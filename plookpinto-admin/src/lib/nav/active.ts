/**
 * Navigation active matching logic for sidebar items.
 * Disambiguates nested routes (e.g. /stores vs /stores/audits, /settings vs /settings/ai)
 * to ensure strictly one active sidebar item at a time.
 * (ADR 0012: Exclusive Route Active Matching)
 */
export function isSidebarItemActive(itemHref: string, currentPath: string): boolean {
  if (itemHref === "/") {
    return currentPath === "/";
  }
  if (itemHref === "/settings") {
    return (
      currentPath === "/settings" ||
      (currentPath.startsWith("/settings/") && !currentPath.startsWith("/settings/ai"))
    );
  }
  if (itemHref === "/stores") {
    return (
      currentPath === "/stores" ||
      (currentPath.startsWith("/stores/") && !currentPath.startsWith("/stores/audits"))
    );
  }
  return currentPath === itemHref || currentPath.startsWith(`${itemHref}/`);
}

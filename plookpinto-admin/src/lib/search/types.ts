export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  category: "เมนูระบบ" | "คำสั่งซื้อ" | "ตรวจสอบ" | "ร้านค้า & สินค้า";
  href: string;
  keywords: string[];
  isRecent?: boolean;
}

export const PLATFORM_SEARCH_INDEX: SearchResultItem[] = [
  {
    id: "nav-users",
    title: "จัดการรายชื่อผู้ใช้",
    subtitle: "บัญชีผู้ใช้ เกษตรกร เจ้าหน้าที่ และผู้ดูแลระบบทั้งหมด",
    category: "เมนูระบบ",
    href: "/users",
    keywords: ["จัดการรายชื่อผู้ใช้", "ผู้ใช้", "ผู้ใช้งาน", "สมาชิก", "users", "user", "บัญชี", "account", "member", "เกษตรกร", "แอดมิน"],
  },
  {
    id: "nav-slips",
    title: "ตรวจสลิป",
    subtitle: "ตรวจสอบสลิปโอนเงินและยืนยันยอด Escrow",
    category: "เมนูระบบ",
    href: "/slips",
    keywords: ["ตรวจสลิป", "ตรวจ", "ตร", "สลิป", "slip", "payment", "โอนเงิน", "ใบเสร็จ", "ยอดเงิน"],
  },
  {
    id: "nav-farm-audits",
    title: "ตรวจสอบฟาร์ม",
    subtitle: "ตรวจเอกสารรับรองมาตรฐาน GAP, Organic, PGS ของสวนเกษตรกร",
    category: "เมนูระบบ",
    href: "/stores/audits",
    keywords: ["ตรวจสอบฟาร์ม", "ตรวจฟาร์ม", "ตรวจ", "ตร", "gap", "organic", "audit", "รับรอง", "ใบรับรอง", "ตรวจแปลง"],
  },
  {
    id: "nav-orders",
    title: "คำสั่งซื้อ",
    subtitle: "จัดการรายการคำสั่งซื้อ สถานะการจัดส่ง และจุดรับมอบ Hub",
    category: "เมนูระบบ",
    href: "/orders",
    keywords: ["คำสั่งซื้อ", "ออเดอร์", "order", "orders", "จุดรับมอบ", "ซื้อขาย", "ยอดขาย"],
  },
  {
    id: "nav-products",
    title: "สินค้าเกษตร (Produce Catalog)",
    subtitle: "รายการผลผลิต สต็อก มาตรฐาน GAP/Organic และอุณหภูมิห้องเย็น",
    category: "เมนูระบบ",
    href: "/products",
    keywords: ["สินค้าเกษตร", "ผลผลิต", "สินค้า", "สต็อก", "catalog", "เมลอน", "มะม่วง", "ผักสลัด", "สตรอว์เบอร์รี"],
  },
  {
    id: "nav-stores",
    title: "ร้านค้า / สวนเกษตรกร",
    subtitle: "บัญชีร้านค้า ค่าคอมมิชชัน Fair-Trade และสถานะเปิดบริการ",
    category: "เมนูระบบ",
    href: "/stores",
    keywords: ["ร้านค้า", "สวน", "ฟาร์ม", "store", "farm", "vendor", "แม่ทา", "ป้าเพ็ญ", "สุพรรณบุรี", "ลุงชัย"],
  },
  {
    id: "nav-chat-stores",
    title: "แชทร้านค้าเกษตรกร",
    subtitle: "พูดคุยและประสานงานกับสวนเกษตรกรแบบเรียลไทม์",
    category: "เมนูระบบ",
    href: "/chat/stores",
    keywords: ["แชท", "แชทร้านค้า", "สนทนา", "chat", "ข้อความ", "คุยสวน", "สอบถาม"],
  },
  {
    id: "nav-chat-issues",
    title: "แจ้งปัญหาเคลมผลผลิต",
    subtitle: "ติดตามข้อร้องเรียน สินค้าช้ำ ล่าช้า และอนุมัติคืนเงิน Escrow",
    category: "เมนูระบบ",
    href: "/chat/issues",
    keywords: ["แจ้งปัญหา", "เคลม", "ข้อพิพาท", "issues", "claim", "ช้ำ", "ล่าช้า", "คืนเงิน", "ร้องเรียน"],
  },
  {
    id: "nav-kri",
    title: "เกณฑ์ KRI & ขนส่งสด",
    subtitle: "กำหนดอุณหภูมิห้องเย็น Cold-Chain (2-4°C, 10-13°C) และเกณฑ์ความสด",
    category: "เมนูระบบ",
    href: "/kri",
    keywords: ["เกณฑ์ kri", "kri", "ขนส่งสด", "ความเย็น", "cold chain", "อุณหภูมิ", "brix", "เกณฑ์", "ตรวจรับ", "ตรวจ", "ตร"],
  },
  {
    id: "nav-reports",
    title: "การเงิน & ขนส่ง",
    subtitle: "รายได้แพลตฟอร์ม เซ็นเซอร์รถเย็น Waybill และรอบตัดจ่ายเกษตรกร",
    category: "เมนูระบบ",
    href: "/reports",
    keywords: ["การเงิน", "ขนส่ง", "รายรับ", "รายจ่าย", "payout", "รายงาน", "finance", "report", "รถเย็น", "waybill"],
  },
  {
    id: "nav-settings-rbac",
    title: "ตั้งค่าทีม Admin & สิทธิ์ RBAC",
    subtitle: "จัดการบัญชีเจ้าหน้าที่และตารางสิทธิ์ 4 มิติ 11 โมดูล",
    category: "เมนูระบบ",
    href: "/settings",
    keywords: ["ตั้งค่า", "admin", "rbac", "สิทธิ์", "บทบาท", "settings", "ผู้ดูแลระบบ"],
  },
  {
    id: "nav-settings-cms",
    title: "จัดการเนื้อหาเว็บไซต์ & นโยบาย (CMS)",
    subtitle: "ควบคุมเวอร์ชันแอป โหมดปิดปรับปรุง และระงับบัญชีผู้ใช้",
    category: "เมนูระบบ",
    href: "/settings/cms",
    keywords: ["cms", "นโยบาย", "เวอร์ชัน", "ระงับผู้ใช้", "รีวิว", "policy"],
  },
  {
    id: "nav-settings-ai",
    title: "ผู้ช่วย AI & ความปลอดภัย Vault",
    subtitle: "กำหนดค่าโมเดล Gemini และจัดเก็บ API Key ใน Vault",
    category: "เมนูระบบ",
    href: "/settings/ai",
    keywords: ["ai", "gemini", "ผู้ช่วย", "vault", "api key", "ความปลอดภัย"],
  },
  // Sample Data Records
  {
    id: "rec-order-0901",
    title: "คำสั่งซื้อ #ORD-2026-0901",
    subtitle: "โรงแรมริมปิง • เมลอนฮิโกะญี่ปุ่น 50 กก. (฿9,000)",
    category: "คำสั่งซื้อ",
    href: "/orders",
    keywords: ["0901", "ord-2026-0901", "โรงแรมริมปิง", "เมลอน", "ฮิโกะ", "คำสั่งซื้อ", "ออเดอร์"],
  },
  {
    id: "rec-order-0899",
    title: "คำสั่งซื้อ #ORD-2026-0899",
    subtitle: "คาเฟ่ใบชา • มะม่วงน้ำดอกไม้ 100 กก. (฿10,600)",
    category: "คำสั่งซื้อ",
    href: "/orders",
    keywords: ["0899", "ord-2026-0899", "คาเฟ่ใบชา", "มะม่วง", "เสาวรส", "คำสั่งซื้อ", "ออเดอร์"],
  },
  {
    id: "rec-slip-9482",
    title: "ตรวจสลิป #TRX-9482",
    subtitle: "โรงแรมริมปิง ยอดโอน ฿3,200 (SCB ไป ธ.ก.ส.)",
    category: "ตรวจสอบ",
    href: "/slips",
    keywords: ["trx-9482", "9482", "สลิป", "ตรวจสลิป", "ตรวจ", "ตร", "ริมปิง", "3200"],
  },
  {
    id: "rec-audit-0042",
    title: "ตรวจสอบฟาร์ม: สวนป้าเพ็ญ เชียงใหม่",
    subtitle: "ต่ออายุใบรับรอง Organic Thailand (รออนุมัติ)",
    category: "ตรวจสอบ",
    href: "/stores/audits",
    keywords: ["สวนป้าเพ็ญ", "ป้าเพ็ญ", "organic", "ตรวจสอบฟาร์ม", "ตรวจ", "ตร", "เชียงใหม่"],
  },
];

export function searchPlatform(query: string): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // Return top popular suggestions (Google / YouTube default)
    return PLATFORM_SEARCH_INDEX.slice(0, 6);
  }

  // Rank matches: items whose title starts with query first, then title contains, then keywords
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

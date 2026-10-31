export interface ChatMessage {
  id: string;
  conversation_id: number;
  sender_type: "admin" | "vendor";
  sender_name: string;
  content: string;
  created_at: string;
  image_url?: string;
}

export interface ChatConversation {
  id: number;
  shop_id: number;
  farm_name: string;
  location: string;
  initials: string;
  avatar_bg: string;
  avatar_text: string;
  last_message: string;
  last_time: string;
  unread_count: number;
  product_count: number;
}

export const QUICK_REPLIES = [
  "ได้รับเอกสารตรวจแปลงแล้ว",
  "ผ่านเกณฑ์ตรวจรับเข้า KRI",
  "ขอสลิปเพิ่มเติม",
  "อุณหภูมิรถขนส่งเป็นไปตามเกณฑ์มาตรฐาน",
];

export function formatTimeAgo(timeString: string): string {
  if (!timeString) return "เมื่อสักครู่";
  return timeString;
}

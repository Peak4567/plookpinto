// ขั้นตอนคำสั่งซื้อ (ดู docs/ORDER_FLOW_SPEC.md และ docs/PAYMENT_SPEC.md)
//   ส่งถึงบ้าน:      pending_payment -> paid -> preparing -> shipped -> completed
//   รับที่โรงเรียน:  pending_payment -> paid -> preparing -> to_school -> ready_for_pickup -> completed
//   ready_for_pickup -> unclaimed เมื่อเลยกำหนดรับ (ยังรับได้ในวันเปิดถัดไป; PORT-V3-PLAN §8)
export type OrderStatus =
  | 'pending_payment' | 'paid' | 'preparing' | 'shipped' | 'to_school' | 'ready_for_pickup' | 'unclaimed' | 'completed' | 'cancelled';
export type ReturnStatus = 'open' | 'refunded' | 'rejected';
export type PayoutStatus = 'awaiting_account' | 'pending' | 'processing' | 'succeeded' | 'failed' | 'manual_paid';
export type DeliveryMethod = 'home' | 'school';
export type EscrowStatus = 'held' | 'released' | 'refunded';

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'รอชำระเงิน',
  paid: 'รอร้านยืนยันคำสั่งซื้อ',
  preparing: 'กำลังจัดเตรียมสินค้า',
  shipped: 'กำลังขนส่ง รอรับสินค้า',
  to_school: 'กำลังนำส่งไปที่โรงเรียน',
  ready_for_pickup: 'สินค้ามาถึงโรงเรียนแล้ว รอรับสินค้า',
  unclaimed: 'เลยกำหนดรับ รับได้ในวันเปิดถัดไป (ไม่รับประกันความสดใหม่)',
  completed: 'ได้รับสินค้าแล้ว',
  cancelled: 'ยกเลิกแล้ว',
};

/** แท็บฝั่งผู้ซื้อที่ใช้จัดกลุ่มสถานะจริง (หน้าบัญชี + หน้าประวัติคำสั่งซื้อ). */
export type OrderStatusTab = 'pending' | 'toShip' | 'toReceive' | 'pickup' | 'toRate' | 'other';

/** สถานะจริง -> แท็บผู้ซื้อ. ใช้ร่วมกันทั้ง account/index.tsx และ history/index.tsx. */
export const ORDER_STATUS_TAB: Record<string, OrderStatusTab> = {
  pending_payment: 'pending',
  paid: 'toShip',
  preparing: 'toShip',
  shipped: 'toReceive',
  to_school: 'toReceive',
  ready_for_pickup: 'pickup',
  unclaimed: 'pickup',
  completed: 'toRate',
  cancelled: 'other',
};

export const ORDER_STATUS_COLOR: Record<OrderStatus, { color: string; bg: string }> = {
  pending_payment: { color: '#64748b', bg: '#f1f5f9' },
  paid: { color: '#2563eb', bg: '#eff6ff' },
  preparing: { color: '#d97706', bg: '#fffbeb' },
  shipped: { color: '#7c3aed', bg: '#f5f3ff' },
  to_school: { color: '#7c3aed', bg: '#f5f3ff' },
  ready_for_pickup: { color: '#0891b2', bg: '#ecfeff' },
  unclaimed: { color: '#b45309', bg: '#fef3c7' },
  completed: { color: '#059669', bg: '#ecfdf5' },
  cancelled: { color: '#dc2626', bg: '#fef2f2' },
};

export const DELIVERY_METHOD_LABEL: Record<DeliveryMethod, string> = {
  home: 'ส่งถึงบ้าน (ไปรษณีย์ไทย)',
  school: 'รับที่โรงเรียน (ประตู 7)',
};

export const ESCROW_STATUS_LABEL: Record<EscrowStatus, string> = {
  held: 'เงินพักไว้ที่บัญชีธนาคารโรงเรียน',
  released: 'สั่งโอนเงินให้ผู้ขายแล้ว',
  refunded: 'สั่งโอนเงินคืนผู้ซื้อแล้ว',
};

export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  open: 'รอแอดมินตรวจสอบคำขอคืนสินค้า',
  refunded: 'อนุมัติคืนเงินแล้ว',
  rejected: 'คำขอคืนสินค้าไม่ได้รับอนุมัติ',
};

export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  awaiting_account: 'รอผู้รับเพิ่มบัญชีธนาคาร',
  pending: 'รอโอน',
  processing: 'กำลังโอน',
  succeeded: 'โอนสำเร็จ',
  failed: 'โอนไม่สำเร็จ',
  manual_paid: 'โอนด้วยตนเองแล้ว',
};

// ธนาคารที่รองรับสำหรับบัญชีรับเงิน (ผู้ขาย) / รับเงินคืน (ผู้ซื้อ)
export const BANKS: { code: string; name: string }[] = [
  { code: 'KBANK', name: 'กสิกรไทย' },
  { code: 'SCB', name: 'ไทยพาณิชย์' },
  { code: 'KTB', name: 'กรุงไทย' },
  { code: 'BBL', name: 'กรุงเทพ' },
  { code: 'BAY', name: 'กรุงศรีอยุธยา' },
  { code: 'TTB', name: 'ทหารไทยธนชาต (ttb)' },
  { code: 'GSB', name: 'ออมสิน' },
  { code: 'BAAC', name: 'ธ.ก.ส.' },
  { code: 'KKP', name: 'เกียรตินาคินภัทร' },
  { code: 'UOB', name: 'ยูโอบี' },
  { code: 'CIMB', name: 'ซีไอเอ็มบี ไทย' },
  { code: 'LHB', name: 'แลนด์ แอนด์ เฮ้าส์' },
];

/** สถานะที่ผู้ซื้อกด "ขอคืนสินค้า" ได้ (completed ได้ภายใน 24 ชม. — ตรวจซ้ำที่ฐานข้อมูล) */
export const BUYER_CAN_REQUEST_RETURN: OrderStatus[] = ['shipped', 'ready_for_pickup', 'completed'];

/** สถานะที่ผู้ซื้อกด "ได้รับสินค้าแล้ว" ได้ */
export const BUYER_CAN_CONFIRM: OrderStatus[] = ['shipped', 'ready_for_pickup', 'unclaimed'];

/** สถานะของออเดอร์รับที่โรงเรียนที่ยังเปิดรับของอยู่ (แท็บ "รอรับ"/การ์ดรับของ). */
export const PICKUP_ACTIVE_STATUSES: OrderStatus[] = ['paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed'];

/** ออเดอร์รับที่โรงเรียน (delivery_method = school). */
export function isSchoolPickupOrder(order: { delivery_method?: string | null }): boolean {
  return order.delivery_method === 'school';
}

/** true เมื่อเป็นออเดอร์รับที่โรงเรียนและสถานะยังเปิดรับของ (รวม unclaimed). */
export function isPickupPending(order: { delivery_method?: string | null; status: string }): boolean {
  return isSchoolPickupOrder(order) && (PICKUP_ACTIVE_STATUSES as string[]).includes(order.status);
}

export const CARRIER_LABEL: Record<string, string> = {
  thailandpost: 'ไปรษณีย์ไทย',
};

// เลขพัสดุรูปแบบ S10 เช่น EF123456789TH
const TRACKING_PATTERN = /[A-Z]{2}\d{9}[A-Z]{2}/;

/** QR บนใบเสร็จ/ฉลากอาจเป็นเลขพัสดุตรง ๆ หรือเป็นลิงก์ติดตามพัสดุ จึงดึงเฉพาะส่วนที่เป็นเลขพัสดุออกมา */
export function extractTrackingNumber(raw: string): string | null {
  const match = raw.toUpperCase().match(TRACKING_PATTERN);
  return match ? match[0] : null;
}

export function trackingUrl(carrier: string | null, trackingNumber: string) {
  if (carrier === 'thailandpost') return `https://track.thailandpost.co.th/?trackNumber=${trackingNumber}`;
  return null;
}

/**
 * ออเดอร์รับที่โรงเรียนที่พร้อมรับ/ค้างรับ แต่เจ้าหน้าที่ยังไม่ส่งมอบ (`handed_over_at` ว่าง).
 * ระหว่างนี้ผู้ซื้อยังกด "ได้รับสินค้าแล้ว" ไม่ได้ (PORT-V3-PLAN §8.1).
 */
export function isAwaitingHandover(
  order: { delivery_method?: string | null; status: string },
  handedOverAt: string | null | undefined
): boolean {
  return isSchoolPickupOrder(order) && (order.status === 'ready_for_pickup' || order.status === 'unclaimed') && !handedOverAt;
}

/** ข้อความปิดยอดอัตโนมัติ/คำแนะนำใต้ปุ่มยืนยัน (days = school_auto_close_days จาก get_public_settings, ค่าเริ่มต้น 3). */
export function autoCloseNote(status: string, schoolAutoCloseDays: number = 3): string | undefined {
  if (status === 'shipped') return 'หากไม่กดยืนยัน ระบบจะปิดยอดอัตโนมัติตามวันที่กำหนด';
  if (status === 'ready_for_pickup') return `หากไม่กดยืนยัน ระบบจะปิดงานอัตโนมัติ ภายใน ${schoolAutoCloseDays} วัน`;
  if (status === 'unclaimed') return 'กดยืนยันเมื่อรับสินค้าที่โรงเรียนแล้ว';
  return undefined;
}

// ขั้นตอนคำสั่งซื้อ (ดู docs/ORDER_FLOW_SPEC.md และ docs/PAYMENT_SPEC.md)
//   ส่งถึงบ้าน:      pending_payment -> paid -> preparing -> shipped -> completed
//   รับที่โรงเรียน:  pending_payment -> paid -> preparing -> to_school -> ready_for_pickup -> completed
export type OrderStatus =
  | 'pending_payment' | 'paid' | 'preparing' | 'shipped' | 'to_school' | 'ready_for_pickup' | 'completed' | 'cancelled';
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
  completed: 'ได้รับสินค้าแล้ว',
  cancelled: 'ยกเลิกแล้ว',
};

export const ORDER_STATUS_COLOR: Record<OrderStatus, { color: string; bg: string }> = {
  pending_payment: { color: '#64748b', bg: '#f1f5f9' },
  paid: { color: '#2563eb', bg: '#eff6ff' },
  preparing: { color: '#d97706', bg: '#fffbeb' },
  shipped: { color: '#7c3aed', bg: '#f5f3ff' },
  to_school: { color: '#7c3aed', bg: '#f5f3ff' },
  ready_for_pickup: { color: '#0891b2', bg: '#ecfeff' },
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
export const BUYER_CAN_CONFIRM: OrderStatus[] = ['shipped', 'ready_for_pickup'];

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

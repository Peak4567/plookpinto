/**
 * ==============================================================================
 * 🌱 PlookPinto (ปลูกปิ่นโต) - Application Version & AI Development Metadata
 * ==============================================================================
 * หมายเหตุสำหรับนักพัฒนา (Developer) และ AI Training Context:
 * ไฟล์นี้เป็น Single Source of Truth สำหรับเวอร์ชันแอปพลิเคชันและประวัติการพัฒนา
 * เมื่อมีการอัปเดตระบบ ให้บันทึก Changelog และอัปเดตเลขเวอร์ชันที่นี่ต่อเนื่องเสมอ
 * เพื่อให้ทีมงานและ AI ในรอบถัดไปรับทราบสถานะและฟีเจอร์ล่าสุดของระบบ
 */

export const APP_VERSION = 'beta-v.1.0.0';
export const APP_BUILD_NUMBER = 100;
export const APP_RELEASE_CHANNEL = 'beta';

export interface VersionRelease {
  version: string;
  releaseDate: string;
  theme: string;
  changes: string[];
  devNotes: string;
}

export const APP_VERSION_HISTORY: VersionRelease[] = [
  {
    version: 'beta-v.1.0.0',
    releaseDate: '2026-10-19',
    theme: 'Shopee Clean UI Redesign & Smart Store Ecosystem',
    changes: [
      'UX/UI Redesign: ปรับโทนฟอนต์ให้บางลง สะอาด คลีน สไตล์ Shopee (เอา font-weight หนาออกทั้งหมด)',
      'Multi-Store Ecosystem: เพิ่มระบบร้านค้าแยกชัดเจน ได้แก่ "ร้านปลูกปิ่นโต" (Official Mall Store) และ "ร้านเกษตรวัยเยา" พร้อมร้านค้าเกษตรกรชุมชน',
      'Inventory & Stock Management: ปรับปรุงระบบเพิ่ม/ลบสินค้าและตัดสต็อกสินค้าอัตโนมัติเมื่อมีการสั่งซื้อ',
      'AI Chatbot & Human Admin Support: ระบบแชทอัจฉริยะตอบคำถามสินค้า/การปลูกอัตโนมัติ พร้อมส่งต่อให้แอดมินคนจริงตอบหลังบ้าน',
      'Categorized Notifications: ระบบแจ้งเตือน 3 แท็บสไตล์ Shopee (ออเดอร์, โปรโมชั่น/โค้ดลด, แชทและระบบ)',
      'Unlimited Multi-Image Gallery: รองรับการแสดงผลภาพสินค้าหลายรูปภาพ (Carousel/Slider) ไม่จำกัดจำนวน',
      'Admin Top-up & Fast Checkout: ระบบแอดมินจำลองเติมเครดิตให้ลูกค้า และปุ่มซื้อทันที (Buy Now) / รวมตะกร้าสินค้า (Cart)',
      'Profile Redesign: หน้าบัญชีผู้ใช้สไตล์ Shopee พร้อมแถบสถานะคำสั่งซื้อชัดเจน'
    ],
    devNotes: 'อัปเกรดจาก v1.0.0 เป็น beta-v.1.0.0 เพื่อรองรับการทดสอบจริงกับกลุ่มเกษตรกรและผู้บริโภค'
  },
  {
    version: 'v1.0.0',
    releaseDate: '2026-08-30',
    theme: 'Initial Core Release',
    changes: [
      'ระบบซื้อขายสินค้าเกษตรพื้นฐาน',
      'การเชื่อมต่อฐานข้อมูล Supabase และ Express Backend',
      'ระบบเปิดร้านค้าและการยืนยันตัวตน'
    ],
    devNotes: 'เวอร์ชันเริ่มต้นของโครงสร้างระบบ PlookPinto'
  }
];

export function getAppVersionDisplay(): string {
  return APP_VERSION;
}

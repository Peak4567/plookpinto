// supabase/functions/_shared/carriers/index.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7 / G.2
//
// จุดเดียวที่ shipment-track / shipment-poll / admin-shipping-config ใช้เลือก
// carrier adapter ตามคอลัมน์ carriers.adapter เพื่อให้แอดมินเพิ่มผู้ให้บริการ
// รายใหม่ได้ในอนาคตโดยไม่ต้องแก้ Edge Function (เพิ่ม adapter ใหม่ในไฟล์นี้พอ)

import type { CarrierAdapter, CarrierTrackResult } from "./types.ts";
import { normalizeThaiPostDate, thailandPostAdapter } from "./thailandpost.ts";

export * from "./types.ts";
export { normalizeThaiPostDate };

// ผู้ให้บริการแบบ manual (เช่น Kerry/Flash/J&T/อื่น ๆ ที่ยังไม่มี API เชื่อมต่อ):
// ไม่มีการเรียก API จริง ผู้ขาย/แอดมินกรอกเลขพัสดุเองและมีแค่ลิงก์ติดตามภายนอก
// svc_shipments_due_for_poll() กรอง adapter='manual' ออกไปแล้ว จึงไม่ถูกเรียก track()
// จาก shipment-poll ตามปกติ — ฟังก์ชันนี้มีไว้เผื่อถูกเรียกตรง (เช่น test_carrier)
const manualAdapter: CarrierAdapter = {
  code: "manual",
  track(): Promise<Record<string, CarrierTrackResult>> {
    return Promise.resolve({});
  },
};

const ADAPTERS: Record<string, CarrierAdapter> = {
  thailand_post: thailandPostAdapter,
  manual: manualAdapter,
};

export function getCarrierAdapter(adapter: string): CarrierAdapter {
  const found = ADAPTERS[adapter];
  if (!found) {
    throw new Error(`unknown_carrier_adapter:${adapter}`);
  }
  return found;
}

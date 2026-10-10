// supabase/functions/_shared/carriers/types.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.7
//
// ชนิดข้อมูลร่วมของ carrier adapter ทุกตัว (ไม่ผูกกับผู้ให้บริการเจ้าใดเจ้าหนึ่ง)

export type ShipmentStatus =
  | "pending"
  | "info_received"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "failed_attempt"
  | "returned"
  | "exception"
  | "unknown";

export interface CarrierTrackEvent {
  /** ISO 8601 timestamp (แปลงเป็น UTC แล้ว) */
  event_at: string;
  status: ShipmentStatus;
  carrier_status_code: string;
  description: string;
  location: string | null;
  raw: unknown;
}

export interface CarrierTrackResult {
  status: ShipmentStatus;
  events: CarrierTrackEvent[];
}

export interface CarrierTrackContext {
  apiKey: string;
  getToken(): Promise<string | null>;
  saveToken(token: string, expiresAt: Date): Promise<void>;
}

export interface CarrierAdapter {
  code: string;
  track(
    trackingNos: string[],
    ctx: CarrierTrackContext,
  ): Promise<Record<string, CarrierTrackResult>>;
}

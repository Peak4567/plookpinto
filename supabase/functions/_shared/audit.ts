// _shared/audit.ts
// Owner: BE-1
//
// เขียน audit log จาก Edge Function ผ่าน public.svc_write_audit (service role)
// ห้าม throw เด็ดขาด (ไม่ควรทำให้ธุรกรรมหลักล้มเหลวเพราะ audit เขียนไม่สำเร็จ)
// ห้ามส่ง secret/OTP/password ใด ๆ เข้า details

import { serviceClient } from "./clients.ts";

export interface AuditEntry {
  actorUserId?: number | null;
  actorKind: "user" | "admin" | "system" | "service";
  action: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
}

export async function audit(entry: AuditEntry): Promise<void> {
  try {
    const supabase = serviceClient();
    const { error } = await supabase.rpc("svc_write_audit", {
      p_actor_user_id: entry.actorUserId ?? null,
      p_actor_kind: entry.actorKind,
      p_action: entry.action,
      p_entity_type: entry.entityType ?? null,
      p_entity_id: entry.entityId ?? null,
      p_details: entry.details ?? {},
      p_ip: entry.ip ?? null,
    });
    if (error) {
      console.error("audit.write error:", error.message);
    }
  } catch (err) {
    console.error("audit.write unexpected error:", err);
  }
}

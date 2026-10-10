// _shared/secrets.ts
// Owner: BE-1
//
// Wrapper เรียก svc_secret_* (Vault, service role เท่านั้น) ตาม DESIGN-V2.md
// A.1 / E.6 — ห้าม log หรือคืนค่า secret เต็มออกไปยัง client เด็ดขาด

import { serviceClient } from "./clients.ts";
import { AppError } from "./errors.ts";

export interface SecretStatus {
  is_set: boolean;
  last4: string | null;
  updated_at: string | null;
}

export async function getSecret(name: string): Promise<string | null> {
  const supabase = serviceClient();
  const { data, error } = await supabase.rpc("svc_secret_get", { p_name: name });
  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถอ่านค่าตั้งค่าลับได้");
  }
  return (data as string | null) ?? null;
}

export async function setSecret(name: string, value: string): Promise<void> {
  const supabase = serviceClient();
  const { error } = await supabase.rpc("svc_secret_set", { p_name: name, p_value: value });
  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถบันทึกค่าตั้งค่าลับได้");
  }
}

export async function deleteSecret(name: string): Promise<void> {
  const supabase = serviceClient();
  const { error } = await supabase.rpc("svc_secret_delete", { p_name: name });
  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถลบค่าตั้งค่าลับได้");
  }
}

export async function secretStatus(name: string): Promise<SecretStatus> {
  const supabase = serviceClient();
  const { data, error } = await supabase.rpc("svc_secret_status", { p_name: name });
  if (error) {
    throw new AppError("INTERNAL", 500, "ไม่สามารถตรวจสอบสถานะค่าตั้งค่าลับได้");
  }
  return data as SecretStatus;
}

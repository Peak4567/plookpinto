import { getPool } from '../db.js';

export type WalletGatewayId = 'kbank_qr' | 'truemoney_qr';

export interface GatewayConfigRow {
  provider: WalletGatewayId;
  display_name: string;
  enabled: boolean;
  is_sandbox: boolean;
  credentials: Record<string, string>;
  verified_at: Date | null;
  last_check_status: 'unconfigured' | 'ready' | 'error';
  last_check_message: string | null;
  updated_at: Date;
}

export interface PublicGatewayStatus {
  provider: WalletGatewayId;
  display_name: string;
  enabled: boolean;
  is_sandbox: boolean;
  ready: boolean;
  status: 'unconfigured' | 'ready' | 'error';
  message: string;
}

export function isGatewayReady(row: GatewayConfigRow | null): boolean {
  if (!row) return false;
  return row.enabled && row.last_check_status === 'ready' && row.verified_at !== null;
}

export function toPublicGatewayStatus(row: GatewayConfigRow): PublicGatewayStatus {
  const ready = isGatewayReady(row);
  return {
    provider: row.provider,
    display_name: row.display_name,
    enabled: row.enabled,
    is_sandbox: row.is_sandbox,
    ready,
    status: row.last_check_status,
    message: ready ? 'พร้อมใช้งาน' : 'ระบบยังไม่สามารถใช้งานได้',
  };
}

export async function loadAllGatewayConfigs(): Promise<GatewayConfigRow[]> {
  const r = await getPool().query(
    `SELECT provider, display_name, enabled, is_sandbox, credentials, verified_at,
            last_check_status, last_check_message, updated_at
       FROM public.payment_gateway_configs
      ORDER BY provider`,
  );
  return r.rows as GatewayConfigRow[];
}

export async function loadGatewayConfig(provider: WalletGatewayId): Promise<GatewayConfigRow | null> {
  const r = await getPool().query(
    `SELECT provider, display_name, enabled, is_sandbox, credentials, verified_at,
            last_check_status, last_check_message, updated_at
       FROM public.payment_gateway_configs
      WHERE provider = $1`,
    [provider],
  );
  return (r.rows[0] as GatewayConfigRow | undefined) ?? null;
}

export async function recordGatewayVerification(
  provider: WalletGatewayId,
  ok: boolean,
  message: string,
  adminUserId: number,
  autoEnableOnSuccess = true,
): Promise<GatewayConfigRow | null> {
  const r = await getPool().query(
    `UPDATE public.payment_gateway_configs
        SET last_check_status = $2,
            last_check_message = $3,
            verified_at = CASE WHEN $4 THEN NOW() ELSE NULL END,
            enabled = CASE WHEN $4 AND $5 THEN true ELSE enabled END,
            updated_by = $6,
            updated_at = NOW()
      WHERE provider = $1
      RETURNING provider, display_name, enabled, is_sandbox, credentials, verified_at,
                last_check_status, last_check_message, updated_at`,
    [provider, ok ? 'ready' : 'error', message, ok, autoEnableOnSuccess, adminUserId],
  );
  return (r.rows[0] as GatewayConfigRow | undefined) ?? null;
}

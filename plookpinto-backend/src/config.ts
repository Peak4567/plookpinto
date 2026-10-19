import { parseIpAllowlist } from './payments/webhook-guard.js';

export interface ConfigReport {
  errors: string[];
  warnings: string[];
}

/**
 * Startup configuration check. Errors stop the server (server.tsx exits); warnings are logged.
 * Production requires SUPABASE_URL, PAYMENT_WEBHOOK_TOKEN and PUBLIC_BASE_URL (docs/AUTH-MIGRATION-DESIGN.md §E.1).
 */
export function checkConfig(env: NodeJS.ProcessEnv = process.env): ConfigReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const get = (k: string): string => (env[k] ?? '').trim();
  const isProd = get('NODE_ENV') === 'production';

  if (!get('DATABASE_URL')) errors.push('DATABASE_URL is required');

  const supabaseUrl = get('SUPABASE_URL');
  if (!supabaseUrl) {
    const msg = 'SUPABASE_URL is not set: every user-facing endpoint will answer 401';
    if (isProd) errors.push(msg); else warnings.push(msg);
  }
  if (get('SUPABASE_JWT_SECRET') && !supabaseUrl) {
    errors.push('SUPABASE_JWT_SECRET requires SUPABASE_URL (the token issuer is derived from it)');
  }

  if (isProd) {
    if (!get('PAYMENT_WEBHOOK_TOKEN')) errors.push('PAYMENT_WEBHOOK_TOKEN is required in production');
    if (!get('PUBLIC_BASE_URL')) errors.push('PUBLIC_BASE_URL is required in production (webhook and CSV links)');
    if (get('ALLOW_MOCK_PAY') === 'true') errors.push('ALLOW_MOCK_PAY=true is not allowed in production');
    if (get('PAYMENT_PROVIDER') === 'mock') warnings.push('PAYMENT_PROVIDER=mock in production: no real money is collected');
  } else if (!get('PAYMENT_WEBHOOK_TOKEN')) {
    warnings.push('PAYMENT_WEBHOOK_TOKEN is not set: webhooks are refused (503) until it is configured');
  }

  if (get('TRUST_PROXY') === 'true') errors.push('TRUST_PROXY=true is not allowed (use a hop count or "loopback")');

  try {
    parseIpAllowlist(get('WEBHOOK_ALLOWED_IPS'));
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  return { errors, warnings };
}

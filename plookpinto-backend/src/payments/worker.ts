import { getPool } from '../db.js';
import { getPayoutProvider, payoutProviderName } from './registry.js';
import { canInquire, expireNow, inquireAndConfirm, loadPayment } from './service.js';
import { env, maskAccount, safeError } from './util.js';

interface PayoutRow {
  id: number;
  amount: string;
  bank_code: string | null;
  account_no: string | null;
  account_name: string | null;
  order_no: string | null;
}

/*
 * Payout worker (every PAYOUT_INTERVAL_MS, default 60 s). Disabled when PAYOUT_PROVIDER=manual_bulk.
 *  1. Poll payouts left in 'processing' by an earlier tick (provider answered "processing"): we stored
 *     provider/provider_ref on the row, so ask getTransferStatus and complete_payout when final.
 *     Rows in 'processing' WITHOUT provider_ref (worker crashed mid-transfer) are only logged: the outcome is
 *     unknown, so an admin must check the bank and use "mark paid" (never auto re-send).
 *  2. claim_payouts(10) -> transfer -> complete_payout(success/failed).
 * A failed payout stays 'failed' until an admin presses retry (no blind auto-retry with real money).
 */

const normalizeClaimed = (rows: Record<string, unknown>[]): number[] => {
  let list: unknown[] = rows;
  const only = rows.length === 1 ? rows[0] : undefined;
  if (only && 'claim_payouts' in only) {
    const v = only['claim_payouts'];
    list = typeof v === 'string' ? (JSON.parse(v) as unknown[]) : Array.isArray(v) ? v : [];
  }
  return list
    .map((r) => Number((r as Record<string, unknown>)['id']))
    .filter((n) => Number.isInteger(n) && n > 0);
};

const loadPayouts = async (ids: number[]): Promise<PayoutRow[]> => {
  if (ids.length === 0) return [];
  const r = await getPool().query(
    `SELECT p.id, p.amount, p.bank_code, p.account_no, p.account_name, o.order_no
       FROM payouts p LEFT JOIN orders o ON o.id = p.order_id
      WHERE p.id = ANY($1::int[]) ORDER BY p.id`,
    [ids],
  );
  return r.rows as PayoutRow[];
};

const complete = async (id: number, ok: boolean, provider: string, ref: string | null, error: string | null) => {
  await getPool().query('SELECT public.complete_payout($1,$2,$3,$4,$5) AS r', [id, ok, provider, ref, error]);
};

let payoutRunning = false;

const pollProcessing = async (): Promise<void> => {
  const provider = getPayoutProvider();
  if (!provider.getTransferStatus) return;
  const r = await getPool().query(
    `SELECT id, provider_ref FROM payouts
      WHERE status = 'processing' AND provider = $1 AND provider_ref IS NOT NULL
        AND processed_at < now() - interval '1 minute'
      ORDER BY id LIMIT 20`,
    [provider.id],
  );
  for (const row of r.rows as { id: number; provider_ref: string }[]) {
    try {
      const s = await provider.getTransferStatus(row.provider_ref);
      if (s.status === 'succeeded') {
        await complete(row.id, true, provider.id, row.provider_ref, null);
        console.log(`[payout] #${row.id} succeeded (polled)`);
      } else if (s.status === 'failed') {
        await complete(row.id, false, provider.id, row.provider_ref, s.error ?? 'transfer failed');
        console.warn(`[payout] #${row.id} failed (polled): ${s.error ?? ''}`);
      }
    } catch (err) {
      console.error(`[payout] #${row.id} status poll error: ${safeError(err)}`);
    }
  }
  const stuck = await getPool().query(
    `SELECT count(*)::int AS n FROM payouts
      WHERE status = 'processing' AND provider_ref IS NULL AND processed_at < now() - interval '30 minutes'`,
  );
  const n = (stuck.rows[0] as { n: number } | undefined)?.n ?? 0;
  if (n > 0) console.warn(`[payout] ${n} payout(s) stuck in processing with unknown outcome - check bank, then mark paid/retry in admin`);
};

const payoutTick = async (): Promise<void> => {
  if (payoutRunning) return;
  payoutRunning = true;
  try {
    const provider = getPayoutProvider();
    await pollProcessing();

    const claimed = await getPool().query('SELECT * FROM public.claim_payouts($1)', [10]);
    const ids = normalizeClaimed(claimed.rows as Record<string, unknown>[]);
    for (const p of await loadPayouts(ids)) {
      const tag = `[payout] #${p.id} -> ${p.bank_code ?? '?'} ${maskAccount(p.account_no ?? '')}`;
      try {
        if (!p.bank_code || !p.account_no || !p.account_name) {
          await complete(p.id, false, provider.id, null, 'missing bank account snapshot');
          console.warn(`${tag} failed: missing bank account snapshot`);
          continue;
        }
        const res = await provider.transfer({
          payoutId: p.id,
          bankCode: p.bank_code,
          accountNo: p.account_no,
          accountName: p.account_name,
          amount: Number(p.amount),
          reference: p.order_no ?? `PO${p.id}`,
        });
        if (res.status === 'succeeded') {
          await complete(p.id, true, provider.id, res.providerRef, null);
          console.log(`${tag} succeeded`);
        } else if (res.status === 'failed') {
          await complete(p.id, false, provider.id, res.providerRef, res.error ?? 'transfer failed');
          console.warn(`${tag} failed: ${res.error ?? ''}`);
        } else {
          await getPool().query('UPDATE payouts SET provider = $2, provider_ref = $3 WHERE id = $1', [p.id, provider.id, res.providerRef]);
          console.log(`${tag} processing (ref ${res.providerRef})`);
        }
      } catch (err) {
        console.error(`${tag} error: ${safeError(err)}`);
        try {
          await complete(p.id, false, provider.id, null, safeError(err).slice(0, 300));
        } catch (e2) {
          console.error(`${tag} could not record failure: ${safeError(e2)}`);
        }
      }
    }
  } catch (err) {
    console.error(`[payout] tick error: ${safeError(err)}`);
  } finally {
    payoutRunning = false;
  }
};

let expiryRunning = false;

const expiryTick = async (): Promise<void> => {
  if (expiryRunning) return;
  expiryRunning = true;
  try {
    // Final bank inquiry for QR payments past expires_at before the SQL job (grace +10 min) expires them.
    const r = await getPool().query(
      `SELECT id FROM payments
        WHERE status = 'pending' AND expires_at < now() AND provider_ref IS NOT NULL
        ORDER BY expires_at DESC LIMIT 20`,
    );
    for (const row of r.rows as { id: number }[]) {
      const p = await loadPayment(row.id);
      if (p && p.status === 'pending' && canInquire(p.id, 20_000)) await inquireAndConfirm(p);
    }
    await expireNow();
  } catch (err) {
    console.error(`[expiry] tick error: ${safeError(err)}`);
  } finally {
    expiryRunning = false;
  }
};

export const startWorker = (): void => {
  const payoutMs = Number(env('PAYOUT_INTERVAL_MS', '60000')) || 60000;
  const expiryMs = Number(env('EXPIRY_INTERVAL_MS', '60000')) || 60000;

  if (payoutProviderName() === 'manual_bulk') {
    console.log('[worker] PAYOUT_PROVIDER=manual_bulk -> payout worker disabled (use CSV export + mark paid)');
  } else {
    setInterval(() => void payoutTick(), payoutMs);
    console.log(`[worker] payout worker every ${payoutMs} ms (provider ${payoutProviderName()})`);
  }
  setInterval(() => void expiryTick(), expiryMs);
  console.log(`[worker] payment expiry job every ${expiryMs} ms`);
};

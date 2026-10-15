import type { CollectProvider, PayoutProvider } from './types.js';
import { kbankOpenApi } from './providers/kbank-openapi.js';
import { kbankKpgw } from './providers/kbank-kpgw.js';
import { scb } from './providers/scb.js';
import { krungsri } from './providers/krungsri.js';
import { bbl } from './providers/bbl.js';
import { mockCollect } from './providers/mock.js';
import { kbankFundTransfer } from './payout-providers/kbank-fund-transfer.js';
import { manualBulk } from './payout-providers/manual-bulk.js';
import { mockPayout } from './payout-providers/mock.js';
import { env } from './util.js';

const collectProviders: Record<string, CollectProvider> = {
  'kbank-openapi': kbankOpenApi,
  'kbank-kpgw': kbankKpgw,
  scb,
  krungsri,
  bbl,
  mock: mockCollect,
};

const payoutProviders: Record<string, PayoutProvider> = {
  'kbank-fund-transfer': kbankFundTransfer,
  manual_bulk: manualBulk,
  mock: mockPayout,
};

export const collectProviderName = (): string => env('PAYMENT_PROVIDER', 'mock');
export const payoutProviderName = (): string => env('PAYOUT_PROVIDER', 'manual_bulk');

export const getCollectProvider = (): CollectProvider => {
  const name = collectProviderName();
  const p = collectProviders[name];
  if (!p) throw new Error(`unknown PAYMENT_PROVIDER "${name}" (use: ${Object.keys(collectProviders).join(', ')})`);
  return p;
};

export const getPayoutProvider = (): PayoutProvider => {
  const name = payoutProviderName();
  const p = payoutProviders[name];
  if (!p) throw new Error(`unknown PAYOUT_PROVIDER "${name}" (use: ${Object.keys(payoutProviders).join(', ')})`);
  return p;
};

/** Webhook path param -> provider (the URL must name the provider that is actually active). */
export const getCollectProviderById = (id: string): CollectProvider | null => collectProviders[id] ?? null;

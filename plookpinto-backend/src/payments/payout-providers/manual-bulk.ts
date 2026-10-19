import type { PayoutProvider } from '../types.js';

// manual_bulk: the worker is disabled; admin exports a CSV (KBiz bulk upload) and marks payouts paid in the app.
export const manualBulk: PayoutProvider = {
  id: 'manual_bulk',

  async transfer() {
    throw new Error('manual_bulk payout provider does not transfer automatically');
  },
};

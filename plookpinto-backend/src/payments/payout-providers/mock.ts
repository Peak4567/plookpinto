import type { PayoutProvider } from '../types.js';

// Development-only: succeeds, except account numbers ending in "0000" which fail (to test retry paths).
export const mockPayout: PayoutProvider = {
  id: 'mock',

  async transfer({ payoutId, accountNo }) {
    if (accountNo.endsWith('0000')) {
      return { providerRef: `MOCKTX-${payoutId}`, status: 'failed', error: 'mock failure', raw: { mock: true } };
    }
    return { providerRef: `MOCKTX-${payoutId}`, status: 'succeeded', raw: { mock: true } };
  },

  async getTransferStatus() {
    return { status: 'succeeded' };
  },
};

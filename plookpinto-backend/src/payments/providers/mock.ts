import type { CollectProvider } from '../types.js';
import { money2 } from '../util.js';

// Development-only provider. "Paid" state is in memory (lost on restart) and toggled by POST /mock/:id/pay.
const paid = new Map<number, number>();

export const markMockPaid = (paymentId: number, amount: number): void => {
  paid.set(paymentId, amount);
};

const idOf = (providerRef: string): number => Number(providerRef.replace('MOCK-', ''));

export const mockCollect: CollectProvider = {
  id: 'mock',

  async createPayment({ paymentId, amount }) {
    return {
      providerRef: `MOCK-${paymentId}`,
      qrPayload: `MOCKQR|${paymentId}|${money2(amount)}`,
      raw: { mock: true },
    };
  },

  async getPaymentStatus(providerRef) {
    const amount = paid.get(idOf(providerRef));
    if (amount !== undefined) return { status: 'paid', paidAmount: amount, raw: { mock: true } };
    return { status: 'pending', raw: { mock: true } };
  },

  parseWebhook(_headers, body) {
    const b = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const id = Number(b['paymentId']);
    return Number.isInteger(id) && id > 0 ? { paymentId: id, providerRef: `MOCK-${id}` } : null;
  },
};

export type CollectStatus = 'pending' | 'paid' | 'failed' | 'expired';

export interface CreatePaymentInput {
  paymentId: number;
  amount: number;
  reference: string;
  expiresAt: Date;
}

export interface CollectProvider {
  id: string;
  createPayment(p: CreatePaymentInput): Promise<{ providerRef: string; qrPayload: string; raw: unknown }>;
  getPaymentStatus(providerRef: string): Promise<{ status: CollectStatus; paidAmount?: number; raw: unknown }>;
  parseWebhook(headers: Record<string, string>, body: unknown): { providerRef?: string; paymentId?: number } | null;
  cancel?(providerRef: string): Promise<void>;
}

export type TransferStatus = 'succeeded' | 'processing' | 'failed';

export interface TransferInput {
  payoutId: number;
  bankCode: string;
  accountNo: string;
  accountName: string;
  amount: number;
  reference: string;
}

export interface PayoutProvider {
  id: string;
  lookupAccount?(bankCode: string, accountNo: string): Promise<{ accountName: string }>;
  transfer(p: TransferInput): Promise<{ providerRef: string; status: TransferStatus; error?: string; raw: unknown }>;
  getTransferStatus?(providerRef: string): Promise<{ status: TransferStatus; error?: string }>;
}

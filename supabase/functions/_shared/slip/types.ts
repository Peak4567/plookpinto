// _shared/slip/types.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)

export type SlipProviderName = "slipok" | "easyslip";

/** Normalized result shape every adapter must return, regardless of upstream API shape. */
export interface SlipCheckResult {
  /** false when the provider could not read a slip from the image at all. */
  ok: boolean;
  /** Bank transaction reference. Will be normalized (trim + upper) by the caller. */
  transRef: string | null;
  transAt: string | null; // ISO 8601
  amount: number | null;
  senderName: string | null;
  senderAccountMasked: string | null;
  receiverName: string | null;
  receiverAccountMasked: string | null;
  /** Masked PromptPay proxy (phone/national id/ewallet) reported by the provider, if any. */
  receiverProxyMasked: string | null;
  /** true when the provider itself reports this slip/trans_ref was already used before. */
  duplicate: boolean;
  /** Provider-specific error/status code, kept for audit/debugging. */
  providerCode: string | null;
  /** Raw provider response, redacted of full account numbers, for provider_response jsonb column. */
  raw: unknown;
}

export interface SlipProviderConfig {
  apiKey: string;
  /** SlipOK-specific; VERIFY whether required for all SlipOK accounts. */
  branchId?: string;
}

export interface SlipVerifyInput {
  image: Uint8Array;
  contentType: string;
  /** Expected payment amount in THB, used by providers that accept an amount hint (e.g. SlipOK). */
  expectedAmount: number;
}

export interface SlipProvider {
  name: SlipProviderName;
  verify(input: SlipVerifyInput, cfg: SlipProviderConfig): Promise<SlipCheckResult>;
}

/** Minimal shape of payment_settings needed to judge a receiver match. */
export interface ReceiverMatchSettings {
  promptpay_proxy_type: "phone" | "national_id" | "ewallet" | null;
  promptpay_proxy_value: string | null;
  receiver_name: string | null;
  receiver_account_last4: string[];
}

export type ReceiverMatchResult = "match" | "mismatch" | "unknown";

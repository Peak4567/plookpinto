export type SlipVerificationStatus = "pending" | "verified" | "mismatch" | "rejected";

export interface SlipOrderItem {
  name: string;
  quantity: number;
  unit: string;
  price: number;
}

export interface PaymentSlipRecord {
  id: number;
  order_id: number;
  order_code: string;
  buyer_name: string;
  buyer_phone?: string;
  bank_name: string;
  transfer_amount: number;
  order_amount: number;
  transfer_time: string;
  status: SlipVerificationStatus;
  slip_image_url?: string;
  items?: SlipOrderItem[];
}

export function evaluateSlipAmountMatch(
  transferAmount: number,
  orderAmount: number,
  tolerance: number = 0.01
): { isMatch: boolean; difference: number; status: SlipVerificationStatus } {
  const difference = Number((transferAmount - orderAmount).toFixed(2));
  const isMatch = Math.abs(difference) <= tolerance;
  return {
    isMatch,
    difference,
    status: isMatch ? "verified" : "mismatch",
  };
}

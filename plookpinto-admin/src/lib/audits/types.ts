export interface StoreAuditRequest {
  id: number;
  shop_id: number;
  farm_name: string;
  owner_name: string;
  location: string;
  request_type: string;
  badge_color: string;
  cert_number: string;
  issuing_body: string;
  submitted_date: string;
  status: "pending" | "approved" | "rejected";
  id_card_url?: string;
  cert_doc_url?: string;
}

export function validateRejectionReason(reason?: string): { valid: boolean; error?: string } {
  if (!reason || !reason.trim()) {
    return { valid: false, error: "Please enter a rejection reason." };
  }
  if (reason.trim().length > 500) {
    return { valid: false, error: "Reason is too long (maximum 500 characters)." };
  }
  return { valid: true };
}

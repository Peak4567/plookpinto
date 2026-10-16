/**
 * Shared request/response contract types for every RPC and Edge Function action in
 * supabase/DESIGN-V2.md section E. This is the single source of truth other FE packages
 * (FE-2..FE-5) import from — do not redefine these shapes locally in screens/components.
 *
 * Naming convention: `<Name>Input` / `<Name>Output` for RPCs and Edge actions, matching the
 * function/action name in the design doc. Edge Function actions that share one endpoint (e.g.
 * `auth-flow`) are grouped as a discriminated union on the action's output where useful.
 */

// ---------------------------------------------------------------------------
// E.0 Conventions
// ---------------------------------------------------------------------------

export type Money = number; // THB, 2 decimals

/** V3: `ready_for_pickup`, `picked_up`, `unclaimed` are pickup-only statuses. */
export type OrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'shipped'
  | 'completed'
  | 'cancelled'
  | 'refunded'
  | 'ready_for_pickup'
  | 'picked_up'
  | 'unclaimed';
/** V3: `shipping` = parcel delivery, `pickup` = collect at the school gate (ประตู 7). */
export type FulfillmentMethod = 'shipping' | 'pickup';
/** V3: `free` = order total 0 after discounts/coupon (no payment step). */
export type PaymentMethod = 'wallet' | 'promptpay' | 'free';
/** V3: `coupon` = compensation issued as a coupon (no wallet credit). */
export type RefundMethod = 'wallet' | 'manual_transfer' | 'coupon';
export type PaymentStatus = 'pending' | 'verifying' | 'manual_review' | 'paid' | 'rejected' | 'expired' | 'cancelled';
export type RefundStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ShipmentStatus =
  | 'pending'
  | 'info_received'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed_attempt'
  | 'returned'
  | 'exception'
  | 'unknown';
export type StockReason =
  | 'initial'
  | 'legacy_backfill'
  | 'seller_adjust'
  | 'admin_adjust'
  | 'direct_edit'
  | 'order_reserve'
  | 'order_release'
  | 'refund_restock'
  | 'qc_reject';

/** Common error codes shared by RPCs and Edge Functions (full list incl. per-feature codes
 * lives in `src/lib/errors.ts` `ERROR_MESSAGES_TH`). */
export type CommonErrorCode =
  | 'NOT_AUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'ACCOUNT_SUSPENDED'
  | 'MAINTENANCE_MODE'
  | 'INTERNAL'
  | 'UPSTREAM_ERROR';

export interface ProfileAddress {
  house_number: string | null;
  village: string | null;
  soi: string | null;
  road: string | null;
  sub_district: string | null;
  district: string | null;
  province: string | null;
  postal_code: string | null;
}

/** A legal document version the user still has to accept (`app.pending_consents`). */
export interface PendingConsent {
  doc_type: 'terms' | 'privacy' | 'seller_mou';
  version: number;
  title: string;
}

export interface Profile {
  id: number;
  username: string;
  /** V3: `staff` = on-site pickup/QC staff (can only use `staff_*` RPCs). */
  level: 'user' | 'staff' | 'admin';
  status: 'active' | 'suspended';
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  wallet_balance: Money;
  address: ProfileAddress;
  shop: { id: number; status: 'pending' | 'approved' | 'rejected'; shop_name: string } | null;
  /** V3: true when terms or privacy current version is not accepted yet (ConsentGate). */
  needs_consent: boolean;
  /** V3: `[]` when nothing is pending. */
  pending_consents: PendingConsent[];
}

export interface AuthSessionTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

/** Edge Function success/failure envelope (E.0). `callEdge` in `src/lib/api/core.ts` unwraps
 * this and throws `ApiError` on `ok:false`. */
export interface EdgeOk<T> {
  ok: true;
  data: T;
}
export interface EdgeFail {
  ok: false;
  error: { code: string; message: string };
}
export type EdgeEnvelope<T> = EdgeOk<T> | EdgeFail;

// ---------------------------------------------------------------------------
// E.1 Edge Function `auth-flow`
// ---------------------------------------------------------------------------

export interface AuthRegisterInput {
  username: string;
  email: string;
  password: string;
  first_name?: string;
  last_name?: string;
}
export interface AuthRegisterOutput {
  email: string;
  masked_email: string;
}

export interface AuthSignupCompleteOutput {
  profile: Profile;
}

export interface AuthLoginStartInput {
  identifier: string;
  password: string;
}
export type AuthLoginStartOutput =
  | { step: 'otp'; challenge_id: string; email: string; masked_email: string }
  | { step: 'add_email'; challenge_id: string };

export interface AuthLegacySetEmailInput {
  challenge_id: string;
  email: string;
}
export interface AuthLegacySetEmailOutput {
  step: 'otp';
  challenge_id: string;
  email: string;
  masked_email: string;
}

export type AuthResendOtpInput = { challenge_id: string } | { email: string; purpose: 'signup' };
export interface AuthResendOtpOutput {
  masked_email: string;
  next_allowed_at: string;
}

export interface AuthLoginCompleteInput {
  challenge_id: string;
}
export interface AuthLoginCompleteOutput {
  profile: Profile;
}

export interface AuthRecoverStartInput {
  identifier: string;
}
export interface AuthRecoverStartOutput {
  sent: true;
}

export interface AuthRecoverCompleteInput {
  identifier: string;
  code: string;
  new_password: string;
}
export interface AuthRecoverCompleteOutput {
  reset: true;
}

// ---------------------------------------------------------------------------
// E.2 Profile / settings RPCs
// ---------------------------------------------------------------------------

export interface PublicSettingsImageLimit {
  enabled: boolean;
  max_kb: number;
  max_dimension: number;
  jpeg_quality: number;
}
export interface PublicSettingsPayment {
  promptpay_enabled: boolean;
  timeout_minutes: number;
  topup_min: Money;
  topup_max: Money;
}
export interface PublicSettingsVersion {
  latest: string | null;
  min_supported: string | null;
  store_url: string | null;
  message: string | null;
}
/** V3 `get_public_settings().fulfillment`. Times are `'HH:MI'` (Asia/Bangkok). */
export interface PublicFulfillment {
  pickup_enabled: boolean;
  shipping_enabled: boolean;
  pickup_location: string;
  order_cutoff_time: string;
  pickup_start_time: string;
  pickup_deadline_time: string;
  daily_order_cap: number | null;
  weekends_closed: boolean;
}
/** V3 `get_public_settings().legal` — current version number per document type. */
export interface PublicLegalVersions {
  terms: number;
  privacy: number;
  seller_mou: number;
}

export interface PublicSettings {
  is_maintenance_mode: boolean;
  allow_new_registrations: boolean;
  enable_cod: boolean;
  image_limit: PublicSettingsImageLimit;
  payment: PublicSettingsPayment;
  /** @deprecated V3 compat = ceil(refund_window_hours / 24). Use `refund_window_hours`. */
  refund_window_days: number;
  refund_window_hours: number;
  ai_chat_enabled: boolean;
  version: PublicSettingsVersion;
  orders_paused: boolean;
  orders_paused_message: string | null;
  coupon_valid_days: number;
  fulfillment: PublicFulfillment;
  legal: PublicLegalVersions;
  /** Reviews & ratings global switch (DESIGN-REVIEWS A.5). Optional: older backends may omit it. */
  allow_customer_reviews?: boolean;
}

export interface CreateTicketV2Input {
  p_type: string;
  p_subject: string;
  p_message: string;
}
export interface CreateTicketV2Output {
  id: number;
  ticket_no: string;
}

export interface AdminSetUserStatusInput {
  p_user_id: number;
  p_status: 'active' | 'suspended';
  p_reason: string;
  p_reset_email?: boolean;
}
export interface AdminSetUserStatusOutput {
  id: number;
  status: string;
}

export interface AdminSetUserLevelInput {
  p_user_id: number;
  p_level: 'user' | 'staff' | 'admin';
}
export interface AdminSetUserLevelOutput {
  id: number;
  level: 'user' | 'staff' | 'admin';
}

export interface AdminAdjustWalletInput {
  p_user_id: number;
  p_amount: Money;
  p_direction: 'credit' | 'debit';
  p_reason: string;
}
export interface AdminAdjustWalletOutput {
  balance: Money;
}

// ---------------------------------------------------------------------------
// E.3 Catalog / shop / stock RPCs
// ---------------------------------------------------------------------------

export interface ShopDocumentInput {
  doc_type: 'id_card' | 'selfie' | 'farmer_registration';
  storage_path: string;
}
export interface SubmitShopApplicationInput {
  p_shop: {
    shop_name: string;
    category?: string;
    description?: string;
    address?: string;
    age?: number;
    member_count?: number;
  };
  p_documents: ShopDocumentInput[];
}
export interface SubmitShopApplicationOutput {
  shop_id: number;
  status: 'pending';
}

export interface MyShop {
  id: number;
  status: 'pending' | 'approved' | 'rejected';
  shop_name: string;
  category: string | null;
  description: string | null;
  address: string | null;
  age: number | null;
  member_count: number | null;
  reason: string | null;
  [key: string]: unknown;
}
export interface ShopDocument {
  doc_type: string;
  storage_path: string;
  uploaded_at: string;
}
/** `get_my_shop()` → SQL `jsonb_build_object('shop', <shops row>, 'documents', <array>)` or null. */
export type GetMyShopOutput = {
  shop: MyShop;
  documents: ShopDocument[];
} | null;

export interface AdminListShopApplicationsInput {
  p_status?: 'pending' | 'approved' | 'rejected';
  p_limit?: number;
  p_offset?: number;
}
export interface AdminShopApplication {
  shop: MyShop;
  owner: { id: number; username: string; first_name: string | null; last_name: string | null; email: string | null };
  documents: { doc_type: string; storage_path: string; uploaded_at: string }[];
}
export type AdminListShopApplicationsOutput = AdminShopApplication[];

export interface AdminReviewShopInput {
  p_shop_id: number;
  p_decision: 'approve' | 'reject';
  p_reason: string;
}
export interface AdminReviewShopOutput {
  shop_id: number;
  status: string;
}

export interface SellerAdjustStockInput {
  p_product_id: number;
  p_delta: number;
  p_note: string;
}
export interface SellerAdjustStockOutput {
  product_id: number;
  stock: number;
}

export interface GetStockMovementsInput {
  p_product_id?: number | null;
  p_from?: string | null;
  p_to?: string | null;
  p_limit?: number;
  p_offset?: number;
}
export interface StockMovement {
  id: number;
  product_id: number;
  product_name: string;
  change_qty: number;
  balance_after: number;
  reason: StockReason;
  order_id: number | null;
  order_no: string | null;
  note: string | null;
  actor_username: string | null;
  created_at: string;
}
export type GetStockMovementsOutput = StockMovement[];

// ---------------------------------------------------------------------------
// E.4 Orders / wallet / refunds / sales RPCs
// ---------------------------------------------------------------------------

export interface CreateOrderV2Item {
  product_id: number;
  qty: number;
}
export interface CreateOrderV2Input {
  p_items: CreateOrderV2Item[];
  p_promo_code: string | null;
  p_payment_method: 'promptpay' | 'wallet';
  p_client_request_id: string;
  /** V3: coupon code (`coupons.code`), one per order. */
  p_coupon_code?: string | null;
  /** V3: null/omitted ⇒ server picks `shipping` if enabled, else `pickup`. */
  p_fulfillment_method?: FulfillmentMethod | null;
}
export interface CreateOrderV2Output {
  order: {
    id: number;
    order_no: string;
    status: OrderStatus;
    subtotal: Money;
    discount_amount: Money;
    coupon_discount_amount: Money;
    total_amount: Money;
    payment_method: PaymentMethod;
    payment_due_at: string | null;
    fulfillment_method: FulfillmentMethod;
    /** Non-null only when the order is already paid (wallet / free path). */
    pickup_date: string | null;
    /** Non-null only when the order is already paid (wallet / free path). */
    pickup_code: string | null;
  };
}

export interface CancelMyOrderInput {
  p_order_id: number;
  p_reason: string;
}
export interface CancelMyOrderOutput {
  order_id: number;
  status: 'cancelled';
}

export interface ConfirmOrderReceivedInput {
  p_order_id: number;
}
export interface ConfirmOrderReceivedOutput {
  order_id: number;
  status: 'completed';
}

export interface AdminCancelOrderInput {
  p_order_id: number;
  p_reason: string;
  p_restock?: boolean;
}
export interface AdminCancelOrderOutput {
  order_id: number;
  status: OrderStatus;
  refunded_amount: Money;
}

export interface AdminCompleteOrderInput {
  p_order_id: number;
}
export interface AdminCompleteOrderOutput {
  order_id: number;
  status: OrderStatus;
}

export interface GetOrderDetailInput {
  p_order_id: number;
}
export interface OrderDetailItem {
  id: number;
  product_id: number;
  product_name: string;
  image_url: string | null;
  price: Money;
  qty: number;
  subtotal: Money;
  refunded_qty: number;
  shop_id: number | null;
  shop_name: string | null;
}
export interface OrderDetailShipment {
  id: number;
  shop_id: number | null;
  carrier_code: string;
  carrier_name: string;
  tracking_no: string;
  status: ShipmentStatus;
  tracking_url: string | null;
}
export interface OrderDetailRefund {
  id: string;
  status: RefundStatus;
  requested_amount: Money;
  approved_amount: Money | null;
  refund_method: RefundMethod | null;
  created_at: string;
  decided_at: string | null;
}
/** V3 `get_order_detail().pickup` — `null` for shipping orders. Times are `'HH:MI'`. */
export interface OrderDetailPickup {
  location: string;
  start_time: string;
  deadline_time: string;
  can_mark_arrived: boolean;
}
export interface GetOrderDetailOutput {
  order: {
    id: number;
    order_no: string;
    status: OrderStatus;
    payment_method: PaymentMethod;
    subtotal: Money;
    discount_amount: Money;
    /** V3: coupon discount (separate from promo `discount_amount`). */
    coupon_discount_amount: Money;
    total_amount: Money;
    refunded_amount: Money;
    shipping_address: string;
    created_at: string;
    paid_at: string | null;
    payment_due_at: string | null;
    shipped_at: string | null;
    completed_at: string | null;
    cancelled_at: string | null;
    /** V3 pickup fields. */
    fulfillment_method: FulfillmentMethod;
    pickup_date: string | null;
    /** Buyer or admin only; otherwise null. */
    pickup_code: string | null;
    ready_at: string | null;
    arrived_at: string | null;
    picked_up_at: string | null;
    unclaimed_at: string | null;
    postponed_count: number;
    /** Deadline for a refund/claim (`picked_up_at|completed_at + refund_window_hours`), else null. */
    refund_deadline_at: string | null;
  };
  items: OrderDetailItem[];
  payment: { id: string; status: PaymentStatus; amount: Money; expires_at: string } | null;
  shipments: OrderDetailShipment[];
  refunds: OrderDetailRefund[];
  can_request_refund: boolean;
  pickup: OrderDetailPickup | null;
}

/** C7 filter values for `seller_list_orders(p_status)`:
 * - `'completed'` = status in (completed, picked_up)
 * - `'paid'` = status='paid' AND fulfillment_method='shipping' (รอจัดส่ง)
 * - `'pickup_pending'` = fulfillment_method='pickup' AND status in (paid, ready_for_pickup) */
export type SellerOrderListStatus = OrderStatus | 'pickup_pending';

export interface SellerListOrdersInput {
  p_status?: SellerOrderListStatus | null;
  p_limit?: number;
  p_offset?: number;
}
export interface SellerOrderItem {
  order_item_id: number;
  product_id: number;
  product_name: string;
  qty: number;
  price: Money;
  subtotal: Money;
}
export interface SellerOrderRow {
  order_id: number;
  order_no: string;
  status: OrderStatus;
  created_at: string;
  paid_at: string | null;
  buyer_name: string;
  shipping_address: string;
  items: SellerOrderItem[];
  shop_subtotal: Money;
  shipment: { id: number; carrier_code: string; tracking_no: string; status: ShipmentStatus } | null;
  /** V3 */
  fulfillment_method: FulfillmentMethod;
  pickup_date: string | null;
}
export type SellerListOrdersOutput = SellerOrderRow[];

export interface SellerDashboardCountsOutput {
  to_ship: number;
  shipping: number;
  /** V3: completed shipping orders + picked_up pickup orders. */
  completed: number;
  refunded: number;
  cancelled: number;
  total: number;
  /** V3 (C7): pickup orders with fulfillment_method='pickup' AND status in ('paid','ready_for_pickup'). Same set as seller_list_orders(p_status='pickup_pending'). */
  pickup_pending: number;
}

export interface RequestRefundInput {
  p_order_id: number;
  p_reason: string;
  p_amount?: Money | null;
  p_evidence_paths?: string[];
}
export interface RequestRefundOutput {
  refund_id: string;
  status: 'pending';
}

export interface CancelRefundRequestInput {
  p_refund_id: string;
}
export interface CancelRefundRequestOutput {
  refund_id: string;
  status: 'cancelled';
}

export interface AdminListRefundsInput {
  p_status?: RefundStatus;
  p_limit?: number;
  p_offset?: number;
}
export interface AdminRefundRow {
  id: string;
  status: RefundStatus;
  order_id: number;
  order_no: string;
  buyer: { id: number; username: string; name: string };
  requested_amount: Money;
  approved_amount: Money | null;
  reason: string;
  evidence_paths: string[];
  refund_method: RefundMethod | null;
  created_at: string;
  decided_at: string | null;
  order_total: Money;
  order_refunded_amount: Money;
  items: { order_item_id: number; product_name: string; qty: number; refunded_qty: number }[];
}
export type AdminListRefundsOutput = AdminRefundRow[];

export interface AdminDecideRefundInput {
  p_refund_id: string;
  p_decision: 'approve' | 'reject';
  p_method?: RefundMethod;
  p_amount?: Money | null;
  p_restock?: { order_item_id: number; qty: number }[];
  p_admin_note?: string | null;
  p_manual_ref?: string | null;
}
/** V3: coupon issued from an approved refund (`refund_method='coupon'`). */
export interface IssuedCouponSummary {
  id: string;
  code: string;
  amount: Money;
  expires_at: string;
}
export interface AdminDecideRefundOutput {
  refund_id: string;
  status: RefundStatus;
  approved_amount: Money | null;
  order_status: OrderStatus;
  wallet_balance?: Money;
  /** V3: non-null only when approved with `p_method='coupon'`. */
  coupon: IssuedCouponSummary | null;
}

export interface SalesSummaryInput {
  p_from: string;
  p_to: string;
  p_group?: 'day' | 'month';
}
export interface SellerSalesSummaryOutput {
  totals: {
    orders: number;
    items_sold: number;
    gross: Money;
    refunded: Money;
    net: Money;
    commission_rate: number;
    commission: Money;
    estimated_payout: Money;
  };
  series: { period: string; orders: number; items_sold: number; gross: Money; refunded: Money; net: Money }[];
  top_products: { product_id: number; name: string; qty: number; gross: Money }[];
}
export interface AdminSalesSummaryOutput {
  totals: {
    orders: number;
    gross: Money;
    discount: Money;
    refunded: Money;
    net: Money;
    wallet_paid: Money;
    promptpay_paid: Money;
    topups: Money;
    /** F7: order counts by fulfillment method. */
    pickup_orders: number;
    shipping_orders: number;
  };
  series: { period: string; orders: number; gross: Money; refunded: Money; net: Money }[];
  by_shop: { shop_id: number; shop_name: string; orders: number; gross: Money; refunded: Money; net: Money }[];
}

// ---------------------------------------------------------------------------
// E.5 Payments
// ---------------------------------------------------------------------------

export type PaymentQrInput =
  | { purpose: 'order'; order_id: number }
  | { purpose: 'wallet_topup'; amount: Money; idempotency_key: string };

export interface PaymentQrOutput {
  payment_id: string;
  purpose: 'order' | 'wallet_topup';
  order_id: number | null;
  amount: Money;
  qr_payload: string;
  expires_at: string;
  receiver_name: string;
  receiver_masked: string;
  status: PaymentStatus;
}

export interface PaymentSlipVerifyInput {
  payment_id: string;
  slip_path: string;
}
export interface PaymentSlipVerifyOutput {
  payment_id: string;
  status: PaymentStatus;
  order_id: number | null;
  slip_result: 'accepted' | 'rejected' | 'manual_review' | 'late';
  reject_code: string | null;
  message_th: string;
}

export interface AdminListPaymentsInput {
  p_status?: PaymentStatus;
  p_limit?: number;
  p_offset?: number;
}
export interface AdminPaymentSlipRow {
  id: string;
  storage_path: string;
  result: 'accepted' | 'rejected' | 'manual_review' | 'late' | 'error';
  reject_code: string | null;
  trans_ref: string | null;
  amount: Money | null;
  trans_at: string | null;
  receiver_name: string | null;
  receiver_account_masked: string | null;
  created_at: string;
}
export interface AdminPaymentRow {
  id: string;
  purpose: 'order' | 'wallet_topup';
  order_id: number | null;
  order_no: string | null;
  user: { id: number; username: string };
  amount: Money;
  status: PaymentStatus;
  created_at: string;
  expires_at: string;
  slips: AdminPaymentSlipRow[];
}
export type AdminListPaymentsOutput = AdminPaymentRow[];

export interface AdminResolvePaymentInput {
  p_payment_id: string;
  p_decision: 'approve' | 'reject';
  p_note: string;
  p_credit_wallet_if_late?: boolean;
}
export interface AdminResolvePaymentOutput {
  payment_id: string;
  status: PaymentStatus;
  order_status: OrderStatus | null;
}

export type AdminPaymentConfigAction = 'get' | 'update_settings' | 'set_secret' | 'test_provider';
export interface PaymentSettings {
  promptpay_enabled: boolean;
  promptpay_proxy_type: 'phone' | 'national_id' | 'ewallet' | null;
  promptpay_proxy_value: string | null;
  receiver_name: string | null;
  receiver_account_last4: string[];
  slip_provider: 'none' | 'slipok' | 'easyslip';
  slipok_branch_id: string | null;
  require_receiver_match: boolean;
  max_slip_attempts: number;
}
export interface SecretStatus {
  is_set: boolean;
  last4: string | null;
}
export interface AdminPaymentConfigGetOutput {
  settings: PaymentSettings;
  secrets: { slipok: SecretStatus; easyslip: SecretStatus };
}
export type AdminPaymentConfigUpdateInput = Partial<PaymentSettings>;
export interface AdminPaymentConfigUpdateOutput {
  settings: PaymentSettings;
}
export interface AdminPaymentConfigSetSecretInput {
  name: 'slipok' | 'easyslip';
  value: string;
}
export interface AdminPaymentConfigTestProviderInput {
  provider: 'slipok' | 'easyslip';
}
export interface AdminPaymentConfigTestProviderOutput {
  ok: boolean;
  message_th: string;
}

// ---------------------------------------------------------------------------
// E.7 Shipping
// ---------------------------------------------------------------------------

export interface UpsertShipmentInput {
  p_order_id: number;
  p_carrier_code: string;
  p_tracking_no: string;
  p_shop_id?: number | null;
}
export interface UpsertShipmentOutput {
  shipment_id: number;
  order_status: OrderStatus;
}

export interface ShipmentTrackInput {
  order_id: number;
  refresh?: boolean;
}
export interface ShipmentTrackEvent {
  event_at: string;
  status: ShipmentStatus;
  description: string;
  location: string | null;
}
export interface ShipmentTrackShipment {
  id: number;
  shop_id: number | null;
  carrier_code: string;
  carrier_name: string;
  tracking_no: string;
  tracking_url: string | null;
  status: ShipmentStatus;
  last_event_at: string | null;
  last_polled_at: string | null;
  events: ShipmentTrackEvent[];
}
export interface ShipmentTrackOutput {
  shipments: ShipmentTrackShipment[];
  stale?: boolean;
}

export type AdminShippingConfigAction = 'get' | 'update_carrier' | 'set_secret' | 'test_carrier';
/** Columns a non-admin role may read from `carriers` (SELECT grant). */
export interface PublicCarrier {
  code: string;
  name_th: string;
  adapter: 'thailand_post' | 'manual';
  tracking_url_template: string | null;
  sort_order: number;
}
export interface Carrier {
  code: string;
  name_th: string;
  adapter: 'thailand_post' | 'manual';
  is_enabled: boolean;
  tracking_url_template: string | null;
  settings: Record<string, unknown>;
  poll_interval_minutes: number;
  sort_order: number;
}
export interface AdminShippingConfigGetOutput {
  carriers: Carrier[];
  secrets: Record<string, SecretStatus>;
}
export interface AdminShippingConfigUpdateCarrierInput {
  code: string;
  is_enabled?: boolean;
  name_th?: string;
  tracking_url_template?: string | null;
  settings?: Record<string, unknown>;
  poll_interval_minutes?: number;
}
export interface AdminShippingConfigSetSecretInput {
  code: string;
  value: string;
}
export interface AdminShippingConfigTestCarrierInput {
  code: string;
  tracking_no: string;
}
export interface AdminShippingConfigTestCarrierOutput {
  ok: boolean;
  events_count: number;
  message_th: string;
}

// ---------------------------------------------------------------------------
// E.8 AI chat
// ---------------------------------------------------------------------------

export interface AiChatInput {
  session_id?: string;
  message: string;
}
export interface AiChatProductCard {
  product_id: number;
  name: string;
  price: Money;
  sale_price: Money | null;
  image_url: string | null;
  stock: number;
}
export interface AiChatOutput {
  session_id: string;
  reply: string;
  products: AiChatProductCard[];
  usage: { messages_today: number; daily_limit: number };
}

export interface AiSettings {
  model_id: string;
  max_tokens: number;
  max_tool_rounds: number;
  daily_message_limit: number;
  per_minute_limit: number;
  history_messages: number;
  extra_system_prompt: string;
}

// ---------------------------------------------------------------------------
// E.9 Migration helper — Edge `admin-migrate` (used by Peak4567 / admin tooling only)
// ---------------------------------------------------------------------------

export interface AdminMigrateUsersInput {
  dry_run: boolean;
  limit?: number;
}
export interface AdminMigrateUsersOutput {
  migrated: number;
  synthetic_email: number;
  skipped: { id: number; reason: string }[];
}
export interface AdminMigrateDocumentsInput {
  dry_run: boolean;
  limit?: number;
}
export interface AdminMigrateDocumentsOutput {
  moved: number;
  failed: { shop_id: number; doc_type: string; reason: string }[];
}

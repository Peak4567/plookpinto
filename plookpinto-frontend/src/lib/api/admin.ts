/**
 * Typed wrappers for every admin RPC / Edge Function action used by `src/app/(tabs)/admin/**`
 * (package FE-5, supabase/DESIGN-V2.md sections E.2–E.8). Screens should import from here
 * instead of calling `callRpc`/`callEdge` directly, so the request/response shapes stay in one
 * place and match `src/types/api.ts` exactly.
 */
import { callEdge, callRpc } from './core';
import { supabase } from '../supabase';
import type {
  AdminAdjustWalletInput,
  AdminAdjustWalletOutput,
  AdminCancelOrderInput,
  AdminCancelOrderOutput,
  AdminCompleteOrderInput,
  AdminCompleteOrderOutput,
  AdminDecideRefundInput,
  AdminDecideRefundOutput,
  AdminListPaymentsInput,
  AdminListPaymentsOutput,
  AdminListRefundsInput,
  AdminListRefundsOutput,
  AdminListShopApplicationsInput,
  AdminListShopApplicationsOutput,
  AdminPaymentConfigGetOutput,
  AdminPaymentConfigSetSecretInput,
  AdminPaymentConfigTestProviderInput,
  AdminPaymentConfigTestProviderOutput,
  AdminPaymentConfigUpdateInput,
  AdminPaymentConfigUpdateOutput,
  AdminResolvePaymentInput,
  AdminResolvePaymentOutput,
  AdminReviewShopInput,
  AdminReviewShopOutput,
  AdminSalesSummaryOutput,
  AdminSetUserLevelInput,
  AdminSetUserLevelOutput,
  AdminSetUserStatusInput,
  AdminSetUserStatusOutput,
  AdminShippingConfigGetOutput,
  AdminShippingConfigSetSecretInput,
  AdminShippingConfigTestCarrierInput,
  AdminShippingConfigTestCarrierOutput,
  AdminShippingConfigUpdateCarrierInput,
  AiSettings,
  Carrier,
  GetOrderDetailInput,
  GetOrderDetailOutput,
  GetStockMovementsInput,
  GetStockMovementsOutput,
  SalesSummaryInput,
  SellerAdjustStockInput,
  SellerAdjustStockOutput,
  UpsertShipmentInput,
  UpsertShipmentOutput,
} from '../../types/api';

// ---------------------------------------------------------------------------
// E.2 Profile / settings RPCs
// ---------------------------------------------------------------------------

export function adminSetUserStatus(input: AdminSetUserStatusInput) {
  return callRpc<AdminSetUserStatusOutput>('admin_set_user_status', { ...input });
}

export function adminSetUserLevel(input: AdminSetUserLevelInput) {
  return callRpc<AdminSetUserLevelOutput>('admin_set_user_level', { ...input });
}

export function adminAdjustWallet(input: AdminAdjustWalletInput) {
  return callRpc<AdminAdjustWalletOutput>('admin_adjust_wallet', { ...input });
}

// ---------------------------------------------------------------------------
// E.3 Shop applications / stock (admin)
// ---------------------------------------------------------------------------

export function adminListShopApplications(input: AdminListShopApplicationsInput = {}) {
  return callRpc<AdminListShopApplicationsOutput>('admin_list_shop_applications', { ...input });
}

export function adminReviewShop(input: AdminReviewShopInput) {
  return callRpc<AdminReviewShopOutput>('admin_review_shop', { ...input });
}

export function adminAdjustStock(input: SellerAdjustStockInput) {
  return callRpc<SellerAdjustStockOutput>('seller_adjust_stock', { ...input });
}

export function getStockMovements(input: GetStockMovementsInput = {}) {
  return callRpc<GetStockMovementsOutput>('get_stock_movements', { ...input });
}

// ---------------------------------------------------------------------------
// E.4 Orders / refunds / sales (admin)
// ---------------------------------------------------------------------------

export function adminCancelOrder(input: AdminCancelOrderInput) {
  return callRpc<AdminCancelOrderOutput>('admin_cancel_order', { ...input });
}

export function adminCompleteOrder(input: AdminCompleteOrderInput) {
  return callRpc<AdminCompleteOrderOutput>('admin_complete_order', { ...input });
}

export function getOrderDetail(input: GetOrderDetailInput) {
  return callRpc<GetOrderDetailOutput>('get_order_detail', { ...input });
}

export function adminListRefunds(input: AdminListRefundsInput = {}) {
  return callRpc<AdminListRefundsOutput>('admin_list_refunds', { ...input });
}

export function adminDecideRefund(input: AdminDecideRefundInput) {
  return callRpc<AdminDecideRefundOutput>('admin_decide_refund', { ...input });
}

export function adminSalesSummary(input: SalesSummaryInput) {
  return callRpc<AdminSalesSummaryOutput>('admin_sales_summary', { ...input });
}

// ---------------------------------------------------------------------------
// E.5 Payments (admin)
// ---------------------------------------------------------------------------

export function adminListPayments(input: AdminListPaymentsInput = {}) {
  return callRpc<AdminListPaymentsOutput>('admin_list_payments', { ...input });
}

export function adminResolvePayment(input: AdminResolvePaymentInput) {
  return callRpc<AdminResolvePaymentOutput>('admin_resolve_payment', { ...input });
}

export function adminPaymentConfigGet() {
  return callEdge<AdminPaymentConfigGetOutput>('admin-payment-config', { action: 'get' });
}

export function adminPaymentConfigUpdate(input: AdminPaymentConfigUpdateInput) {
  return callEdge<AdminPaymentConfigUpdateOutput>('admin-payment-config', {
    action: 'update_settings',
    ...input,
  });
}

export function adminPaymentConfigSetSecret(input: AdminPaymentConfigSetSecretInput) {
  return callEdge<{ is_set: boolean; last4: string | null }>('admin-payment-config', {
    action: 'set_secret',
    ...input,
  });
}

export function adminPaymentConfigTestProvider(input: AdminPaymentConfigTestProviderInput) {
  return callEdge<AdminPaymentConfigTestProviderOutput>('admin-payment-config', {
    action: 'test_provider',
    ...input,
  });
}

// ---------------------------------------------------------------------------
// E.7 Shipping (admin)
// ---------------------------------------------------------------------------

export function upsertShipment(input: UpsertShipmentInput) {
  return callRpc<UpsertShipmentOutput>('upsert_shipment', { ...input });
}

export function adminShippingConfigGet() {
  return callEdge<AdminShippingConfigGetOutput>('admin-shipping-config', { action: 'get' });
}

/** Edge returns the single updated row as `{ carrier }` (supabase/functions/admin-shipping-config). */
export function adminShippingConfigUpdateCarrier(input: AdminShippingConfigUpdateCarrierInput) {
  return callEdge<{ carrier: Carrier }>('admin-shipping-config', {
    action: 'update_carrier',
    ...input,
  });
}

export function adminShippingConfigSetSecret(input: AdminShippingConfigSetSecretInput) {
  return callEdge<{ is_set: boolean; last4: string | null }>('admin-shipping-config', {
    action: 'set_secret',
    ...input,
  });
}

export function adminShippingConfigTestCarrier(input: AdminShippingConfigTestCarrierInput) {
  return callEdge<AdminShippingConfigTestCarrierOutput>('admin-shipping-config', {
    action: 'test_carrier',
    ...input,
  });
}

// ---------------------------------------------------------------------------
// E.8 AI chat settings (admin) — get via RPC, update via direct table write
// (D matrix: `ai_settings` admin S/U directly, no RPC for writes).
// ---------------------------------------------------------------------------

export function getAiSettings() {
  return callRpc<AiSettings>('get_ai_settings');
}

/** Direct table write (RLS admin S/U per section D) — there is no `update_ai_settings` RPC.
 * `.select('id')` + a row-count check guards against a silent RLS no-op (update matching 0 rows
 * returns `error: null, data: []` from PostgREST, which would otherwise look like success). */
export async function updateAiSettings(patch: Partial<AiSettings>): Promise<void> {
  const { data, error } = await supabase.from('ai_settings').update(patch).eq('id', 1).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('ไม่สามารถบันทึกการตั้งค่าผู้ช่วย AI ได้ (ไม่พบสิทธิ์หรือข้อมูล)');
  }
}

/** Same no-op guard as `updateAiSettings`, for `system_settings.ai_chat_enabled` (the single
 * source of truth for the enable toggle — see `admin/ai/index.tsx`). */
export async function setAiChatEnabled(enabled: boolean): Promise<void> {
  const { data, error } = await supabase.from('system_settings').update({ ai_chat_enabled: enabled }).eq('id', 1).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('ไม่สามารถบันทึกสถานะเปิด/ปิดผู้ช่วย AI ได้ (ไม่พบสิทธิ์หรือข้อมูล)');
  }
}

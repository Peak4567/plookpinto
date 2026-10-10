/**
 * Seller-facing RPC wrappers (FE-4, supabase/DESIGN-V2.md section E.3/E.4/E.7). Screens under
 * `account/open-shop/**`, `income/`, `order-count/`, `product-stock/**` import from here instead
 * of calling `callRpc` with raw function names, so the RPC contract lives in one place.
 *
 * Direct table reads/writes that stay on PostgREST (per the RLS matrix in section D — sellers may
 * select their own `shops`/`products` rows and write the columns granted to them) are done by the
 * screens themselves via `supabase.from(...)`; only server-trusted business logic (stock changes,
 * shop application, orders, shipments, sales) goes through the RPCs wrapped here.
 */
import { callRpc } from './core';
import { supabase } from '../supabase';
import type {
  SubmitShopApplicationInput,
  SubmitShopApplicationOutput,
  GetMyShopOutput,
  MyShop,
  SellerAdjustStockInput,
  SellerAdjustStockOutput,
  GetStockMovementsInput,
  GetStockMovementsOutput,
  SellerListOrdersInput,
  SellerListOrdersOutput,
  SellerDashboardCountsOutput,
  SalesSummaryInput,
  SellerSalesSummaryOutput,
  UpsertShipmentInput,
  UpsertShipmentOutput,
  PublicCarrier,
  ShopDocument,
} from '../../types/api';

export interface MyShopInfo {
  shop: MyShop;
  documents: ShopDocument[];
}

/** `submit_shop_application(p_shop, p_documents)` — E.3. */
export async function submitShopApplication(
  input: SubmitShopApplicationInput
): Promise<SubmitShopApplicationOutput> {
  return callRpc<SubmitShopApplicationOutput>('submit_shop_application', {
    p_shop: input.p_shop,
    p_documents: input.p_documents,
  });
}

/** `get_my_shop()` — E.3. Returns the flat `{shop, documents} | null` shape (SQL `jsonb_build_object('shop', ..., 'documents', ...)`). */
export async function getMyShop(): Promise<MyShopInfo | null> {
  const raw = await callRpc<GetMyShopOutput>('get_my_shop');
  return raw ?? null;
}

/** `seller_adjust_stock(p_product_id, p_delta, p_note)` — E.3. */
export async function sellerAdjustStock(input: SellerAdjustStockInput): Promise<SellerAdjustStockOutput> {
  return callRpc<SellerAdjustStockOutput>('seller_adjust_stock', {
    p_product_id: input.p_product_id,
    p_delta: input.p_delta,
    p_note: input.p_note,
  });
}

/** `get_stock_movements(...)` — E.3. */
export async function getStockMovements(input: GetStockMovementsInput = {}): Promise<GetStockMovementsOutput> {
  return callRpc<GetStockMovementsOutput>('get_stock_movements', {
    p_product_id: input.p_product_id ?? null,
    p_from: input.p_from ?? null,
    p_to: input.p_to ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

/** `seller_list_orders(...)` — E.4. */
export async function sellerListOrders(input: SellerListOrdersInput = {}): Promise<SellerListOrdersOutput> {
  return callRpc<SellerListOrdersOutput>('seller_list_orders', {
    p_status: input.p_status ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

/** `seller_dashboard_counts()` — E.4. */
export async function sellerDashboardCounts(): Promise<SellerDashboardCountsOutput> {
  return callRpc<SellerDashboardCountsOutput>('seller_dashboard_counts');
}

/** `seller_sales_summary(p_from, p_to, p_group)` — E.4. */
export async function sellerSalesSummary(input: SalesSummaryInput): Promise<SellerSalesSummaryOutput> {
  return callRpc<SellerSalesSummaryOutput>('seller_sales_summary', {
    p_from: input.p_from,
    p_to: input.p_to,
    p_group: input.p_group ?? 'day',
  });
}

/** `upsert_shipment(p_order_id, p_carrier_code, p_tracking_no, p_shop_id?)` — E.7. Sellers never
 * pass `p_shop_id`; the RPC forces it to their own shop. */
export async function upsertShipment(input: UpsertShipmentInput): Promise<UpsertShipmentOutput> {
  return callRpc<UpsertShipmentOutput>('upsert_shipment', {
    p_order_id: input.p_order_id,
    p_carrier_code: input.p_carrier_code,
    p_tracking_no: input.p_tracking_no,
    p_shop_id: input.p_shop_id ?? null,
  });
}

/** One row of `seller_list_followers()` — the caller's own shop followers (backend contract). */
export interface SellerFollower {
  user_id: number;
  display_name: string;
  avatar_url: string | null;
  followed_at: string;
}

/** `seller_list_followers()` — returns followers of the caller's approved shop. */
export async function sellerListFollowers(): Promise<SellerFollower[]> {
  const rows = await callRpc<SellerFollower[] | null>('seller_list_followers');
  return Array.isArray(rows) ? rows : [];
}

/** `seller_remove_follower(p_user_id)` — removes one follower from the caller's shop. */
export async function sellerRemoveFollower(input: { p_user_id: number }): Promise<{ ok: true }> {
  return callRpc<{ ok: true }>('seller_remove_follower', { p_user_id: input.p_user_id });
}

/** Enabled carriers, for the tracking-number entry picker (D: `carriers` table, `S is_enabled`
 * for anon/buyer/seller — plain PostgREST read, no RPC needed). */
export async function listEnabledCarriers(): Promise<PublicCarrier[]> {
  // Only the columns granted to non-admin roles. RLS already filters to enabled carriers.
  const { data, error } = await supabase
    .from('carriers')
    .select('code, name_th, adapter, tracking_url_template, sort_order')
    .order('sort_order', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as PublicCarrier[];
}

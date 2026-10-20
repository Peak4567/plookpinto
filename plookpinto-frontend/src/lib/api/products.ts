/**
 * Read helpers for `v_products_with_shop`.
 *
 * The live database may still have the legacy view without `shop_id` (migration
 * 20261020000100 repairs it). PostgREST answers `42703` for that column, which
 * used to blank the home / shop screens because the whole query failed.
 *
 * These helpers retry without `shop_id` and fall back to filtering by
 * `shop_name`, so product browsing keeps working until the migration is
 * applied. Once the column exists (checked once per app session) the normal
 * `shop_id` path is used again.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../supabase';

export const PRODUCT_APPROVED_STATUS = 'อนุมัติ';

/** The subset of `v_products_with_shop` used by the buyer screens. */
export interface ProductRow {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  stock?: number | null;
  sold?: number | null;
  shop_name?: string | null;
  shop_id?: number | null;
  status?: string;
  is_promoted?: boolean;
  created_at?: string;
  sale_price?: number | null;
}

export interface ShopLookup {
  id: number;
  shop_name: string;
}

export interface ProductQuery {
  /** Columns to select; `shop_id` is dropped automatically in fallback mode. */
  columns: string[];
  /** Restrict to these shops (home category chips / shop screen). */
  shopIds?: number[] | null;
  /** Shops already loaded by the caller (fallback name filter + shop_id fill-in). */
  shops?: ShopLookup[];
  /** Apply the home ordering: promoted, best-selling, newest. */
  orderByPopularity?: boolean;
  limit?: number;
}

export interface ProductQueryResult {
  data: ProductRow[] | null;
  error: PostgrestError | null;
}

const SHOP_ID_COLUMN = 'shop_id';

/** null = not probed yet in this app session. */
let shopIdColumnAvailable: boolean | null = null;

function withoutShopId(columns: string[]): string[] {
  return columns.filter((column) => column.trim() !== SHOP_ID_COLUMN);
}

function shopNamesFor(shopIds: number[] | null | undefined, shops: ShopLookup[] | undefined): string[] {
  if (!shopIds?.length || !shops?.length) return [];
  const nameById = new Map(shops.map((shop) => [shop.id, shop.shop_name]));
  const names: string[] = [];
  for (const id of shopIds) {
    const name = nameById.get(id);
    if (name) names.push(name);
  }
  return names;
}

function isMissingShopIdColumn(error: PostgrestError | null): boolean {
  return !!error && error.code === '42703' && /shop_id/i.test(error.message ?? '');
}

/** In fallback mode the view has no shop_id, so derive it from the shop name. */
export function hydrateShopIds(rows: ProductRow[], shops: ShopLookup[] | undefined): void {
  if (!shops?.length) return;
  const idByName = new Map(shops.map((shop) => [shop.shop_name, shop.id]));
  for (const row of rows) {
    if (row.shop_id != null) continue;
    row.shop_id = row.shop_name ? idByName.get(row.shop_name) ?? null : null;
  }
}

function buildQuery(query: ProductQuery, useShopId: boolean) {
  const columns = useShopId ? query.columns : withoutShopId(query.columns);
  let request = supabase
    .from('v_products_with_shop')
    .select(columns.join(', '))
    .eq('status', PRODUCT_APPROVED_STATUS);

  if (query.shopIds) {
    // An explicit empty list means "no shop matches" -> no products.
    if (query.shopIds.length === 0) return null;

    if (useShopId) {
      request = request.in('shop_id', query.shopIds);
    } else {
      const names = shopNamesFor(query.shopIds, query.shops);
      // No shop names loaded yet: return nothing rather than every shop's products.
      if (names.length === 0) return null;
      request = request.in('shop_name', names);
    }
  }

  if (query.orderByPopularity) {
    request = request
      .order('is_promoted', { ascending: false })
      .order('sold', { ascending: false })
      .order('created_at', { ascending: false });
  }
  if (typeof query.limit === 'number') request = request.limit(query.limit);

  return request;
}

async function execute(query: ProductQuery, useShopId: boolean): Promise<ProductQueryResult> {
  const request = buildQuery(query, useShopId);
  if (!request) return { data: [], error: null };
  const { data, error } = await request;
  return { data: (data as ProductRow[] | null) ?? null, error: error ?? null };
}

async function executeFallback(query: ProductQuery): Promise<ProductQueryResult> {
  const result = await execute(query, false);
  if (!result.error && result.data) hydrateShopIds(result.data, query.shops);
  return result;
}

/** List approved products, newest/popular first. */
export async function listProducts(query: ProductQuery): Promise<ProductQueryResult> {
  if (shopIdColumnAvailable === false) return executeFallback(query);

  const result = await execute(query, true);
  if (!isMissingShopIdColumn(result.error)) {
    if (!result.error) shopIdColumnAvailable = true;
    return result;
  }

  shopIdColumnAvailable = false;
  return executeFallback(query);
}

/** Fetch one product by id (any status; the caller decides what to show). */
export async function getProductById(
  id: number | string,
  columns: string[]
): Promise<{ data: ProductRow | null; error: PostgrestError | null }> {
  const run = async (useShopId: boolean) => {
    const selected = (useShopId ? columns : withoutShopId(columns)).join(', ');
    const { data, error } = await supabase
      .from('v_products_with_shop')
      .select(selected)
      .eq('id', id)
      .maybeSingle();
    return { data: (data as ProductRow | null) ?? null, error: error ?? null };
  };

  if (shopIdColumnAvailable === false) return run(false);

  const result = await run(true);
  if (!isMissingShopIdColumn(result.error)) {
    if (!result.error) shopIdColumnAvailable = true;
    return result;
  }

  shopIdColumnAvailable = false;
  return run(false);
}

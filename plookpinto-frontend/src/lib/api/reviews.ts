/**
 * Typed wrappers for the reviews & ratings RPCs (supabase/migrations/20261018001100_reviews.sql).
 * Input keys are the SQL parameter names (`p_*`); output types mirror the JSON keys exactly.
 * Photos are stored in the public `public-media` bucket under `<auth.uid()>/reviews/<uuid>.<ext>`
 * and the RPCs return `photo_paths` only — URLs are built client-side via `reviewPhotoUrl`.
 */
import { callRpc } from './core';
import { publicUrlFor } from '../supabase';

export const REVIEW_PHOTO_BUCKET = 'public-media';
export const REVIEW_MAX_PHOTOS = 3;
export const REVIEW_MAX_COMMENT = 1000;
export const REVIEW_MAX_REPLY = 500;

export type ReviewVisibilityStatus = 'visible' | 'hidden' | 'deleted';

/** Public-facing review row (get_product_reviews / get_shop_rating_summary). Never carries user_id. */
export interface ReviewItem {
  id: number;
  rating: number;
  comment: string | null;
  photo_paths: string[];
  reviewer_name: string;
  created_at: string;
  edited: boolean;
  seller_reply: string | null;
  seller_replied_at: string | null;
}

/** `distribution` keys are the star values as strings ("1".."5"). */
export interface ReviewDistribution {
  '1': number;
  '2': number;
  '3': number;
  '4': number;
  '5': number;
}

export interface ReviewSummary {
  avg_rating: number | null;
  count: number;
  distribution: ReviewDistribution;
}

/** The buyer's own review attached to a reviewable line (list_my_reviewable_items). */
export interface MyReview {
  id: number;
  rating: number;
  comment: string | null;
  photo_paths: string[];
  created_at: string;
  hidden_by_admin: boolean;
  editable: boolean;
}

/** One eligible order line (completed order, inside the 30-day window, or already reviewed). */
export interface ReviewableItem {
  order_id: number;
  product_id: number;
  product_name: string;
  image_url: string | null;
  shop_id: number | null;
  shop_name: string | null;
  deadline_at: string | null;
  review: MyReview | null;
}

export interface ListMyReviewableItemsInput {
  p_order_id?: number | null;
}
export type ListMyReviewableItemsOutput = ReviewableItem[];

export interface UpsertProductReviewInput {
  p_order_id: number;
  p_product_id: number;
  p_rating: number;
  p_comment?: string | null;
  p_photo_paths?: string[];
}
export interface UpsertProductReviewOutput {
  id: number;
  created: boolean;
}

export interface DeleteMyReviewOutput {
  id: number;
  status: 'deleted';
}

export interface GetProductReviewsInput {
  p_product_id: number;
  p_limit?: number;
  p_offset?: number;
  p_rating?: number | null;
}
export interface GetProductReviewsOutput {
  summary: ReviewSummary;
  items: ReviewItem[];
}

export interface GetShopRatingSummaryOutput extends ReviewSummary {
  recent: ReviewItem[];
}

export interface ShopRatingRow {
  shop_id: number;
  avg_rating: number | null;
  count: number;
}

export interface SellerReplyReviewOutput {
  id: number;
  seller_reply: string | null;
  seller_replied_at: string | null;
}

/** seller_list_reviews item: public item + product info + moderation status (shop-owner view). */
export interface SellerReviewItem extends ReviewItem {
  product_id: number;
  product_name: string;
  status: ReviewVisibilityStatus;
}

export interface SellerListReviewsOutput {
  summary: ReviewSummary;
  items: SellerReviewItem[];
}

/** admin_list_reviews item: public item + product/shop names, moderation fields, order link. */
export interface AdminReviewItem extends ReviewItem {
  product_name: string;
  shop_name: string;
  status: ReviewVisibilityStatus;
  moderation_note: string | null;
  moderated_at: string | null;
  order_id: number;
}

export interface AdminListReviewsOutput {
  items: AdminReviewItem[];
}

export interface AdminModerateReviewOutput {
  id: number;
  status: 'visible' | 'hidden';
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Public URL for a review photo path (`public-media` bucket is public-read). */
export function reviewPhotoUrl(path: string): string {
  return publicUrlFor(path, REVIEW_PHOTO_BUCKET);
}

/** Coerces a possibly-string numeric (jsonb numeric may arrive as string) to number | null. */
function toAvg(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Normalises a summary payload so UI code never sees missing keys or string averages. */
export function normalizeReviewSummary(raw: Partial<ReviewSummary> | null | undefined): ReviewSummary {
  const dist = raw?.distribution;
  return {
    avg_rating: toAvg(raw?.avg_rating),
    count: Number(raw?.count ?? 0),
    distribution: {
      '1': Number(dist?.['1'] ?? 0),
      '2': Number(dist?.['2'] ?? 0),
      '3': Number(dist?.['3'] ?? 0),
      '4': Number(dist?.['4'] ?? 0),
      '5': Number(dist?.['5'] ?? 0),
    },
  };
}

const EMPTY_SUMMARY: ReviewSummary = normalizeReviewSummary(null);

// ---------------------------------------------------------------------------
// Buyer
// ---------------------------------------------------------------------------

/** `list_my_reviewable_items(p_order_id)` — eligible lines of the caller's orders (max 100). */
export async function listMyReviewableItems(
  input: ListMyReviewableItemsInput = {}
): Promise<ListMyReviewableItemsOutput> {
  const rows = await callRpc<ListMyReviewableItemsOutput | null>('list_my_reviewable_items', {
    p_order_id: input.p_order_id ?? null,
  });
  return Array.isArray(rows) ? rows : [];
}

/** `upsert_product_review(...)` — insert, or update own review within 7 days. */
export async function upsertProductReview(input: UpsertProductReviewInput): Promise<UpsertProductReviewOutput> {
  return callRpc<UpsertProductReviewOutput>('upsert_product_review', {
    p_order_id: input.p_order_id,
    p_product_id: input.p_product_id,
    p_rating: input.p_rating,
    p_comment: input.p_comment ?? null,
    p_photo_paths: input.p_photo_paths ?? [],
  });
}

/** `delete_my_review(p_review_id)` — soft delete (status = 'deleted'). */
export async function deleteMyReview(reviewId: number): Promise<DeleteMyReviewOutput> {
  return callRpc<DeleteMyReviewOutput>('delete_my_review', { p_review_id: reviewId });
}

// ---------------------------------------------------------------------------
// Public (anon + authenticated)
// ---------------------------------------------------------------------------

/** `get_product_reviews(...)` — visible reviews + summary for one product (limit capped at 50). */
export async function getProductReviews(input: GetProductReviewsInput): Promise<GetProductReviewsOutput> {
  const raw = await callRpc<Partial<GetProductReviewsOutput> | null>('get_product_reviews', {
    p_product_id: input.p_product_id,
    p_limit: input.p_limit ?? 20,
    p_offset: input.p_offset ?? 0,
    p_rating: input.p_rating ?? null,
  });
  return {
    summary: normalizeReviewSummary(raw?.summary),
    items: Array.isArray(raw?.items) ? raw.items : [],
  };
}

/** `get_shop_rating_summary(p_shop_id)` — summary + 5 newest reviews for a shop. */
export async function getShopRatingSummary(shopId: number): Promise<GetShopRatingSummaryOutput> {
  const raw = await callRpc<Partial<GetShopRatingSummaryOutput> | null>('get_shop_rating_summary', {
    p_shop_id: shopId,
  });
  const summary = normalizeReviewSummary(raw);
  return {
    ...summary,
    recent: Array.isArray(raw?.recent) ? raw.recent : [],
  };
}

/** `get_shop_ratings(p_shop_ids)` — avg + count per shop (for shop cards). Max 100 ids. */
export async function getShopRatings(shopIds: number[]): Promise<ShopRatingRow[]> {
  const ids = Array.from(new Set(shopIds)).slice(0, 100);
  if (ids.length === 0) return [];
  const rows = await callRpc<ShopRatingRow[] | null>('get_shop_ratings', { p_shop_ids: ids });
  return Array.isArray(rows)
    ? rows.map((r) => ({ shop_id: Number(r.shop_id), avg_rating: toAvg(r.avg_rating), count: Number(r.count ?? 0) }))
    : [];
}

// ---------------------------------------------------------------------------
// Shop owner
// ---------------------------------------------------------------------------

/** `seller_reply_review(p_review_id, p_reply)` — empty/null reply removes the reply. */
export async function sellerReplyReview(reviewId: number, reply: string | null): Promise<SellerReplyReviewOutput> {
  return callRpc<SellerReplyReviewOutput>('seller_reply_review', {
    p_review_id: reviewId,
    p_reply: reply,
  });
}

/** `seller_list_reviews(...)` — caller's shop reviews (visible + hidden marked) + shop summary. */
export async function sellerListReviews(
  input: { p_limit?: number; p_offset?: number; p_unreplied_only?: boolean } = {}
): Promise<SellerListReviewsOutput> {
  const raw = await callRpc<Partial<SellerListReviewsOutput> | null>('seller_list_reviews', {
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
    p_unreplied_only: input.p_unreplied_only ?? false,
  });
  return {
    summary: normalizeReviewSummary(raw?.summary ?? EMPTY_SUMMARY),
    items: Array.isArray(raw?.items) ? raw.items : [],
  };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

/** `admin_list_reviews(...)` — all reviews with moderation info. */
export async function adminListReviews(
  input: { p_status?: ReviewVisibilityStatus | null; p_limit?: number; p_offset?: number; p_search?: string | null } = {}
): Promise<AdminListReviewsOutput> {
  const raw = await callRpc<Partial<AdminListReviewsOutput> | null>('admin_list_reviews', {
    p_status: input.p_status ?? null,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
    p_search: input.p_search ?? null,
  });
  return { items: Array.isArray(raw?.items) ? raw.items : [] };
}

/** `admin_moderate_review(p_review_id, p_status, p_note)` — hide/unhide a review. */
export async function adminModerateReview(input: {
  p_review_id: number;
  p_status: 'visible' | 'hidden';
  p_note?: string | null;
}): Promise<AdminModerateReviewOutput> {
  return callRpc<AdminModerateReviewOutput>('admin_moderate_review', {
    p_review_id: input.p_review_id,
    p_status: input.p_status,
    p_note: input.p_note ?? null,
  });
}

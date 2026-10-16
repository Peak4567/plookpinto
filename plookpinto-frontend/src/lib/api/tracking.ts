/**
 * Typed wrapper for the read-only shipment tracking Edge Function `track-shipment`
 * (supabase/functions/track-shipment/index.ts, PORT-V3-PLAN §3.10). It never changes order state.
 * Response: `{order_id, delivery_method, status, trackable, tracking_number, carrier, events, fetched_at, stale}`.
 * `trackable=false` means there is nothing to show from the carrier (not home delivery, no tracking
 * number yet, or a carrier without an API) — `events` is then `[]`.
 */
import { callEdge } from './core';

export interface TrackEvent {
  /** ISO timestamp (may be null when the carrier omits it). */
  at: string | null;
  status: string;
  description: string;
  location: string | null;
}

export interface TrackShipmentOutput {
  order_id: number;
  delivery_method: string;
  trackable: boolean;
  tracking_number: string | null;
  carrier: string | null;
  /** Carrier status when `trackable` (e.g. delivered); otherwise the order status. */
  status: string;
  events: TrackEvent[];
  fetched_at: string | null;
  /** True when the carrier could not be reached (or rate-limited) and the cached data is older. */
  stale: boolean;
}

export function trackShipment(orderId: number): Promise<TrackShipmentOutput> {
  return callEdge<TrackShipmentOutput>('track-shipment', { order_id: orderId });
}

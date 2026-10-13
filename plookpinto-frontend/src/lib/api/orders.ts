/**
 * Typed wrappers for buyer-facing order/refund RPCs and the `shipment-track` Edge Function
 * (package FE-3, supabase/DESIGN-V2.md E.4 / E.7). Screens under `cart/`, `order/`, `history/`
 * should import from here instead of calling `callRpc`/`callEdge` directly.
 */
import { callEdge, callRpc } from './core';
import type {
  CancelMyOrderInput,
  CancelMyOrderOutput,
  CancelRefundRequestInput,
  CancelRefundRequestOutput,
  ConfirmOrderReceivedInput,
  ConfirmOrderReceivedOutput,
  CreateOrderV2Input,
  CreateOrderV2Output,
  GetOrderDetailInput,
  GetOrderDetailOutput,
  RequestRefundInput,
  RequestRefundOutput,
  ShipmentTrackInput,
  ShipmentTrackOutput,
} from '../../types/api';

/** V3: `p_coupon_code` (one coupon per order) and `p_fulfillment_method` ('shipping' | 'pickup') are optional. */
export function createOrderV2(input: CreateOrderV2Input): Promise<CreateOrderV2Output> {
  return callRpc<CreateOrderV2Output>('create_order_v2', { ...input });
}

export function cancelMyOrder(input: CancelMyOrderInput): Promise<CancelMyOrderOutput> {
  return callRpc<CancelMyOrderOutput>('cancel_my_order', { ...input });
}

export function confirmOrderReceived(input: ConfirmOrderReceivedInput): Promise<ConfirmOrderReceivedOutput> {
  return callRpc<ConfirmOrderReceivedOutput>('confirm_order_received', { ...input });
}

export function getOrderDetail(input: GetOrderDetailInput): Promise<GetOrderDetailOutput> {
  return callRpc<GetOrderDetailOutput>('get_order_detail', { ...input });
}

export function requestRefund(input: RequestRefundInput): Promise<RequestRefundOutput> {
  return callRpc<RequestRefundOutput>('request_refund', { ...input });
}

export function cancelRefundRequest(input: CancelRefundRequestInput): Promise<CancelRefundRequestOutput> {
  return callRpc<CancelRefundRequestOutput>('cancel_refund_request', { ...input });
}

export function shipmentTrack(input: ShipmentTrackInput): Promise<ShipmentTrackOutput> {
  return callEdge<ShipmentTrackOutput>('shipment-track', { ...input });
}

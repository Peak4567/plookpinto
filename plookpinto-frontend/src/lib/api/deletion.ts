/**
 * Typed wrappers for account deletion (PDPA, migration `20261018000900_account_deletion.sql`, BE-9).
 * Input keys are the SQL parameter names (`p_*`); output types mirror the JSON keys (snake_case).
 *
 * Blocked requests raise `DELETION_BLOCKED` whose server text lists the open items (Thai). Callers
 * should show `ApiError.details` for that code, because `toThaiMessage` only has the generic text.
 */
import { callEdge, callRpc } from './core';

export type DeletionRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface RequestAccountDeletionInput {
  /** ≤ 500 chars. */
  p_reason?: string | null;
}
export interface RequestAccountDeletionOutput {
  request_id: string;
  status: 'pending';
  /** Non-blocking notes shown to the user before/after submitting. */
  warnings: string[];
}

export interface CancelAccountDeletionRequestOutput {
  status: 'cancelled';
}

/** `get_my_deletion_request()` row (latest request) — or `null` when none. */
export interface DeletionRequest {
  id: string;
  status: DeletionRequestStatus;
  reason: string | null;
  requested_at: string;
  decided_at: string | null;
  admin_note: string | null;
}
export type GetMyDeletionRequestOutput = DeletionRequest | null;

export interface AdminListDeletionRequestsInput {
  /** `null` = all statuses. Default `pending`. */
  p_status?: DeletionRequestStatus | null;
  p_limit?: number;
  p_offset?: number;
}
export interface DeletionBlocker {
  code: string;
  text: string;
}
export interface AdminDeletionRequestRow {
  id: string;
  status: DeletionRequestStatus;
  reason: string | null;
  requested_at: string;
  decided_at: string | null;
  admin_note: string | null;
  anonymized_at: string | null;
  cleanup_done_at: string | null;
  user: {
    id: number;
    username: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
  };
  /** Re-evaluated live for pending rows; empty/null otherwise. */
  blockers: DeletionBlocker[] | null;
}
export type AdminListDeletionRequestsOutput = AdminDeletionRequestRow[];

export interface AdminProcessDeletionInput {
  p_request_id: string;
  p_decision: 'approve' | 'reject';
  /** Required for reject. */
  p_note?: string | null;
}
export type AdminProcessDeletionOutput =
  | { request_id: string; status: 'approved'; cleanup_pending: true }
  | { request_id: string; status: 'rejected' };

/** Edge `admin-account-cleanup` (verify_jwt, requireAdmin). Input key = `request_id`. */
export interface AdminAccountCleanupOutput {
  removed_files: number;
}

export function requestAccountDeletion(
  input: RequestAccountDeletionInput = { p_reason: null }
): Promise<RequestAccountDeletionOutput> {
  return callRpc<RequestAccountDeletionOutput>('request_account_deletion', { p_reason: input.p_reason ?? null });
}

export function cancelAccountDeletionRequest(): Promise<CancelAccountDeletionRequestOutput> {
  return callRpc<CancelAccountDeletionRequestOutput>('cancel_account_deletion_request', {});
}

export function getMyDeletionRequest(): Promise<GetMyDeletionRequestOutput> {
  return callRpc<GetMyDeletionRequestOutput>('get_my_deletion_request', {});
}

export function adminListDeletionRequests(
  input: AdminListDeletionRequestsInput = {}
): Promise<AdminListDeletionRequestsOutput> {
  return callRpc<AdminListDeletionRequestsOutput>('admin_list_deletion_requests', {
    p_status: input.p_status === undefined ? 'pending' : input.p_status,
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
}

export function adminProcessDeletion(input: AdminProcessDeletionInput): Promise<AdminProcessDeletionOutput> {
  return callRpc<AdminProcessDeletionOutput>('admin_process_deletion', {
    p_request_id: input.p_request_id,
    p_decision: input.p_decision,
    p_note: input.p_note ?? null,
  });
}

/** Edge `admin-account-cleanup`: removes private files and the auth user after an approved deletion.
 * Idempotent on the server; call again if it failed midway. */
export function adminAccountCleanup(requestId: string): Promise<AdminAccountCleanupOutput> {
  return callEdge<AdminAccountCleanupOutput>('admin-account-cleanup', { request_id: requestId });
}

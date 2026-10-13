/**
 * Typed wrappers for legal documents, consent and account deletion (supabase/DESIGN-V3.md
 * C.1 / C.2, FE-1A). Input keys are the SQL parameter names (`p_*`); output types mirror the
 * JSON keys exactly (snake_case).
 */
import { callEdge, callRpc } from './core';
import type { PendingConsent } from '../../types/api';

// ---------------------------------------------------------------------------
// C.1 Legal documents & consent
// ---------------------------------------------------------------------------

export type LegalDocType = 'terms' | 'privacy' | 'seller_mou';

/** One document version (`get_current_legal_documents` / `get_legal_document`). */
export interface LegalDocument {
  doc_type: LegalDocType;
  version: number;
  title: string;
  content_md: string;
  content_sha256: string;
  published_at: string;
}

export interface GetCurrentLegalDocumentsInput {
  /** null = all three types. */
  p_doc_types?: LegalDocType[] | null;
}
export type GetCurrentLegalDocumentsOutput = LegalDocument[];

export interface GetLegalDocumentInput {
  p_doc_type: LegalDocType;
  /** null/omitted = current version. */
  p_version?: number | null;
}
export type GetLegalDocumentOutput = LegalDocument;

export interface AdminListLegalVersionsInput {
  p_doc_type: LegalDocType;
}
export interface LegalVersionRow {
  version: number;
  title: string;
  published_at: string;
  published_by: { id: number; username: string } | null;
  size_bytes: number;
  content_sha256: string;
  is_current: boolean;
}
export type AdminListLegalVersionsOutput = LegalVersionRow[];

export interface AdminPublishLegalDocumentInput {
  p_doc_type: LegalDocType;
  p_title: string;
  p_content_md: string;
}
export interface AdminPublishLegalDocumentOutput {
  doc_type: LegalDocType;
  version: number;
  published_at: string;
  size_bytes: number;
}

export type AcceptLegalSource = 'reaccept' | 'shop_apply' | 'privacy_screen';
export interface AcceptLegalDocumentsInput {
  p_items: { doc_type: LegalDocType; version: number }[];
  p_source?: AcceptLegalSource;
}
export interface AcceptLegalDocumentsOutput {
  accepted: { doc_type: LegalDocType; version: number }[];
  needs_consent: boolean;
}

export interface MyConsentAccepted {
  doc_type: LegalDocType;
  version: number;
  title: string;
  accepted_at: string;
  is_current: boolean;
}
export interface MyConsents {
  accepted: MyConsentAccepted[];
  pending: PendingConsent[];
}

// ---------------------------------------------------------------------------
// C.2 Account deletion
// ---------------------------------------------------------------------------

export type DeletionRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface RequestAccountDeletionInput {
  /** ≤ 500 chars. */
  p_reason?: string | null;
}
export interface RequestAccountDeletionOutput {
  request_id: string;
  status: 'pending';
  /** Non-blocking notes, e.g. wallet balance will be handled by admin. */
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
  p_status?: DeletionRequestStatus;
  p_limit?: number;
  p_offset?: number;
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
    wallet_balance: number;
  };
  /** Re-evaluated live for pending rows. */
  blockers: { code: string; text: string }[];
}
export type AdminListDeletionRequestsOutput = AdminDeletionRequestRow[];

export interface AdminProcessDeletionInput {
  p_request_id: string;
  p_decision: 'approve' | 'reject';
  /** Required for reject. */
  p_note?: string | null;
}
export type AdminProcessDeletionOutput =
  | { status: 'approved'; auth_user_id: string | null; cleanup_pending: true }
  | { status: 'rejected' };

/** Edge `admin-account-cleanup` (verify_jwt, requireAdmin). Input key = `request_id`. */
export interface AdminAccountCleanupInput {
  request_id: string;
}
export interface AdminAccountCleanupOutput {
  removed_files: number;
}

// ---------------------------------------------------------------------------
// Wrappers
// ---------------------------------------------------------------------------

export function getCurrentLegalDocuments(
  input: GetCurrentLegalDocumentsInput = { p_doc_types: null }
): Promise<GetCurrentLegalDocumentsOutput> {
  return callRpc<GetCurrentLegalDocumentsOutput>('get_current_legal_documents', {
    p_doc_types: input.p_doc_types ?? null,
  });
}

export function getLegalDocument(input: GetLegalDocumentInput): Promise<GetLegalDocumentOutput> {
  return callRpc<GetLegalDocumentOutput>('get_legal_document', {
    p_doc_type: input.p_doc_type,
    p_version: input.p_version ?? null,
  });
}

export function adminListLegalVersions(input: AdminListLegalVersionsInput): Promise<AdminListLegalVersionsOutput> {
  return callRpc<AdminListLegalVersionsOutput>('admin_list_legal_versions', { ...input });
}

export function adminPublishLegalDocument(
  input: AdminPublishLegalDocumentInput
): Promise<AdminPublishLegalDocumentOutput> {
  return callRpc<AdminPublishLegalDocumentOutput>('admin_publish_legal_document', { ...input });
}

export function acceptLegalDocuments(input: AcceptLegalDocumentsInput): Promise<AcceptLegalDocumentsOutput> {
  return callRpc<AcceptLegalDocumentsOutput>('accept_legal_documents', {
    p_items: input.p_items,
    p_source: input.p_source ?? 'reaccept',
  });
}

export function getMyConsents(): Promise<MyConsents> {
  return callRpc<MyConsents>('get_my_consents', {});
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
    p_status: input.p_status ?? 'pending',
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

/** Edge `admin-account-cleanup`: removes storage files and the auth user after an approved deletion. */
export function adminAccountCleanup(requestId: string): Promise<AdminAccountCleanupOutput> {
  const input: AdminAccountCleanupInput = { request_id: requestId };
  return callEdge<AdminAccountCleanupOutput>('admin-account-cleanup', { ...input });
}

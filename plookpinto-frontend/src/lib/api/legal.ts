/**
 * Typed wrappers for legal documents and consent (BE-8 `20261018000400_legal_consent.sql`).
 * Input keys are the SQL parameter names (`p_*`); output types mirror the JSON keys (snake_case).
 * Account deletion (FE-5) is intentionally not here.
 */
import { callRpc } from './core';
import type { PendingConsent } from '../../types/api';

export type LegalDocType = 'terms' | 'privacy' | 'seller_mou';

/** Thai labels for the three legal document types. */
export const LEGAL_DOC_LABEL: Record<LegalDocType, string> = {
  terms: 'ข้อกำหนดการใช้งาน',
  privacy: 'นโยบายความเป็นส่วนตัว',
  seller_mou: 'บันทึกข้อตกลงผู้ขาย (MOU)',
};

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
  /** 3–200 chars. */
  p_title: string;
  /** Markdown, ≤ 200 KB, ≥ 20 chars. */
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

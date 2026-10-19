/**
 * Typed wrappers for the in-app inbox & announcement RPCs (BE-7 `20261018000600_inbox.sql`).
 * Input keys are the SQL parameter names (`p_*`); output types mirror the JSON keys exactly.
 */
import { callRpc } from './core';

export type InboxSource = 'system' | 'admin';

export interface InboxItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  route: string | null;
  source: InboxSource;
  created_at: string;
  is_read: boolean;
}

export interface ListMyInboxInput {
  /** default 30, server caps at 100. */
  p_limit?: number;
  /** Cursor: `next_before_id` from the previous page. */
  p_before_id?: number | null;
  p_unread_only?: boolean;
}
export interface ListMyInboxOutput {
  items: InboxItem[];
  unread_count: number;
  next_before_id: number | null;
}

export interface GetInboxUnreadCountOutput {
  unread_count: number;
}

export interface MarkInboxReadOutput {
  marked: number;
}

/** Max ids per `mark_inbox_read` call (server limit). */
export const INBOX_MARK_READ_MAX = 200;

export type AnnouncementAudience = 'all' | 'buyers' | 'sellers' | 'staff' | 'admins' | 'users';

export interface AdminSendAnnouncementInput {
  p_audience: AnnouncementAudience;
  /** Required (1–500 ids) when `p_audience` is 'users'; null otherwise. */
  p_user_ids?: number[] | null;
  /** 1–100 chars. */
  p_title: string;
  /** 1–1000 chars. */
  p_body: string;
  /** Whitelisted in-app route (see `lib/routes.ts`) or null. */
  p_route?: string | null;
  p_send_push?: boolean;
  /** ISO timestamp or null (never expires). */
  p_expires_at?: string | null;
}
/** Broadcast → `id`; per-user send → `batch_id` shared by all recipients' rows. */
export interface AdminSendAnnouncementOutput {
  id: number | null;
  batch_id: string;
  recipients_estimate: number;
  push_enqueued: number;
}

export interface AdminAnnouncementItem {
  id: number;
  batch_id: string | null;
  /** 'users' for a per-user send, otherwise the broadcast audience. */
  audience: AnnouncementAudience;
  title: string;
  body: string;
  route: string | null;
  created_at: string;
  created_by_name: string | null;
  expires_at: string | null;
  deleted_at: string | null;
  recipients_estimate: number;
  read_count: number;
}
export interface AdminListAnnouncementsInput {
  p_limit?: number;
  p_offset?: number;
}
export interface AdminListAnnouncementsOutput {
  items: AdminAnnouncementItem[];
}

export interface AdminDeleteAnnouncementOutput {
  deleted: boolean;
  rows: number;
}

export interface AdminUserSearchHit {
  id: number;
  display_name: string | null;
  username: string;
  level: 'user' | 'staff' | 'admin';
}

export function listMyInbox(input: ListMyInboxInput = {}): Promise<ListMyInboxOutput> {
  return callRpc<ListMyInboxOutput>('list_my_inbox', {
    p_limit: input.p_limit ?? 30,
    p_before_id: input.p_before_id ?? null,
    p_unread_only: input.p_unread_only ?? false,
  }).then((raw) => ({
    items: Array.isArray(raw?.items) ? raw.items : [],
    unread_count: Number(raw?.unread_count ?? 0),
    next_before_id: raw?.next_before_id ?? null,
  }));
}

export async function getInboxUnreadCount(): Promise<number> {
  const raw = await callRpc<GetInboxUnreadCountOutput | null>('get_inbox_unread_count');
  return Number(raw?.unread_count ?? 0);
}

/** Marks the given messages read. Ids beyond the server limit are sent in chunks. */
export async function markInboxRead(ids: number[]): Promise<MarkInboxReadOutput> {
  const unique = Array.from(new Set(ids));
  let marked = 0;
  for (let i = 0; i < unique.length; i += INBOX_MARK_READ_MAX) {
    const chunk = unique.slice(i, i + INBOX_MARK_READ_MAX);
    const res = await callRpc<MarkInboxReadOutput>('mark_inbox_read', { p_ids: chunk });
    marked += Number(res?.marked ?? 0);
  }
  return { marked };
}

export function markAllInboxRead(): Promise<MarkInboxReadOutput> {
  return callRpc<MarkInboxReadOutput>('mark_all_inbox_read');
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export function adminSendAnnouncement(input: AdminSendAnnouncementInput): Promise<AdminSendAnnouncementOutput> {
  return callRpc<AdminSendAnnouncementOutput>('admin_send_announcement', {
    p_audience: input.p_audience,
    p_user_ids: input.p_user_ids ?? null,
    p_title: input.p_title,
    p_body: input.p_body,
    p_route: input.p_route ?? null,
    p_send_push: input.p_send_push ?? true,
    p_expires_at: input.p_expires_at ?? null,
  });
}

export async function adminListAnnouncements(input: AdminListAnnouncementsInput = {}): Promise<AdminListAnnouncementsOutput> {
  const raw = await callRpc<AdminListAnnouncementsOutput | null>('admin_list_announcements', {
    p_limit: input.p_limit ?? 50,
    p_offset: input.p_offset ?? 0,
  });
  return { items: Array.isArray(raw?.items) ? raw.items : [] };
}

export function adminDeleteAnnouncement(id: number): Promise<AdminDeleteAnnouncementOutput> {
  return callRpc<AdminDeleteAnnouncementOutput>('admin_delete_announcement', { p_id: id });
}

export async function adminSearchUsersForAnnouncement(query: string, limit = 20): Promise<AdminUserSearchHit[]> {
  const rows = await callRpc<AdminUserSearchHit[] | null>('admin_search_users_for_announcement', {
    p_query: query,
    p_limit: limit,
  });
  return Array.isArray(rows) ? rows : [];
}

/**
 * Typed wrappers for the AI shopping assistant (PORT-V3-PLAN §3.9, §8 ข้อ 8 — OpenRouter).
 *  - Buyer: `ai-chat` Edge Function (Bearer JWT) + session RPCs (`list_my_ai_sessions`,
 *    `get_ai_session_messages`, `delete_my_ai_session`).
 *  - Admin: `get_ai_settings`, `admin_update_ai_settings`, `admin_set_ai_api_key`, `admin_clear_ai_api_key`.
 *    The OpenRouter key is write-only: the client never receives it, only `api_key_hint` (masked).
 * Input keys are the SQL parameter names; output types mirror the JSON keys (snake_case).
 * Source: supabase/migrations/20261018001200_ai_chat.sql, supabase/functions/ai-chat/index.ts.
 */
import { callEdge, callRpc } from './core';

// ---------------------------------------------------------------------------
// Constants (mirror the DB CHECK / RPC validation so a value accepted here is accepted by the server)
// ---------------------------------------------------------------------------

export const AI_MESSAGE_MAX_CHARS = 1000;
export const AI_EXTRA_PROMPT_MAX_CHARS = 2000;
export const AI_KEY_PREFIX = 'sk-or-';
/** Model id shape enforced by `admin_update_ai_settings` (e.g. `anthropic/claude-haiku-5-5`). */
export const AI_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._:-]*$/;

// ---------------------------------------------------------------------------
// Buyer: chat
// ---------------------------------------------------------------------------

/** Product card returned with an assistant reply (`ai-chat` → data.products). */
export interface AiChatProductCard {
  product_id: number;
  name: string;
  price: number;
  sale_price: number | null;
  stock: number;
  image_url: string | null;
  shop_name: string;
}

export interface AiChatUsage {
  messages_today: number;
  daily_limit: number;
}

export interface AiChatInput {
  message: string;
  /** Omit (or null) to start a new session. */
  session_id?: string | null;
}

/** `ai-chat` → `data` (Edge envelope unwrapped by `callEdge`). */
export interface AiChatOutput {
  session_id: string;
  reply: string;
  products: AiChatProductCard[];
  usage: AiChatUsage;
}

/** `list_my_ai_sessions()` item (newest first, max 50). */
export interface AiSession {
  id: string;
  title: string | null;
  created_at: string;
  last_message_at: string | null;
}

export interface AiSessionMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

/** `get_ai_session_messages(p_session_id)` (last 200 messages, oldest first). */
export interface AiSessionDetail {
  session: { id: string; title: string | null; created_at: string };
  messages: AiSessionMessage[];
}

export function sendAiChatMessage(input: AiChatInput): Promise<AiChatOutput> {
  return callEdge<AiChatOutput>('ai-chat', {
    message: input.message,
    ...(input.session_id ? { session_id: input.session_id } : {}),
  });
}

export function listMyAiSessions(): Promise<AiSession[]> {
  return callRpc<AiSession[] | null>('list_my_ai_sessions', {}).then((rows) => rows ?? []);
}

export function getAiSessionMessages(sessionId: string): Promise<AiSessionDetail> {
  return callRpc<AiSessionDetail>('get_ai_session_messages', { p_session_id: sessionId });
}

export function deleteMyAiSession(sessionId: string): Promise<{ deleted: boolean; id: string }> {
  return callRpc<{ deleted: boolean; id: string }>('delete_my_ai_session', { p_session_id: sessionId });
}

// ---------------------------------------------------------------------------
// Admin: settings
// ---------------------------------------------------------------------------

/** `get_ai_settings()` (admin). Never contains the key itself. */
export interface AiSettings {
  enabled: boolean;
  model_id: string;
  max_tokens: number;
  temperature: number;
  daily_message_limit: number;
  per_minute_limit: number;
  history_messages: number;
  extra_system_prompt: string | null;
  api_key_set: boolean;
  api_key_hint: string | null;
  /** True when a key is stored and a model id is set. */
  ready: boolean;
  suggested_models: string[];
  updated_at: string | null;
}

/** Partial update for `admin_update_ai_settings`; `undefined`/`null` = leave unchanged. `model_id: ''` clears the model. */
export interface AdminAiSettingsPatch {
  enabled?: boolean | null;
  model_id?: string | null;
  max_tokens?: number | null;
  temperature?: number | null;
  daily_message_limit?: number | null;
  per_minute_limit?: number | null;
  history_messages?: number | null;
  extra_system_prompt?: string | null;
}

export function getAiSettings(): Promise<AiSettings> {
  return callRpc<AiSettings>('get_ai_settings', {});
}

/** Sends every parameter explicitly (null = unchanged) so PostgREST resolves the 8-argument overload. */
export function adminUpdateAiSettings(patch: AdminAiSettingsPatch): Promise<AiSettings> {
  return callRpc<AiSettings>('admin_update_ai_settings', {
    p_enabled: patch.enabled ?? null,
    p_model_id: patch.model_id ?? null,
    p_max_tokens: patch.max_tokens ?? null,
    p_temperature: patch.temperature ?? null,
    p_daily_message_limit: patch.daily_message_limit ?? null,
    p_extra_system_prompt: patch.extra_system_prompt ?? null,
    p_per_minute_limit: patch.per_minute_limit ?? null,
    p_history_messages: patch.history_messages ?? null,
  });
}

export interface AiApiKeyResult {
  api_key_set: boolean;
  api_key_hint: string | null;
}

/** Stores the OpenRouter key in Vault (write-only). Returns only the masked hint. */
export function adminSetAiApiKey(apiKey: string): Promise<AiApiKeyResult> {
  return callRpc<AiApiKeyResult>('admin_set_ai_api_key', { p_api_key: apiKey });
}

export function adminClearAiApiKey(): Promise<AiApiKeyResult> {
  return callRpc<AiApiKeyResult>('admin_clear_ai_api_key', {});
}

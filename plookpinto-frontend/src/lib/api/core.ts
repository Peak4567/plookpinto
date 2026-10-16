/**
 * Thin, typed wrappers around the two transports the app uses (V2 `src/lib/api/core.ts` adapted):
 *  - `callRpc`: `supabase.rpc(fn, args)` (Postgres functions).
 *  - `callEdge`: `supabase.functions.invoke(name, {body})` with the `{ok,data}|{ok:false,error}`
 *    envelope (`supabase/functions/_shared/http.ts`).
 *
 * Both throw the same `ApiError` (`code`, `message`, `details`, `extra`) so callers have one path.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { ERROR_MESSAGES_TH } from '../errors';
import type { EdgeEnvelope } from '../../types/api';

/**
 * `code`: machine code (e.g. `NOT_AUTHENTICATED`, `STEP_UP_REQUIRED`) for branching.
 * `message`: user-facing Thai text (already resolved from `ERROR_MESSAGES_TH` when possible).
 * `details`: the raw server text (Thai `DETAIL`/`message`) or null.
 * `extra`: structured payload attached by Edge Functions (e.g. `{masked_email}`), never by RPCs.
 */
export class ApiError extends Error {
  code: string;
  details: string | null;
  extra: Record<string, unknown> | null;

  constructor(
    code: string,
    message: string,
    details: string | null = null,
    extra: Record<string, unknown> | null = null
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
    this.extra = extra;
  }
}

/** Minimal PostgREST error shape (`@supabase/supabase-js` PostgrestError). */
interface PostgrestLikeError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/** SQLSTATE / PostgREST code -> machine code, used when DETAIL/message carry no machine code. */
const FALLBACK_CODE_BY_SQLSTATE: Record<string, string> = {
  '28000': 'NOT_AUTHENTICATED',
  '42501': 'FORBIDDEN',
  PGRST301: 'NOT_AUTHENTICATED', // JWT expired / invalid
  PGRST302: 'NOT_AUTHENTICATED', // anonymous role not allowed
};

const MACHINE_CODE = /^[A-Z][A-Z0-9_]+$/;
const THAI_CHARS = /[฀-๿]/;

/**
 * Maps a PostgREST error to `ApiError`. Accepts both conventions:
 *  - design D5: `RAISE ... USING ERRCODE='28000', MESSAGE='<Thai>', DETAIL='<CODE>'`
 *  - V2 legacy: `message = CODE`, `details = <Thai>`
 */
function mapRpcError(error: PostgrestLikeError): ApiError {
  const sqlstate = error.code ?? '';
  const msg = (error.message ?? '').trim();
  const detail = (error.details ?? '').trim();

  let code: string | null = null;
  let text: string | null = null;
  if (MACHINE_CODE.test(detail)) {
    code = detail;
    text = msg || null;
  } else if (MACHINE_CODE.test(msg)) {
    code = msg;
    text = detail || null;
  } else {
    text = msg || detail || null;
  }

  const resolvedCode = code ?? FALLBACK_CODE_BY_SQLSTATE[sqlstate] ?? (sqlstate ? 'INTERNAL' : 'UPSTREAM_ERROR');
  const serverText = text && THAI_CHARS.test(text) ? text : null;
  const message = serverText ?? ERROR_MESSAGES_TH[resolvedCode] ?? text ?? ERROR_MESSAGES_TH.INTERNAL;
  return new ApiError(resolvedCode, message, text);
}

/** Calls a Postgres RPC (`supabase.rpc`). Service-only functions are not callable by clients. */
export async function callRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw mapRpcError(error);
  return data as T;
}

/** Failure envelope's `error` object. */
interface EdgeFailError {
  code: string;
  message: string;
  extra?: Record<string, unknown>;
}

/**
 * Calls an Edge Function (`supabase.functions.invoke`) and unwraps the `{ok,data|error}` envelope.
 * Transport failures (no envelope) map to `UPSTREAM_ERROR`. The Bearer token is attached by
 * supabase-js automatically.
 */
export async function callEdge<T>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke<EdgeEnvelope<T>>(name, { body });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const status = error.context.status;
      try {
        const parsed = (await error.context.json()) as { error?: EdgeFailError };
        if (!parsed.error) {
          throw new ApiError(httpStatusFallbackCode(status), error.message, null);
        }
        const envelopeError = parsed.error;
        throw new ApiError(
          envelopeError.code,
          ERROR_MESSAGES_TH[envelopeError.code] ?? envelopeError.message,
          envelopeError.message,
          envelopeError.extra ?? null
        );
      } catch (parseErr) {
        if (parseErr instanceof ApiError) throw parseErr;
        // Body was not JSON (or had no `.error`): fall back to the HTTP status.
        throw new ApiError(httpStatusFallbackCode(status), error.message, null);
      }
    }
    // FunctionsFetchError / FunctionsRelayError: no server envelope, a network/relay problem.
    throw new ApiError('UPSTREAM_ERROR', ERROR_MESSAGES_TH.UPSTREAM_ERROR, error.message, null);
  }

  if (!data) throw new ApiError('INTERNAL', ERROR_MESSAGES_TH.INTERNAL, null);
  if (data.ok === false) {
    const envelopeError = data.error as EdgeFailError;
    throw new ApiError(
      envelopeError.code,
      ERROR_MESSAGES_TH[envelopeError.code] ?? envelopeError.message,
      envelopeError.message,
      envelopeError.extra ?? null
    );
  }
  return data.data;
}

/** Best-effort code when an Edge error body is not a readable envelope (proxy/infra errors). */
function httpStatusFallbackCode(status: number): string {
  if (status === 401) return 'NOT_AUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 429) return 'RATE_LIMITED';
  return 'INTERNAL';
}

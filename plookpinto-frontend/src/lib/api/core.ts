/**
 * Thin, typed wrappers around the two ways the client talks to the backend (E.0):
 *  - `callRpc` for `supabase.rpc(fn, args)` (Postgres `SECURITY DEFINER` functions), whose
 *    errors arrive as `error.message = CODE`, `error.details = Thai message`.
 *  - `callEdge` for `supabase.functions.invoke(name, {body})`, whose success/failure envelope is
 *    `{ok:true,data} | {ok:false,error:{code,message}}` and whose failure body must be read from
 *    `FunctionsHttpError.context` (a Response).
 *
 * Both throw the same `ApiError` shape so callers can write one error-handling path regardless
 * of transport — see `src/lib/errors.ts` `toThaiMessage(err)`.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import type { EdgeEnvelope } from '../../types/api';

/** Uniform error shape thrown by both `callRpc` and `callEdge`. `code` is the stable machine
 * code from Section E (e.g. `NOT_AUTHENTICATED`); `message` is a human (Thai) message already
 * resolved via `toThaiMessage` where possible, falling back to whatever the server/network gave
 * us. Callers that want the raw server Thai text regardless of `code` can read `.details`.
 *
 * `extra` carries the structured payload some Edge Function errors attach alongside
 * `{code,message}` (`supabase/functions/_shared/http.ts` `fail(code,message,status,extra)`), e.g.
 * `EMAIL_NOT_CONFIRMED` → `{email, masked_email}` (auth-flow) or `RATE_LIMITED` → `{reset_at}`
 * (ai-chat). RPC errors never carry `extra` (Postgres `raise exception` only has code/detail). */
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

/** Calls a Postgres RPC (`supabase.rpc`). `fn` must be a function name granted to
 * `authenticated`/`anon` per the RLS matrix (section D) — service-only `svc_*` functions are
 * never callable from the client and will fail with a permission error if attempted. */
export async function callRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    // RPC errors raised via `raise exception using errcode='P0001', message=CODE, detail=Thai`
    // surface here as error.message = CODE, error.details = Thai text (per E.0).
    const code = error.message || 'INTERNAL';
    const details = (error as { details?: string | null }).details ?? null;
    throw new ApiError(code, details ?? code, details);
  }
  return data as T;
}

/** Minimal shape of the failure envelope's `error` object (E.0 + `_shared/http.ts` `fail()`'s
 * optional `extra`). Kept local to this module rather than widening the exported `EdgeFail` type
 * in `src/types/api.ts` (owned by FE-1). */
interface EdgeFailError {
  code: string;
  message: string;
  extra?: Record<string, unknown>;
}

/**
 * Calls an Edge Function (`supabase.functions.invoke`) and unwraps the `{ok,data|error}`
 * envelope (E.0). Network/relay failures (no envelope available) are mapped to
 * `UPSTREAM_ERROR`/`INTERNAL` so callers never have to special-case transport errors.
 */
export async function callEdge<T>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke<EdgeEnvelope<T>>(name, { body });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const parsed = (await error.context.json()) as { error?: EdgeFailError };
        if (!parsed.error) {
          throw new ApiError(httpStatusFallbackCode(error.context.status), error.message, null);
        }
        const envelopeError = parsed.error;
        throw new ApiError(
          envelopeError.code,
          envelopeError.message,
          envelopeError.message,
          envelopeError.extra ?? null
        );
      } catch (parseErr) {
        if (parseErr instanceof ApiError) throw parseErr;
        // Body wasn't valid JSON (or had no `.error`) — fall back to the HTTP status code so a
        // plain 401/429 from an upstream proxy still maps to something actionable in the UI.
        throw new ApiError(httpStatusFallbackCode(error.context.status), error.message, null);
      }
    }
    // FunctionsFetchError / FunctionsRelayError: no server envelope, genuinely a network/relay issue.
    throw new ApiError('UPSTREAM_ERROR', error.message, null);
  }

  if (!data) throw new ApiError('INTERNAL', 'ไม่ได้รับข้อมูลจากเซิร์ฟเวอร์', null);
  if (data.ok === false) {
    const envelopeError = data.error as EdgeFailError;
    throw new ApiError(envelopeError.code, envelopeError.message, envelopeError.message, envelopeError.extra ?? null);
  }
  return data.data;
}

/** Best-effort CODE for a failure whose JSON body couldn't be parsed/read — covers proxies or
 * infra in front of the Edge Function returning a bare HTTP error with no `{ok:false,error}`
 * envelope. Falls back to `INTERNAL` for anything else. */
function httpStatusFallbackCode(status: number): string {
  if (status === 401) return 'NOT_AUTHENTICATED';
  if (status === 429) return 'RATE_LIMITED';
  return 'INTERNAL';
}

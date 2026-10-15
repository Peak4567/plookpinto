import fs from 'node:fs';
import https from 'node:https';

export class ProviderNotConfiguredError extends Error {
  constructor(provider: string, missing: string[]) {
    super(`provider not configured: ${provider} (missing env: ${missing.join(', ')})`);
    this.name = 'ProviderNotConfiguredError';
  }
}

export const env = (name: string, fallback = ''): string => (process.env[name] ?? fallback).trim();

export const requireEnv = (provider: string, names: string[]): Record<string, string> => {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const n of names) {
    const v = env(n);
    if (!v) missing.push(n);
    out[n] = v;
  }
  if (missing.length) throw new ProviderNotConfiguredError(provider, missing);
  return out;
};

export const maskAccount = (accountNo: string): string =>
  accountNo.length <= 4 ? '****' : `${'*'.repeat(accountNo.length - 4)}${accountNo.slice(-4)}`;

export const asRecord = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** Reads a dotted path ("data.status.code") from an unknown JSON value. */
export const getPath = (obj: unknown, path: string): unknown => {
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
};

export const money2 = (n: number): string => n.toFixed(2);

export interface HttpOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  agent?: https.Agent;
  timeoutMs?: number;
}

export interface HttpResult {
  status: number;
  text: string;
  json: unknown;
}

/** Minimal HTTPS client (global fetch cannot take an https.Agent for mTLS without undici). */
export const httpRequest = (url: string, opts: HttpOptions = {}): Promise<HttpResult> =>
  new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:') {
      reject(new Error('only https URLs are supported'));
      return;
    }
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers['content-length'] = String(Buffer.byteLength(opts.body));
    const reqOpts: https.RequestOptions = {
      method: opts.method ?? 'GET',
      headers,
      timeout: opts.timeoutMs ?? 20000,
    };
    if (opts.agent) reqOpts.agent = opts.agent;
    const req = https.request(u, reqOpts, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json: unknown = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode ?? 0, text, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });

let mtlsAgent: https.Agent | null = null;

/** mTLS agent from KBANK_CERT_PATH / KBANK_KEY_PATH / KBANK_CA_PATH (CA optional). Shared by KBank Open API + Fund Transfer. */
export const getKbankAgent = (provider: string): https.Agent => {
  if (mtlsAgent) return mtlsAgent;
  const e = requireEnv(provider, ['KBANK_CERT_PATH', 'KBANK_KEY_PATH']);
  const opts: https.AgentOptions = {
    cert: fs.readFileSync(e['KBANK_CERT_PATH'] as string),
    key: fs.readFileSync(e['KBANK_KEY_PATH'] as string),
    keepAlive: true,
  };
  const ca = env('KBANK_CA_PATH');
  if (ca) opts.ca = fs.readFileSync(ca);
  mtlsAgent = new https.Agent(opts);
  return mtlsAgent;
};

/** Bangkok-time ISO string like 2018-04-05T12:30:00+07:00 */
export const isoBangkok = (d: Date): string => {
  const t = new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19);
  return `${t}+07:00`;
};

export const safeError = (e: unknown): string => (e instanceof Error ? e.message : String(e));

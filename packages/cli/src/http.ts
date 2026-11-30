/**
 * HTTP for the CLI: JSON over fetch, retrying network errors and 429/502/503/504 with
 * backoff, and honouring `Retry-After` (Requirement 17.3).
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface HttpOptions {
  attempts?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  fetch?: typeof fetch;
  /** Longest wait between attempts, whatever the server asks for. */
  maxWaitMs?: number;
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);

/** Seconds or an HTTP date, in milliseconds from `now`; null if absent or unreadable. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const s = header.trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

export async function request<T>(method: "GET" | "POST" | "DELETE", url: string, body: unknown, token: string | null, opts: HttpOptions = {}): Promise<T> {
  const attempts = opts.attempts ?? 4;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const doFetch = opts.fetch ?? fetch;
  const maxWait = opts.maxWaitMs ?? 30_000;
  let lastError: unknown = null;
  for (let k = 0; k < attempts; k++) {
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        headers: { "content-type": "application/json", accept: "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      lastError = err;
      if (k + 1 < attempts) await sleep(Math.min(maxWait, 500 * 2 ** k));
      continue;
    }
    if (RETRY_STATUS.has(res.status) && k + 1 < attempts) {
      await sleep(Math.min(maxWait, retryAfterMs(res.headers.get("retry-after")) ?? 500 * 2 ** k));
      lastError = new HttpError(res.status, "retry", `HTTP ${res.status}`);
      continue;
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const e = (json as { error?: { code?: string; message?: string } } | null)?.error;
      throw new HttpError(res.status, e?.code ?? "http_error", e?.message ?? `HTTP ${res.status}`);
    }
    return json as T;
  }
  if (lastError instanceof HttpError) throw lastError;
  throw new HttpError(0, "network", `Can't reach ${new URL(url).origin}: ${(lastError as Error)?.message ?? "network error"}`);
}

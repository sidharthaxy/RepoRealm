/**
 * Google Identity Services, token model (Requirement 36.7–36.8). The script loads only when a
 * signed-in Player clicks Connect. The access token lives in this module's memory: never in
 * storage, never sent to the RepoRealm Server. Disconnecting revokes it.
 *
 * Connecting asks for `calendar.events.readonly`. Turning on sync asks, in its own click, for
 * `calendar.app.created` as well (incremental authorization: `include_granted_scopes`), which
 * lets RepoRealm make one calendar of its own and manage only the events in it.
 * https://developers.google.com/identity/oauth2/web/guides/use-token-model
 */

/** Read events, and nothing else. */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
/** Make secondary calendars and manage the events on them, and nothing else. */
export const SYNC_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const GIS_SRC = "https://accounts.google.com/gsi/client";
/** Treat the token as expired a minute early, so no request goes out with a dying one. */
const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_MS = 3600_000;

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(override?: { prompt?: string; scope?: string; include_granted_scopes?: boolean }): void;
}

interface Oauth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes?: boolean;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type?: string } | undefined) => void;
  }): TokenClient;
  hasGrantedAllScopes(r: TokenResponse, first: string, ...rest: string[]): boolean;
  revoke(accessToken: string, done?: (r: { successful?: boolean; error?: string } | undefined) => void): void;
}

export type TokenResult =
  | { ok: true; expiresAt: number; /** The token can also manage the RepoRealm calendar. */ sync: boolean }
  | { ok: false; reason: "closed" | "blocked" | "denied" | "unavailable" | "error" | "superseded"; message: string };

export interface TokenRequest {
  /** Renewing an expired token: Google asks again only if it has to. */
  renew?: boolean;
  /** Also ask for `calendar.app.created` (the sync switch). */
  sync?: boolean;
}

/** The public OAuth client ID (Web) of this deployment, or null when calendar connection is off. */
export function googleClientId(): string | null {
  const id = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "").trim();
  return id || null;
}

const gis = (): Oauth2 | undefined => (globalThis as { google?: { accounts?: { oauth2?: Oauth2 } } }).google?.accounts?.oauth2;

let loading: Promise<Oauth2> | null = null;
let client: TokenClient | null = null;
let token: { value: string; expiresAt: number; sync: boolean } | null = null;
/** The Connect waiting for Google's answer. */
let pending: ((r: TokenResult) => void) | null = null;

/** Add Google's script tag once; a failed load can be retried. */
function loadGis(): Promise<Oauth2> {
  const ready = gis();
  if (ready) return Promise.resolve(ready);
  if (!loading) {
    loading = new Promise<Oauth2>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SRC;
      script.async = true;
      script.onload = () => {
        const api = gis();
        if (api) resolve(api);
        else reject(new Error("Google sign-in didn't load."));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Couldn't reach Google sign-in."));
      };
      document.head.appendChild(script);
    });
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

function settle(r: TokenResult): void {
  const done = pending;
  pending = null;
  done?.(r);
}

function onResponse(api: Oauth2, r: TokenResponse): void {
  if (!pending) {
    // Nobody is waiting any more (the Player disconnected meanwhile): don't keep a stray grant.
    if (r.access_token) api.revoke(r.access_token);
    return;
  }
  if (r.error || !r.access_token) {
    settle({ ok: false, reason: r.error === "access_denied" ? "denied" : "error", message: r.error === "access_denied" ? "Google calendar access wasn't allowed." : "Google didn't connect the calendar." });
    return;
  }
  if (!api.hasGrantedAllScopes(r, CALENDAR_SCOPE)) {
    api.revoke(r.access_token);
    settle({ ok: false, reason: "denied", message: "Google didn't share the calendar. Tick the calendar box on Google's screen to connect." });
    return;
  }
  const seconds = Number(r.expires_in);
  const life = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_LIFETIME_MS;
  // With granular consent the Player may allow reading but not the RepoRealm calendar.
  const sync = api.hasGrantedAllScopes(r, SYNC_SCOPE);
  token = { value: r.access_token, expiresAt: Date.now() + Math.max(0, life - EXPIRY_MARGIN_MS), sync };
  settle({ ok: true, expiresAt: token.expiresAt, sync });
}

function onPopupError(e: { type?: string } | undefined): void {
  if (e?.type === "popup_failed_to_open") settle({ ok: false, reason: "blocked", message: "The browser blocked Google's window. Click Connect again." });
  else if (e?.type === "popup_closed") settle({ ok: false, reason: "closed", message: "Google's window closed before the calendar connected." });
  else settle({ ok: false, reason: "error", message: "Google sign-in didn't finish." });
}

function ask(api: Oauth2, clientId: string, req: TokenRequest): Promise<TokenResult> {
  settle({ ok: false, reason: "superseded", message: "" });
  return new Promise<TokenResult>((resolve) => {
    pending = resolve;
    try {
      const c = (client ??= api.initTokenClient({
        client_id: clientId,
        scope: CALENDAR_SCOPE,
        // Incremental authorization: a new token keeps what the Player already allowed.
        include_granted_scopes: true,
        callback: (r) => onResponse(api, r),
        error_callback: onPopupError,
      }));
      c.requestAccessToken({
        scope: req.sync ? `${CALENDAR_SCOPE} ${SYNC_SCOPE}` : CALENDAR_SCOPE,
        include_granted_scopes: true,
        // Renewing an expired token: Google asks again only if it has to.
        ...(req.renew ? { prompt: "" } : {}),
      });
    } catch {
      settle({ ok: false, reason: "error", message: "Google sign-in didn't start." });
    }
  });
}

/**
 * Ask Google for an access token. Call it straight from a click or key press: Google opens a
 * window, which browsers allow only during a user gesture. The first call loads the script
 * first; if the browser then blocks the window, the next click asks right away.
 */
export function requestToken(request: TokenRequest | boolean = false): Promise<TokenResult> {
  const req: TokenRequest = typeof request === "boolean" ? { renew: request } : request;
  const clientId = googleClientId();
  if (!clientId) return Promise.resolve({ ok: false, reason: "unavailable", message: "Google sync isn't set up on this server." });
  const api = gis();
  if (api) return ask(api, clientId, req);
  return loadGis().then(
    (a) => ask(a, clientId, req),
    (): TokenResult => ({ ok: false, reason: "unavailable", message: "Couldn't reach Google sign-in. Check the connection and try again." }),
  );
}

/** The access token while it's fresh; null before connecting and once it has (nearly) expired. */
export function getToken(now = Date.now()): string | null {
  return token && now < token.expiresAt ? token.value : null;
}

/** Whether a token is held at all, fresh or expired. */
export const hasToken = () => token !== null;

/** The token held (fresh or not) may manage the RepoRealm calendar. */
export const canSync = () => token?.sync === true;

/** Forget the token now and revoke the grant with Google. Resolves whether Google confirmed it. */
export function revokeToken(): Promise<boolean> {
  const value = token?.value;
  token = null;
  // A Connect still waiting on Google's window is abandoned too.
  settle({ ok: false, reason: "superseded", message: "" });
  const api = gis();
  if (!value || !api) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const giveUp = setTimeout(() => resolve(false), 8000);
    try {
      api.revoke(value, (r) => {
        clearTimeout(giveUp);
        resolve(!!r?.successful);
      });
    } catch {
      clearTimeout(giveUp);
      resolve(false);
    }
  });
}

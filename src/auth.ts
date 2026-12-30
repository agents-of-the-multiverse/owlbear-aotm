/**
 * Signing in with an AOTM account (Zitadel, the identity provider AOTM, Lilienstern and
 * gm-central share), without iframes: Zitadel's pages refuse to be framed, and Owlbear runs
 * every extension page in an iframe.
 *
 * 1. Device sign-in (OAuth 2.0 device authorization grant, RFC 8628), the main way: the
 *    extension shows a short code and a link; the user opens the link in any tab or on a phone,
 *    signs in there and types the code; the extension polls the token endpoint. No redirect comes
 *    back into Owlbear, so nothing has to be registered for the extension's address.
 * 2. A sign-in window (authorization code with PKCE), a fallback: a top-level popup that comes
 *    back to this site's oidc-callback.html, which hands the code to its opener with postMessage.
 *    It works only where the application lists that page among its redirect URIs, and where
 *    Owlbear's iframe may open popups.
 *
 * The ID token is what AOTM's API and Lilienstern verify (its audience is the application's
 * client id). It is kept in this origin's storage (storage.ts) with the refresh token, and
 * refreshed shortly before it ends; the extension's pages share one sign-in and take turns to
 * refresh it (Web Locks), since Zitadel rotates refresh tokens. Never in Owlbear's metadata or
 * broadcasts.
 *
 * On test stacks (config `auth.disabled`, AOTM_AUTH_DISABLED=1) there is no sign-in: the user
 * types a name, AOTM gets it as X-Dev-User and Lilienstern as an unsigned token that only a
 * server started with LIL_TABULA_DEV_UNSIGNED=1 takes.
 */
import type { Config } from './config';
import { getJson, setJson } from './storage';

export const AUTH_KEY = 'aotm:auth';
export const SCOPE = 'openid profile email offline_access';
export const CALLBACK_MESSAGE = 'aotm-owlbear:oidc';
/** Refresh this long before the token ends. */
export const EARLY_MS = 120_000;

export interface Session {
  /** The ID token (a JWT), when signed in for real. */
  token?: string;
  refresh?: string;
  /** Test stacks: the user's name. */
  dev?: string;
}

export interface Who {
  user: string;
  name: string;
  exp: number | null;
  dev: boolean;
}

export class AuthError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const fail = (code: string, message: string) => new AuthError(code, message);

function b64urlDecode(p: string): string {
  const s = p.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The claims of a JWT, unverified: who is signed in, and until when (the servers verify it). */
export function claimsOf(token: string | null | undefined): Record<string, any> | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    const c = JSON.parse(b64urlDecode(parts[1]));
    return c && typeof c === 'object' ? c : null;
  } catch {
    return null;
  }
}

/** The user AOTM knows: preferred_username, else email, else sub (AOTM's current_username). */
export const userOf = (c: Record<string, any> | null): string =>
  String(c?.preferred_username || c?.email || c?.sub || '');

/** Whether a token is still good `marginMs` from now. */
export function fresh(token: string | undefined, now: number, marginMs = EARLY_MS): boolean {
  const c = claimsOf(token);
  if (!c) return false;
  return typeof c.exp !== 'number' || c.exp * 1000 > now + marginMs;
}

/** An unsigned token naming a test user, for a Lilienstern started with LIL_TABULA_DEV_UNSIGNED=1. */
export function devToken(user: string, now = Date.now()): string {
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const iat = Math.floor(now / 1000);
  return `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ sub: `dev:${user}`, preferred_username: user, iat, exp: iat + 3600 })}.`;
}

export const DEV_USER_RE = /^[A-Za-z0-9_.@-]{1,64}$/;

type Fetch = typeof fetch;

export interface AuthDeps {
  fetch?: Fetch;
  now?: () => number;
  load?: () => Session | null;
  save?: (s: Session | null) => void;
  sleep?: (ms: number) => Promise<void>;
  /** Runs `fn` alone across this origin's pages (navigator.locks), or just runs it. */
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>;
}

const defaultExclusive = <T,>(fn: () => Promise<T>): Promise<T> => {
  const locks = (globalThis.navigator as any)?.locks;
  return locks?.request ? locks.request('aotm-owlbear-auth', fn) : fn();
};

export class Auth {
  private discovered: Promise<any> | null = null;
  private readonly f: Fetch;
  private readonly now: () => number;
  private readonly load: () => Session | null;
  private readonly save: (s: Session | null) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly exclusive: <T>(fn: () => Promise<T>) => Promise<T>;

  constructor(readonly cfg: Config, deps: AuthDeps = {}) {
    this.f = deps.fetch || ((...a: Parameters<Fetch>) => globalThis.fetch(...a));
    this.now = deps.now || (() => Date.now());
    this.load = deps.load || (() => getJson<Session>(AUTH_KEY));
    this.save = deps.save || ((s) => setJson(AUTH_KEY, s));
    this.sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.exclusive = deps.exclusive || defaultExclusive;
  }

  get dev(): boolean { return this.cfg.auth.disabled; }

  /** Who is signed in (from the stored session; the token may need a refresh first). */
  who(): Who | null {
    const s = this.load();
    if (this.dev) {
      const name = s?.dev || this.cfg.auth.devUser || '';
      return name ? { user: name, name, exp: null, dev: true } : null;
    }
    const c = claimsOf(s?.token);
    if (!c) return null;
    const user = userOf(c);
    return { user, name: String(c.name || c.given_name || user), exp: typeof c.exp === 'number' ? c.exp : null, dev: false };
  }

  signedIn(): boolean {
    const s = this.load();
    if (this.dev) return !!(s?.dev || this.cfg.auth.devUser);
    return !!s?.token && (fresh(s.token, this.now(), 0) || !!s.refresh);
  }

  signOut(): void { this.save(null); }

  devSignIn(name: string): Who {
    const n = String(name || '').trim();
    if (!DEV_USER_RE.test(n)) throw fail('name', 'A test name is letters, digits and . _ @ - (at most 64)');
    this.save({ dev: n });
    return this.who()!;
  }

  private discover(): Promise<any> {
    if (!this.discovered) {
      const p = (async () => {
        const r = await this.f(`${this.cfg.issuer}/.well-known/openid-configuration`);
        if (!r.ok) throw fail('net', `The sign-in service did not answer (${r.status})`);
        return r.json();
      })();
      this.discovered = p;
      p.catch(() => { if (this.discovered === p) this.discovered = null; });
    }
    return this.discovered;
  }

  private async tokenCall(params: Record<string, string>): Promise<{ ok: boolean; status: number; body: any }> {
    const cfg = await this.discover();
    let r: Response;
    try {
      r = await this.f(cfg.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
    } catch (e: any) {
      throw fail('net', `The sign-in service cannot be reached: ${e?.message || e}`);
    }
    let body: any = {};
    try { body = await r.json(); } catch { /* not JSON */ }
    return { ok: r.ok, status: r.status, body };
  }

  /** Keeps a token answer: the ID token (AOTM checks its audience) and the refresh token, if any. */
  private keep(body: any, old?: Session | null): string {
    const token = body?.id_token;
    if (typeof token !== 'string' || !claimsOf(token)) throw fail('token', 'The sign-in service gave no ID token');
    const refresh = typeof body.refresh_token === 'string' ? body.refresh_token : old?.refresh;
    this.save({ token, ...(refresh ? { refresh } : {}) });
    return token;
  }

  /**
   * A bearer token for AOTM and Lilienstern, refreshed first when it is about to end. Null when
   * nobody is signed in or the sign-in has ended (sign in again).
   */
  async token(): Promise<string | null> {
    if (this.dev) {
      const w = this.who();
      return w ? devToken(w.user, this.now()) : null;
    }
    const s = this.load();
    if (s?.token && fresh(s.token, this.now())) return s.token;
    if (!s?.refresh) return s?.token && fresh(s.token, this.now(), 0) ? s.token : null;
    return this.exclusive(async () => {
      // Another page may have refreshed while this one waited.
      const again = this.load();
      if (again?.token && fresh(again.token, this.now())) return again.token;
      if (!again?.refresh) return null;
      let r;
      try {
        r = await this.tokenCall({ grant_type: 'refresh_token', refresh_token: again.refresh, client_id: this.cfg.clientId, scope: SCOPE });
      } catch {
        // Offline: the old token while it lasts.
        return again.token && fresh(again.token, this.now(), 0) ? again.token : null;
      }
      if (r.ok) {
        try { return this.keep(r.body, again); } catch { /* no ID token in the answer: as if refused */ }
      }
      if (r.status === 400 || r.status === 401) {
        // invalid_grant: the refresh token is spent or revoked. Sign in again.
        this.save(again.token && fresh(again.token, this.now(), 0) ? { token: again.token } : null);
      }
      return again.token && fresh(again.token, this.now(), 0) ? again.token : null;
    });
  }

  /** Headers for AOTM's API: the bearer token, or the test user. */
  async aotmHeaders(): Promise<Record<string, string>> {
    if (this.dev) {
      const w = this.who();
      return w ? { 'X-Dev-User': w.user } : {};
    }
    const t = await this.token();
    return t ? { authorization: `Bearer ${t}` } : {};
  }

  /**
   * Device sign-in. `onCode` shows the code and the link; `signal` stops waiting. Resolves to who
   * signed in.
   */
  async deviceSignIn(onCode: (c: { code: string; url: string; urlComplete: string; expires: number }) => void, signal?: AbortSignal): Promise<Who> {
    const cfg = await this.discover();
    if (!cfg.device_authorization_endpoint) throw fail('setup', 'The sign-in service has no device sign-in');
    let r: Response;
    try {
      r = await this.f(cfg.device_authorization_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: this.cfg.clientId, scope: SCOPE }).toString(),
      });
    } catch (e: any) {
      throw fail('net', `The sign-in service cannot be reached: ${e?.message || e}`);
    }
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (d.error === 'unauthorized_client') throw fail('device-off', 'This application may not sign in with a code yet');
      throw fail('device', d.error_description || d.error || `The sign-in service refused (${r.status})`);
    }
    onCode({ code: d.user_code, url: d.verification_uri, urlComplete: d.verification_uri_complete || d.verification_uri, expires: Number(d.expires_in) || 300 });
    let wait = Math.max(5, Number(d.interval) || 5) * 1000;
    const end = this.now() + (Number(d.expires_in) || 300) * 1000;
    while (this.now() < end) {
      await this.sleep(wait);
      if (signal?.aborted) throw fail('cancelled', 'Sign-in cancelled');
      const t = await this.tokenCall({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code, client_id: this.cfg.clientId });
      if (t.ok) { this.keep(t.body); return this.who()!; }
      const e = t.body?.error;
      if (e === 'authorization_pending') continue;
      if (e === 'slow_down') { wait += 5000; continue; }
      if (e === 'access_denied') throw fail('denied', 'The sign-in was refused');
      if (e === 'expired_token') break;
      if (e === 'unauthorized_client') throw fail('device-off', 'This application may not sign in with a code yet');
      throw fail('device', t.body?.error_description || e || `The sign-in service refused (${t.status})`);
    }
    throw fail('expired', 'The code expired before it was confirmed');
  }

  /** The redirect URI of the sign-in window: this site's callback page. */
  callbackUrl(): string { return new URL('oidc-callback.html', document.baseURI).toString(); }

  /** Sign-in window (PKCE). Call it from a click (popups need one). */
  async windowSignIn(): Promise<Who> {
    if (!globalThis.crypto?.subtle) throw fail('insecure', 'This page is not on https: use the code');
    const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
    const verifier = random(48);
    const state = random(16);
    const popup = window.open('about:blank', 'aotm-owlbear-oidc', 'width=480,height=720');
    if (!popup) throw fail('popup', 'The sign-in window was blocked: use the code');
    const cfg = await this.discover();
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirect = this.callbackUrl();
    const u = new URL(cfg.authorization_endpoint);
    u.search = new URLSearchParams({ client_id: this.cfg.clientId, response_type: 'code', redirect_uri: redirect, scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
    popup.location.href = u.toString();
    const code = await new Promise<string>((resolve, reject) => {
      const onMsg = (e: MessageEvent) => {
        const d = e.data;
        if (e.origin !== window.location.origin || !d || d.type !== CALLBACK_MESSAGE || d.state !== state) return;
        window.removeEventListener('message', onMsg);
        clearInterval(watch);
        if (d.code) resolve(d.code); else reject(fail('cancelled', d.error || 'Sign-in cancelled'));
      };
      window.addEventListener('message', onMsg);
      const watch = setInterval(() => {
        if (popup.closed) { clearInterval(watch); window.removeEventListener('message', onMsg); reject(fail('cancelled', 'The sign-in window was closed')); }
      }, 700);
    });
    const r = await this.tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: this.cfg.clientId, code_verifier: verifier });
    if (!r.ok) throw fail('token', r.body?.error_description || `The sign-in service refused (${r.status})`);
    this.keep(r.body);
    return this.who()!;
  }
}

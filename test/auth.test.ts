import { describe, expect, it } from 'vitest';
import { Auth, claimsOf, devToken, fresh, type Session } from '../src/auth';
import { DEFAULTS, parseConfig } from '../src/config';

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: 'RS256', kid: 'k' })}.${b64(claims)}.sig`;
const NOW = 1_800_000_000_000;
const idToken = (expIn: number, user = 'ana@example.org') => jwt({ iss: DEFAULTS.issuer, aud: [DEFAULTS.clientId], sub: '1', preferred_username: user, name: 'Ana', exp: Math.floor(NOW / 1000) + expIn });

const DISCOVERY = { token_endpoint: 'https://idp/token', device_authorization_endpoint: 'https://idp/device', authorization_endpoint: 'https://idp/authorize' };

function rig(answers: Record<string, (body: URLSearchParams) => { status: number; body: any }>, start: Session | null = null) {
  let session = start;
  const calls: { url: string; body: URLSearchParams | null }[] = [];
  const fetch = (async (url: string, init?: any) => {
    const body = init?.body ? new URLSearchParams(init.body) : null;
    calls.push({ url, body });
    if (url.endsWith('/.well-known/openid-configuration')) return new Response(JSON.stringify(DISCOVERY));
    const a = answers[url];
    if (!a) return new Response('{}', { status: 404 });
    const r = a(body!);
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof globalThis.fetch;
  let chain = Promise.resolve() as Promise<unknown>;
  const auth = new Auth(DEFAULTS, {
    fetch, now: () => NOW, load: () => session, save: (s) => { session = s; }, sleep: async () => {},
    // a mutex, as navigator.locks is across pages
    exclusive: (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; },
  });
  return { auth, calls, get session() { return session; } };
}

describe('tokens', () => {
  it('reads claims, knows when a token ends', () => {
    const t = idToken(3600);
    expect(claimsOf(t)?.preferred_username).toBe('ana@example.org');
    expect(claimsOf('nope')).toBeNull();
    expect(fresh(t, NOW)).toBe(true);
    expect(fresh(idToken(60), NOW)).toBe(false); // within the 2 minutes before its end
    expect(fresh(idToken(60), NOW, 0)).toBe(true);
  });

  it('a fresh token is used as it is', async () => {
    const t = idToken(3600);
    const r = rig({}, { token: t, refresh: 'R1' });
    expect(await r.auth.token()).toBe(t);
    expect(await r.auth.aotmHeaders()).toEqual({ authorization: `Bearer ${t}` });
    expect(r.calls).toHaveLength(0);
    expect(r.auth.who()).toMatchObject({ user: 'ana@example.org', name: 'Ana', dev: false });
  });

  it('refreshes once before it ends, keeping the rotated refresh token', async () => {
    const next = idToken(43200);
    const r = rig({ 'https://idp/token': (b) => (b.get('grant_type') === 'refresh_token' && b.get('refresh_token') === 'R1' ? { status: 200, body: { id_token: next, access_token: 'opaque', refresh_token: 'R2' } } : { status: 400, body: { error: 'invalid_grant' } }) }, { token: idToken(30), refresh: 'R1' });
    const [a, b] = await Promise.all([r.auth.token(), r.auth.token()]);
    expect(a).toBe(next);
    expect(b).toBe(next);
    expect(r.calls.filter((c) => c.url === 'https://idp/token')).toHaveLength(1);
    expect(r.session).toEqual({ token: next, refresh: 'R2' });
    const call = r.calls.find((c) => c.url === 'https://idp/token')!;
    expect(call.body!.get('client_id')).toBe(DEFAULTS.clientId);
    expect(call.body!.get('scope')).toContain('offline_access');
  });

  it('a spent refresh token signs out (once the token has ended)', async () => {
    const r = rig({ 'https://idp/token': () => ({ status: 400, body: { error: 'invalid_grant' } }) }, { token: idToken(-10), refresh: 'R1' });
    expect(await r.auth.token()).toBeNull();
    expect(r.session).toBeNull();
    expect(r.auth.signedIn()).toBe(false);
  });

  it('offline: the old token while it lasts', async () => {
    const t = idToken(60);
    const r = rig({}, { token: t, refresh: 'R1' });
    (r.auth as any).f = async () => { throw new TypeError('offline'); };
    expect(await r.auth.token()).toBe(t);
  });

  it('keeps the ID token, never an access token alone', async () => {
    const r = rig({ 'https://idp/token': () => ({ status: 200, body: { access_token: 'opaque' } }) }, { token: idToken(-10), refresh: 'R1' });
    expect(await r.auth.token()).toBeNull();
  });
});

describe('device sign-in', () => {
  it('shows the code, polls past pending and slow_down, keeps the tokens', async () => {
    const t = idToken(43200);
    let polls = 0;
    const r = rig({
      'https://idp/device': (b) => { expect(b.get('client_id')).toBe(DEFAULTS.clientId); return { status: 200, body: { device_code: 'D', user_code: 'ABCD-EFGH', verification_uri: 'https://idp/device', verification_uri_complete: 'https://idp/device?user_code=ABCD-EFGH', expires_in: 300, interval: 5 } }; },
      'https://idp/token': (b) => {
        expect(b.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code');
        polls += 1;
        if (polls === 1) return { status: 400, body: { error: 'authorization_pending' } };
        if (polls === 2) return { status: 400, body: { error: 'slow_down' } };
        return { status: 200, body: { id_token: t, refresh_token: 'R' } };
      },
    });
    let shown: any = null;
    const who = await r.auth.deviceSignIn((c) => { shown = c; });
    expect(shown).toMatchObject({ code: 'ABCD-EFGH', urlComplete: 'https://idp/device?user_code=ABCD-EFGH' });
    expect(who.user).toBe('ana@example.org');
    expect(r.session).toEqual({ token: t, refresh: 'R' });
  });

  it('says so when the application may not use the grant', async () => {
    const r = rig({ 'https://idp/device': () => ({ status: 400, body: { error: 'unauthorized_client' } }) });
    await expect(r.auth.deviceSignIn(() => {})).rejects.toMatchObject({ code: 'device-off' });
  });

  it('refused and cancelled', async () => {
    const dev = () => ({ status: 200, body: { device_code: 'D', user_code: 'X', verification_uri: 'u', expires_in: 300, interval: 5 } });
    const r = rig({ 'https://idp/device': dev, 'https://idp/token': () => ({ status: 400, body: { error: 'access_denied' } }) });
    await expect(r.auth.deviceSignIn(() => {})).rejects.toMatchObject({ code: 'denied' });
    const c = new AbortController();
    c.abort();
    const r2 = rig({ 'https://idp/device': dev });
    await expect(r2.auth.deviceSignIn(() => {}, c.signal)).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('test stacks', () => {
  it('no sign-in: X-Dev-User for AOTM, an unsigned token for Lilienstern', async () => {
    let s: Session | null = null;
    const auth = new Auth(parseConfig({ auth: { disabled: true } }), { load: () => s, save: (x) => { s = x; }, now: () => NOW });
    expect(auth.signedIn()).toBe(false);
    expect(() => auth.devSignIn('bad name')).toThrow();
    auth.devSignIn('ana');
    expect(await auth.aotmHeaders()).toEqual({ 'X-Dev-User': 'ana' });
    const t = (await auth.token())!;
    expect(t.endsWith('.')).toBe(true);
    expect(claimsOf(t)).toMatchObject({ preferred_username: 'ana', sub: 'dev:ana' });
    expect(claimsOf(devToken('x'))!.exp).toBeGreaterThan(0);
  });
  it('config takes only http(s) addresses and known keys', () => {
    const c = parseConfig({ api: 'javascript:alert(1)', issuer: 'https://idp/', clientId: 'x y', extra: 1 });
    expect(c.api).toBe(DEFAULTS.api);
    expect(c.issuer).toBe('https://idp');
    expect(c.clientId).toBe(DEFAULTS.clientId);
    expect(c).not.toHaveProperty('extra');
  });
});

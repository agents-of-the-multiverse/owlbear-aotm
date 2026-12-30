/**
 * Just enough of Tabula (the shared table protocol; its party log lives on a Lilienstern server)
 * to put a roll in a party's log: read the party as the caller sees it (their role and seats),
 * append an entry. The server sequences and checks it (a player commits only their own seat's
 * roll results, the master may speak for any seat) and announces it in the party's live room,
 * where AOTM's sheets and the master's view see it at once.
 *
 * Written from the protocol's text and JSON Schemas (CC-BY-4.0, openfantasymap/table-protocol),
 * not from its GPL reference library, so this extension stays MIT. The bearer token is the
 * user's own AOTM sign-in, the same one AOTM's sheets use, so the extension sits as the same
 * user in the same seat. A Lilienstern with LIL_TABULA_ANY_ORIGIN=on answers pages from any
 * origin on /tabula/.
 */
export const PROTOCOL = 'tabula/0.1';
export const SEAT_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const SLOT_RE = /^[a-z][a-z0-9_-]{0,63}(\.[a-z0-9][a-z0-9_-]{0,63})?$/;
export const DICE_RE = /^[0-9]{1,2}d[0-9]{1,3}([+-][0-9]{1,3})?$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export class TabulaError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

let counter = 0;
/** A new entry id: time, a counter and randomness. */
export function newId(prefix = 'e'): string {
  counter = (counter + 1) % 1296;
  const r = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36).padStart(2, '0')}${Array.from(r, (x) => (x % 36).toString(36)).join('')}`;
}

export interface Actor { role: 'master' | 'player'; user?: string; seat?: string }

export interface Entry {
  v: string;
  id: string;
  party: string;
  type: string;
  mode: 'commit' | 'propose';
  from: Actor;
  to: string[];
  at: { real: string };
  body: any;
  causes?: string[];
}

/** An entry as its sender writes it (the server adds seq, prev, auth and hash). */
export function makeEntry(o: { party: string; type: string; body: any; from: Actor; to?: string[]; causes?: string[]; id?: string; real?: string }): Entry {
  if (!ID_RE.test(o.party)) throw new Error('not a Tabula party id');
  const e: Entry = { v: PROTOCOL, id: o.id || newId(), party: o.party, type: o.type, mode: 'commit', from: o.from, to: o.to || ['table'], at: { real: o.real || new Date().toISOString() }, body: o.body };
  if (o.causes?.length) e.causes = o.causes;
  return e;
}

/** The party as the caller sees it: `you` says their role and seats. */
export interface PartyView {
  id: string;
  name?: string;
  model?: string;
  you?: { user: string; role: 'master' | 'player' | string; seats: string[] };
}

export class Tabula {
  readonly url: string;
  constructor(server: string, private readonly token: () => Promise<string | null>, private readonly f: typeof fetch = (...a) => globalThis.fetch(...a)) {
    if (!/^https?:\/\//.test(server)) throw new Error('not a Tabula server address');
    this.url = server.replace(/\/+$/, '');
  }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    const t = await this.token();
    const headers: Record<string, string> = {};
    if (t) headers.authorization = `Bearer ${t}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let r: Response;
    try {
      r = await this.f(`${this.url}/tabula${path}`, { method, headers, credentials: 'omit', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch (e: any) {
      throw new TabulaError(0, 'net', `The live table cannot be reached (${e?.message || e})`);
    }
    const txt = await r.text();
    let j: any = null;
    try { j = txt ? JSON.parse(txt) : null; } catch { j = null; }
    if (!r.ok) throw new TabulaError(r.status, j?.code || 'http', j?.why || `The live table answered ${r.status}`);
    return j;
  }

  party(pid: string): Promise<PartyView> { return this.call('GET', `/parties/${encodeURIComponent(pid)}`); }

  /** Appends an entry; resolves to it as the log keeps it (with seq and hash). */
  async append(pid: string, entry: Entry): Promise<any> {
    const r = await this.call('POST', `/parties/${encodeURIComponent(pid)}/log`, { entry });
    return r?.entry ?? r;
  }
}

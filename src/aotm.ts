/**
 * AOTM's API, as the signed-in user. Cross-origin calls from this site carry the bearer token
 * only, never cookies: AOTM answers them on /api/me, /api/characters… and /api/parties… when this
 * site's origin is in its AOTM_BEARER_CORS_ORIGINS (core/cors.py).
 */
import type { Auth } from './auth';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** One of the user's characters, as GET /characters lists them (CharacterSmall). */
export interface CharacterRow {
  id: string;
  name: string;
  game: string;
  game_label?: string;
  character_type?: string;
  last_used?: string;
}

export interface PartyRow {
  id: string;
  name: string;
  game: string;
  game_label?: string;
  is_master: boolean;
  role: 'master' | 'player' | 'pending';
  my_characters: string[];
  sheet?: string | null;
}

export interface SeatOut { character: string; name: string; game: string; player_name: string; mine: boolean }

export interface PartyOut {
  id: string;
  name: string;
  game: string;
  is_master: boolean;
  sheet?: string | null;
  seats: SeatOut[];
  my_seats: string[];
}

export interface NpcRow { id: string; name: string; game: string; template?: string; sheet?: string | null }

export interface TableLink {
  transport: 'mqtt' | 'tabula';
  server: string;
  party: string;
  is_master: boolean;
  seats: { character: string; player: string | null; seat: string | null; invite: string | null }[];
}

export class Aotm {
  constructor(readonly base: string, readonly auth: Auth, private readonly f: typeof fetch = (...a) => globalThis.fetch(...a)) {}

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...(await this.auth.aotmHeaders()) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let r: Response;
    try {
      r = await this.f(`${this.base}${path}`, { method, headers, credentials: 'omit', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch (e: any) {
      throw new ApiError(0, `AOTM cannot be reached (${e?.message || e})`);
    }
    if (!r.ok) {
      let why = '';
      try { const j = await r.json(); why = j?.detail || j?.message || ''; } catch { /* none */ }
      throw new ApiError(r.status, why || `AOTM answered ${r.status}`);
    }
    return r.json() as Promise<T>;
  }

  me() { return this.call<{ username: string; name: string }>('GET', '/me'); }
  characters() { return this.call<CharacterRow[]>('GET', '/characters'); }
  character(cid: string) { return this.call<any>('GET', `/characters/${encodeURIComponent(cid)}`); }
  parties() { return this.call<PartyRow[]>('GET', '/parties'); }
  party(pid: string) { return this.call<PartyOut>('GET', `/parties/${encodeURIComponent(pid)}`); }
  npcs(pid: string) { return this.call<NpcRow[]>('GET', `/parties/${encodeURIComponent(pid)}/npcs`); }
  table(pid: string) { return this.call<TableLink>('GET', `/parties/${encodeURIComponent(pid)}/table`); }
}

/**
 * A system's slot table: `slots` from `<templates>/<game>/rules.json` (AOTM's charsheet serves
 * them; summary.ts reads sheets with them). Fetched once per page; a system without one gives a
 * card with the name and the portrait.
 */
import type { Slot } from './summary';

export interface Rules { name: string; slots: Slot[] }
const cache = new Map<string, Promise<Rules | null>>();
const GAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

export function rulesFor(templates: string, game: string, f: typeof fetch = (...a) => globalThis.fetch(...a)): Promise<Rules | null> {
  if (!GAME_RE.test(game || '')) return Promise.resolve(null);
  const key = `${templates}|${game}`;
  if (!cache.has(key)) {
    cache.set(key, f(`${templates}/${encodeURIComponent(game)}/rules.json`, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && typeof j === 'object' ? { name: typeof j.name === 'string' ? j.name.slice(0, 80) : game, slots: Array.isArray(j.slots) ? (j.slots as Slot[]) : [] } : null))
      .catch(() => null));
  }
  return cache.get(key)!;
}

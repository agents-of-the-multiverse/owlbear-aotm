/**
 * A roll from the card: its `roll.result` for the party's live table (Tabula), and the notice
 * the room sees in Owlbear (a broadcast that every client's background page shows as a
 * notification).
 *
 * The notice carries only what the table would say aloud: the character's name, what was rolled,
 * the dice and the result. Never a token, an AOTM id, a party or a seat.
 */
import type { TableLink } from './aotm';
import type { Rolled } from './dice';
import { rollText } from './dice';
import { DICE_RE, SEAT_RE, SLOT_RE, type Actor, type PartyView } from './tabula';

export const NOTICE_V = 1;
export const MAX_NOTICE_BYTES = 1024;

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** The body of a `roll.result` (table-protocol schemas/bodies/roll.result.schema.json). */
export function rollResultBody(o: { seat: string; character: string; slot: string; label: string; rolled: Rolled; text?: string }): any {
  if (!SEAT_RE.test(o.seat)) throw new Error('not a Tabula seat');
  const r = o.rolled;
  if (!DICE_RE.test(r.dice)) throw new Error(`dice "${r.dice}" are not Tabula's`);
  const slot = SLOT_RE.test(o.slot) ? o.slot : 'roll.check';
  return {
    seat: o.seat,
    character: o.character,
    check: { slot, ...(o.label ? { label: clip(o.label, 200) } : {}) },
    roll: {
      mode: 'declared', dice: r.dice, results: r.results.map((x) => Math.max(0, Math.trunc(x))).slice(0, 99), value: Math.trunc(r.value), read: r.read,
      ...(r.target !== undefined ? { target: Math.trunc(r.target) } : {}),
      ...(r.critical !== undefined ? { critical: r.critical } : {}),
    },
    total: Math.trunc(r.total),
    ...(r.outcome ? { outcome: clip(r.outcome, 80) } : {}),
    ...(o.text ? { text: clip(o.text, 2000) } : {}),
  };
}

/** The seat a character sits in at a party's live table, as AOTM keeps it (null: not seated there). */
export function seatOf(table: TableLink | null | undefined, cid: string): string | null {
  if (!table || table.transport !== 'tabula' || !table.server || !table.party) return null;
  const s = table.seats?.find((x) => x.character === cid)?.seat;
  return s && SEAT_RE.test(s) ? s : null;
}

/**
 * Who sends the roll, or why it can't go to the table: a player for their own seat (Lilienstern
 * must already count the seat as theirs: they took it from AOTM's sheet), the master for any seat.
 */
export function senderFor(view: PartyView, seat: string): { from: Actor } | { why: string } {
  const you = view?.you;
  if (!you?.user) return { why: 'The live table does not know you' };
  if (you.role === 'master') return { from: { role: 'master', user: you.user } };
  if (you.role === 'player' && Array.isArray(you.seats) && you.seats.includes(seat)) return { from: { role: 'player', user: you.user, seat } };
  return { why: 'Your seat at the live table is not taken yet: open your sheet on AOTM once to take it' };
}

export interface Notice { v: number; name: string; label: string; total: number; text: string }

/** The broadcast for the room: words only. */
export function noticeOf(o: { name: string; label: string; rolled: Rolled }): Notice {
  const n: Notice = { v: NOTICE_V, name: clip(o.name, 80) || 'Someone', label: clip(o.label, 80), total: Math.trunc(o.rolled.total), text: clip(rollText(o.rolled), 300) };
  if (new TextEncoder().encode(JSON.stringify(n)).length > MAX_NOTICE_BYTES) throw new Error('notice too big');
  return n;
}

/** A received broadcast, checked (another client sent it: never trusted beyond plain words). */
export function parseNotice(d: unknown): Notice | null {
  const x = d as any;
  if (!x || typeof x !== 'object' || x.v !== NOTICE_V) return null;
  if (typeof x.name !== 'string' || typeof x.label !== 'string' || typeof x.text !== 'string' || typeof x.total !== 'number') return null;
  return { v: NOTICE_V, name: clip(x.name, 80), label: clip(x.label, 80), total: Math.trunc(x.total), text: clip(x.text, 300) };
}

/** The notification's line: "Isra — Stealth: 17 (1d20+5: 12)". */
export function noticeText(n: Notice): string {
  return `${n.name}${n.label ? ` — ${n.label}` : ''}: ${n.text}`;
}

/**
 * Taking a roll to the party's live table: which AOTM party, which seat, then `roll.result` in
 * the party's Tabula log, as the signed-in user (rolls.ts, tabula.ts).
 *
 * The party: the one the GM set for this room (room metadata), else the only party where the
 * user plays this character. A roll that can't reach the table still shows in Owlbear.
 */
import { ApiError, type Aotm, type TableLink } from './aotm';
import type { Rolled } from './dice';
import { rollResultBody, seatOf, senderFor } from './rolls';
import { makeEntry, Tabula, TabulaError } from './tabula';

export type TableOutcome =
  | { sent: true; seq?: number; party: string }
  | { sent: false; why: string };

export interface TableDeps {
  aotm: Aotm;
  token: () => Promise<string | null>;
  tabula?: (server: string) => Tabula;
}

/** The AOTM party a roll for this character goes to, or why there is none. */
export async function partyFor(aotm: Aotm, cid: string, roomParty: string | null): Promise<{ pid: string } | { why: string }> {
  if (roomParty) return { pid: roomParty };
  const parties = await aotm.parties();
  const mine = parties.filter((p) => p.role !== 'pending' && (p.my_characters || []).includes(cid));
  if (mine.length === 1) return { pid: mine[0].id };
  if (mine.length > 1) return { why: 'This character plays in several parties: the GM picks this room\'s party in the AOTM panel' };
  return { why: 'This character is not at an AOTM party of yours' };
}

export async function toTable(d: TableDeps, o: { cid: string; slot: string; label: string; rolled: Rolled; roomParty: string | null; npc?: boolean }): Promise<TableOutcome> {
  if (o.npc) return { sent: false, why: 'NPC rolls stay in Owlbear' };
  try {
    const p = await partyFor(d.aotm, o.cid, o.roomParty);
    if ('why' in p) return { sent: false, why: p.why };
    let table: TableLink;
    try {
      table = await d.aotm.table(p.pid);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return { sent: false, why: 'You are not at this party\'s table on AOTM' };
      throw e;
    }
    if (table.transport !== 'tabula' || !table.server || !table.party) return { sent: false, why: 'The party has no live table' };
    const seat = seatOf(table, o.cid);
    if (!seat) return { sent: false, why: 'This character has no seat at the live table yet' };
    const t = d.tabula ? d.tabula(table.server) : new Tabula(table.server, d.token);
    const view = await t.party(table.party);
    const s = senderFor(view, seat);
    if ('why' in s) return { sent: false, why: s.why };
    const entry = makeEntry({ party: table.party, type: 'roll.result', from: s.from, body: rollResultBody({ seat, character: o.cid, slot: o.slot, label: o.label, rolled: o.rolled }) });
    const logged = await t.append(table.party, entry);
    return { sent: true, party: table.party, ...(typeof logged?.seq === 'number' ? { seq: logged.seq } : {}) };
  } catch (e: any) {
    if (e instanceof TabulaError || e instanceof ApiError) return { sent: false, why: e.message };
    return { sent: false, why: String(e?.message || e) };
  }
}

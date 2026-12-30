import { describe, expect, it } from 'vitest';
import { ApiError, type Aotm } from '../src/aotm';
import { roll } from '../src/dice';
import { partyFor, toTable } from '../src/table';
import { Tabula } from '../src/tabula';

const CID = 'c-1';
const rolled = roll('1d20+', 2, () => 10);

function fakeAotm(o: { parties?: any[]; table?: any; tableError?: number } = {}): Aotm {
  return {
    parties: async () => o.parties || [],
    table: async () => { if (o.tableError) throw new ApiError(o.tableError, 'no'); return o.table; },
  } as unknown as Aotm;
}

function fakeLil(you: any) {
  const calls: any[] = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url, method: init?.method, auth: init?.headers?.authorization, body: init?.body ? JSON.parse(init.body) : null });
    if (init?.method === 'GET') return new Response(JSON.stringify({ id: 'tp1', you }), { status: 200 });
    const entry = JSON.parse(init.body).entry;
    return new Response(JSON.stringify({ entry: { ...entry, seq: 4, hash: 'h' } }), { status: 201 });
  }) as unknown as typeof fetch;
  return { calls, tabula: (server: string) => new Tabula(server, async () => 'TOKEN', f) };
}

const table = { transport: 'tabula', server: 'https://lil.example/', party: 'tp1', is_master: false, seats: [{ character: CID, player: null, seat: 's1', invite: null }] };

describe('which party', () => {
  it('the room\'s party wins; else the only party where the character sits', async () => {
    expect(await partyFor(fakeAotm(), CID, 'room-p')).toEqual({ pid: 'room-p' });
    expect(await partyFor(fakeAotm({ parties: [{ id: 'p1', role: 'player', my_characters: [CID] }, { id: 'p2', role: 'pending', my_characters: [CID] }] }), CID, null)).toEqual({ pid: 'p1' });
    expect(await partyFor(fakeAotm({ parties: [{ id: 'p1', role: 'player', my_characters: [CID] }, { id: 'p2', role: 'player', my_characters: [CID] }] }), CID, null)).toHaveProperty('why');
    expect(await partyFor(fakeAotm({ parties: [] }), CID, null)).toHaveProperty('why');
  });
});

describe('a roll to the live table', () => {
  it('a seated player appends roll.result for their seat, with their own token', async () => {
    const lil = fakeLil({ user: 'ana', role: 'player', seats: ['s1'] });
    const out = await toTable({ aotm: fakeAotm({ table }), token: async () => 'TOKEN', tabula: lil.tabula }, { cid: CID, slot: 'roll.str', label: 'Strength', rolled, roomParty: 'p1' });
    expect(out).toEqual({ sent: true, party: 'tp1', seq: 4 });
    expect(lil.calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET https://lil.example/tabula/parties/tp1', 'POST https://lil.example/tabula/parties/tp1/log']);
    expect(lil.calls.every((c) => c.auth === 'Bearer TOKEN')).toBe(true);
    const e = lil.calls[1].body.entry;
    expect(e).toMatchObject({ type: 'roll.result', party: 'tp1', from: { role: 'player', user: 'ana', seat: 's1' }, body: { seat: 's1', character: CID, check: { slot: 'roll.str', label: 'Strength' }, total: 12 } });
  });
  it('not sent, with a reason: NPC, no live table, no seat, seat not taken, not at the table', async () => {
    const lil = fakeLil({ user: 'ana', role: 'player', seats: [] });
    const d = (t: any, err?: number) => ({ aotm: fakeAotm({ table: t, tableError: err }), token: async () => 'T', tabula: lil.tabula });
    const o = { cid: CID, slot: 'roll.str', label: 'Strength', rolled, roomParty: 'p1' };
    expect(await toTable(d(table), { ...o, npc: true })).toMatchObject({ sent: false });
    expect(await toTable(d({ ...table, transport: 'mqtt' }), o)).toMatchObject({ sent: false, why: 'The party has no live table' });
    expect(await toTable(d({ ...table, seats: [] }), o)).toMatchObject({ sent: false });
    expect(await toTable(d(table), o)).toMatchObject({ sent: false, why: expect.stringContaining('seat') });
    expect(await toTable(d(null, 403), o)).toMatchObject({ sent: false });
    expect(lil.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

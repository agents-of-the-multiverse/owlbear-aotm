import { describe, expect, it } from 'vitest';
import { roll } from '../src/dice';
import { MAX_NOTICE_BYTES, noticeOf, noticeText, parseNotice, rollResultBody, seatOf, senderFor } from '../src/rolls';
import { DICE_RE, makeEntry, PROTOCOL } from '../src/tabula';

const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };
const CID = '0f8e2b7a-4c1d-4e5f-9a0b-1c2d3e4f5a6b';

describe('roll.result', () => {
  it('has exactly the fields of Tabula\'s schema', () => {
    const b = rollResultBody({ seat: 's1', character: CID, slot: 'roll.stealth', label: 'Stealth', rolled: roll('1d20+', 5, seq(12)) });
    expect(b).toEqual({
      seat: 's1', character: CID, check: { slot: 'roll.stealth', label: 'Stealth' },
      roll: { mode: 'declared', dice: '1d20+5', results: [12], value: 12, read: 'sum', critical: false },
      total: 17, outcome: 'rolled',
    });
    expect(Object.keys(b).every((k) => ['request', 'seat', 'character', 'check', 'roll', 'total', 'dc', 'outcome', 'text'].includes(k))).toBe(true);
    expect(Object.keys(b.roll).every((k) => ['mode', 'dice', 'results', 'seed', 'read', 'target', 'value', 'critical'].includes(k))).toBe(true);
    expect(b.roll.dice).toMatch(DICE_RE);
  });
  it('roll-under and pools keep their reading', () => {
    expect(rollResultBody({ seat: 's2', character: CID, slot: 'roll.spot-hidden', label: 'Spot Hidden', rolled: roll('1d100<=', 55, seq(20)) }).roll).toMatchObject({ dice: '1d100', target: 55, read: 'sum' });
    expect(rollResultBody({ seat: 's2', character: CID, slot: 'roll.hunt', label: 'Hunt', rolled: roll('pool:d6', 2, seq(6, 6)) }).roll).toMatchObject({ dice: '2d6', read: 'fitd', critical: true });
  });
  it('a slot id Tabula would refuse becomes roll.check; seats are checked', () => {
    expect(rollResultBody({ seat: 's1', character: CID, slot: 'Roll.Weird Thing', label: 'x', rolled: roll('1d20+', 0, seq(1)) }).check.slot).toBe('roll.check');
    expect(() => rollResultBody({ seat: 'S 1', character: CID, slot: 'roll.x', label: 'x', rolled: roll('1d20+', 0, seq(1)) })).toThrow();
  });
  it('an envelope the sequencer takes: no sequencer fields', () => {
    const e = makeEntry({ party: 'tp1', type: 'roll.result', from: { role: 'player', user: 'ana', seat: 's1' }, body: {}, real: '2026-12-30T10:00:00.000Z' });
    expect(e).toMatchObject({ v: PROTOCOL, party: 'tp1', type: 'roll.result', mode: 'commit', to: ['table'], at: { real: '2026-12-30T10:00:00.000Z' } });
    expect(e.id).toMatch(/^e-[a-z0-9]+$/);
    for (const k of ['seq', 'prev', 'hash', 'auth']) expect(e).not.toHaveProperty(k);
  });
});

describe('seat and sender', () => {
  const table = { transport: 'tabula' as const, server: 'https://lil.example', party: 'tp1', is_master: false, seats: [{ character: CID, player: null, seat: 's3', invite: 'tp1~x' }] };
  it('the seat AOTM keeps for the character', () => {
    expect(seatOf(table, CID)).toBe('s3');
    expect(seatOf(table, 'other')).toBeNull();
    expect(seatOf({ ...table, transport: 'mqtt' }, CID)).toBeNull();
  });
  it('a player sends for their own seat only; the master for any', () => {
    expect(senderFor({ id: 'tp1', you: { user: 'ana', role: 'player', seats: ['s3'] } }, 's3')).toEqual({ from: { role: 'player', user: 'ana', seat: 's3' } });
    expect(senderFor({ id: 'tp1', you: { user: 'ana', role: 'player', seats: [] } }, 's3')).toHaveProperty('why');
    expect(senderFor({ id: 'tp1', you: { user: 'gm', role: 'master', seats: [] } }, 's3')).toEqual({ from: { role: 'master', user: 'gm' } });
    expect(senderFor({ id: 'tp1' }, 's3')).toHaveProperty('why');
  });
});

describe('the room\'s notice', () => {
  it('words only: no ids, no tokens', () => {
    const n = noticeOf({ name: 'Isra', label: 'Stealth', rolled: roll('1d20+', 5, seq(12)) });
    expect(n).toEqual({ v: 1, name: 'Isra', label: 'Stealth', total: 17, text: '17 (1d20+5: 12)' });
    expect(noticeText(n)).toBe('Isra — Stealth: 17 (1d20+5: 12)');
    expect(JSON.stringify(n)).not.toMatch(/Bearer|eyJ|aotmCharacterId|seat/);
  });
  it('a received notice is checked and clipped', () => {
    expect(parseNotice({ v: 2, name: 'x', label: '', text: '', total: 1 })).toBeNull();
    expect(parseNotice({ v: 1, name: 'x', label: 'y', text: 'z' })).toBeNull();
    const p = parseNotice({ v: 1, name: 'A\u0000'.repeat(100), label: 'L', text: 't', total: 3.7, token: 'secret' })!;
    expect(p.name.length).toBeLessThanOrEqual(80);
    expect(p).not.toHaveProperty('token');
    expect(p.total).toBe(3);
    expect(JSON.stringify(p).length).toBeLessThan(MAX_NOTICE_BYTES);
  });
});

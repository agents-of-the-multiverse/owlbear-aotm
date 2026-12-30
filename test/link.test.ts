import { describe, expect, it } from 'vitest';
import { LINK_KEY, ROOM_KEY } from '../src/ids';
import { applyLink, canLink, linkPayload, MAX_LINK_BYTES, menuIcons, readLink, readRoom, roomMetadata } from '../src/link';

const CID = '0f8e2b7a-4c1d-4e5f-9a0b-1c2d3e4f5a6b';
const token = (o: any = {}) => ({ id: 'tok', layer: 'CHARACTER', createdUserId: 'p1', metadata: {}, ...o });

describe('item metadata', () => {
  it('writes the link under its namespaced key, tiny', () => {
    const it = token();
    applyLink(it, linkPayload(CID));
    expect(Object.keys(it.metadata)).toEqual([LINK_KEY]);
    expect(LINK_KEY).toMatch(/^org\.ofthemultiverse\.aotm\//);
    expect(it.metadata[LINK_KEY]).toEqual({ aotmCharacterId: CID });
    expect(new TextEncoder().encode(JSON.stringify(it.metadata)).length).toBeLessThan(MAX_LINK_BYTES);
  });

  it('keeps other extensions\' metadata and removes only its own', () => {
    const it = token({ metadata: { 'com.other/x': { a: 1 } } });
    applyLink(it, linkPayload(CID, { npc: true }));
    expect(readLink(it)).toEqual({ aotmCharacterId: CID, npc: true });
    applyLink(it, null);
    expect(it.metadata).toEqual({ 'com.other/x': { a: 1 } });
  });

  it('reads only well-formed links', () => {
    expect(readLink(token())).toBeNull();
    expect(readLink(token({ metadata: { [LINK_KEY]: 'x' } }))).toBeNull();
    expect(readLink(token({ metadata: { [LINK_KEY]: { aotmCharacterId: '../../me' } } }))).toBeNull();
    expect(readLink(token({ metadata: { [LINK_KEY]: { aotmCharacterId: CID, npc: 'yes', extra: 'drop me' } } }))).toEqual({ aotmCharacterId: CID });
    expect(readLink(null)).toBeNull();
  });

  it('refuses ids that are not AOTM ids', () => {
    expect(() => linkPayload('')).toThrow();
    expect(() => linkPayload('a b')).toThrow();
    expect(() => linkPayload('x'.repeat(200))).toThrow();
  });
});

describe('who may link', () => {
  it('the GM any token, a player only the tokens they placed', () => {
    expect(canLink('GM', 'gm', token())).toBe(true);
    expect(canLink('PLAYER', 'p1', token())).toBe(true);
    expect(canLink('PLAYER', 'p2', token())).toBe(false);
    expect(canLink('PLAYER', '', token({ createdUserId: '' }))).toBe(false);
  });
  it('only tokens (not maps, drawings, notes)', () => {
    expect(canLink('GM', 'gm', token({ layer: 'MAP' }))).toBe(false);
    expect(canLink('GM', 'gm', token({ layer: 'MOUNT' }))).toBe(true);
  });
  it('the context menu filters say the same', () => {
    const m = menuIcons('p1', 'https://x/');
    const gm = m.link.find((i) => i.filter.roles[0] === 'GM')!;
    const pl = m.link.find((i) => i.filter.roles[0] === 'PLAYER')!;
    expect(gm.filter).not.toHaveProperty('every');
    expect(pl.filter.every).toEqual([{ key: 'createdUserId', value: 'p1' }]);
    expect(m.card[0].filter.every[0]).toEqual({ key: ['metadata', LINK_KEY], value: undefined, operator: '!=' });
    expect(gm.icon).toBe('https://x/link.svg');
  });
});

describe('room metadata', () => {
  it('names the party, or clears it', () => {
    expect(roomMetadata('p-42')).toEqual({ [ROOM_KEY]: { aotmPartyId: 'p-42' } });
    expect(readRoom(roomMetadata('p-42'))).toEqual({ aotmPartyId: 'p-42' });
    expect(roomMetadata(null)).toEqual({ [ROOM_KEY]: undefined });
    expect(readRoom(roomMetadata(null))).toBeNull();
    expect(readRoom({ [ROOM_KEY]: { aotmPartyId: '<script>' } })).toBeNull();
  });
});

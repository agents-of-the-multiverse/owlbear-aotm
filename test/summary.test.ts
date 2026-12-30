import { describe, expect, it } from 'vitest';
import { originOf, portraitOf, readPath, rollBadge, summarize, templateFor, trackText, type Slot } from '../src/summary';

const essential = {
  name: 'Mira Vale', game: 'gmc:savage-worlds', sheet: 'essential', img: 'https://example.org/mira.png',
  system: {
    roll: '1d20+',
    tracks: { wounds: { label: 'Wounds', value: 1, max: 3, n: 2 }, hp: { label: 'HP', value: 7, max: 12, n: 1 }, bennies: { label: 'Bennies', value: 3, n: 3 } },
    stats: { parry: { label: 'Parry', value: '6', n: 2 }, agility: { label: 'Agility', value: 'd8', n: 1 }, note: { label: 'Edge', value: 'Quick', n: 3 } },
    conditions: { shaken: { label: 'Shaken', on: true, n: 1 }, prone: { label: 'Prone', on: false, n: 2 } },
  },
};

// A slot table in the shape of AOTM's rules.json `slots` (invented test data).
const slots: Slot[] = [
  { id: 'tracks.hp', label: 'Hit Points', kind: 'counter', group: 'Tracks', at: { aotm: 'system.attributes.hp.value', roll20: '@hp', foundry: 'system.attributes.hp.value' }, maxAt: { aotm: 'system.attributes.hp.max', roll20: '@hp.max', foundry: 'system.attributes.hp.max' } },
  { id: 'currencies.gp', label: 'Gold', kind: 'counter', at: { aotm: 'system.currency.gp' } },
  { id: 'values.ac', label: 'Armor Class', kind: 'value', at: { aotm: 'system.attributes.ac.value', roll20: '@ac' } },
  { id: 'roll.str', label: 'Strength', kind: 'rollable', group: 'Abilities', dice: '1d20+', bonus: 'ability', at: { aotm: 'system.abilities.str.value', roll20: '@strength', foundry: 'system.abilities.str.value' } },
  { id: 'roll.dex', label: 'Dexterity', kind: 'rollable', group: 'Abilities', dice: '1d20+', bonus: 'ability', at: { aotm: 'system.abilities.dex.value', roll20: '@dexterity' } },
  { id: 'roll.stealth', label: 'Stealth', kind: 'rollable', group: 'Skills', dice: '1d20+', at: { aotm: 'system.skills.ste.total', roll20: '@stealth_bonus' } },
  { id: 'conditions.prone', label: 'Prone', kind: 'flag', at: { aotm: 'system.conditions.prone', roll20: '@condition_prone' } },
];

const aotm5e = {
  name: 'Isra', game: 'dnd5e', img: 'data:image/png;base64,iVBORw0KGgo=',
  system: { attributes: { hp: { value: 9, max: 11 }, ac: { value: 15 } }, abilities: { str: { value: 8 }, dex: { value: 17 } }, skills: { ste: { total: 7 } }, conditions: { prone: true }, currency: { gp: 12 } },
};

describe('summary of the essential sheet', () => {
  const s = summarize(essential, templateFor(essential));
  it('leads with hit points, keeps order', () => {
    expect(s.template).toBe('essential');
    expect(s.tracks.map((t) => t.id)).toEqual(['tracks.hp', 'tracks.wounds', 'tracks.bennies']);
    expect(trackText(s.tracks[0])).toBe('7/12');
    expect(trackText(s.tracks[2])).toBe('3');
  });
  it('defence first among the stats; numbers become numbers', () => {
    expect(s.stats[0]).toEqual({ id: 'values.parry', label: 'Parry', value: 6 });
    expect(s.stats.map((x) => x.label)).toEqual(['Parry', 'Agility', 'Edge']);
  });
  it('rolls: a die stat rolls its die, a number the sheet\'s mode, a word nothing', () => {
    expect(s.rolls).toEqual([
      { id: 'roll.agility', label: 'Agility', group: 'Stats', mode: '1d8+', number: 0 },
      { id: 'roll.parry', label: 'Parry', group: 'Stats', mode: '1d20+', number: 6 },
    ]);
    expect(rollBadge(s.rolls[1])).toBe('+6');
  });
  it('conditions, portrait', () => {
    expect(s.conditions.filter((c) => c.on).map((c) => c.label)).toEqual(['Shaken']);
    expect(s.portrait).toBe('https://example.org/mira.png');
  });
});

describe('summary through a slot table', () => {
  it('an AOTM sheet', () => {
    const s = summarize(aotm5e, templateFor(aotm5e), slots);
    expect(s.tracks).toEqual([{ id: 'tracks.hp', label: 'Hit Points', value: 9, max: 11 }]);
    expect(s.stats[0]).toEqual({ id: 'values.ac', label: 'Armor Class', value: 15 });
    const str = s.rolls.find((r) => r.id === 'roll.str')!;
    expect(str.number).toBe(-1);
    expect(rollBadge(str)).toBe('-1');
    expect(s.rolls.find((r) => r.id === 'roll.dex')!.number).toBe(3);
    expect(s.rolls.find((r) => r.id === 'roll.stealth')!).toMatchObject({ number: 7, group: 'Skills' });
    expect(s.conditions).toEqual([{ id: 'conditions.prone', label: 'Prone', on: true }]);
    expect(s.portrait.startsWith('data:image/png')).toBe(true);
  });
  it('a Roll20 export (attributes, _max, _mod)', () => {
    const r20 = { name: 'Bram', attribs: [{ name: 'hp', current: '4', max: '' }, { name: 'hp_max', current: '10' }, { name: 'ac', current: '13' }, { name: 'strength', current: '14' }, { name: 'strength_mod', current: '2' }, { name: 'condition_prone', current: '0' }] };
    expect(originOf(r20)).toBe('roll20');
    expect(readPath(r20, '@hp.max')).toBe('10');
    const s = summarize(r20, 'dnd5e', slots);
    expect(s.tracks[0]).toMatchObject({ value: 4, max: 10 });
    expect(s.rolls.find((r) => r.id === 'roll.str')!.number).toBe(2);
    expect(s.rolls.find((r) => r.id === 'roll.dex')).toBeUndefined();
    expect(s.conditions[0].on).toBe(false);
  });
  it('a Foundry export: what it stores, nothing derived', () => {
    const f = { name: 'Kel', _stats: { systemId: 'dnd5e' }, system: { attributes: { hp: { value: 3, max: 8 } }, abilities: { str: { value: 12 } } } };
    expect(originOf(f)).toBe('foundry');
    const s = summarize(f, 'dnd5e', slots);
    expect(s.tracks[0]).toMatchObject({ value: 3, max: 8 });
    expect(s.rolls.map((r) => r.id)).toEqual(['roll.str']);
  });
  it('a slot table without AOTM max paths, nor AC or initiative slots (AOTM\'s dnd5e table today)', () => {
    const thin: Slot[] = [
      { id: 'tracks.hp', label: 'Hit Points', kind: 'counter', at: { aotm: 'system.attributes.hp.value' }, maxAt: { foundry: 'system.attributes.hp.max' } },
      { id: 'roll.dex', label: 'Dexterity', kind: 'rollable', group: 'Abilities', dice: '1d20+', bonus: 'ability', at: { aotm: 'system.abilities.dex.value' } },
    ];
    const sheet = { ...aotm5e, system: { ...aotm5e.system, attributes: { ...aotm5e.system.attributes, init: { total: 3 }, movement: { walk: '30 ft' } } } };
    const s = summarize(sheet, 'dnd5e', thin);
    expect(s.tracks[0]).toMatchObject({ value: 9, max: 11 });
    expect(s.stats.slice(0, 2)).toEqual([{ id: 'values.ac', label: 'Armor Class', value: 15 }, { id: 'values.speed', label: 'Speed', value: '30 ft' }]);
    expect(s.rolls[0]).toMatchObject({ id: 'roll.initiative', group: 'Combat', number: 3 });
    expect(summarize(sheet, 'bitd', thin).stats.some((x) => x.id === 'values.ac')).toBe(false);
  });
  it('no slot table: the name and the portrait only', () => {
    const s = summarize(aotm5e, 'dnd5e', null);
    expect(s).toMatchObject({ name: 'Isra', tracks: [], stats: [], rolls: [] });
  });
  it('junk in, nothing out', () => {
    expect(summarize(null, 'dnd5e', slots).name).toBe('');
    expect(summarize({ name: 5, system: 'x' }, 'dnd5e', slots).name).toBe('5');
  });
});

describe('portraits', () => {
  it('http(s) and raster data images only', () => {
    expect(portraitOf('https://a.b/c.png')).toBe('https://a.b/c.png');
    expect(portraitOf('javascript:alert(1)')).toBe('');
    expect(portraitOf('data:image/svg+xml;base64,PHN2Zz4=')).toBe('');
    expect(portraitOf('/local/path.png')).toBe('');
  });
});

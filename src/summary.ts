/**
 * The compact card of a character: its name, portrait, the key numbers (hit points, defence, the
 * system's tracks), its conditions and its main rolls, read from the raw AOTM sheet.
 *
 * The same reading as AOTM's own cards (the charsheet's sheet-summary.ts): the essential sheet
 * gives its tracks, stats and conditions directly (`system.tracks|stats|conditions`); a dedicated
 * sheet is read through its system's slot table (`slots` in the system's rules.json: each slot's
 * path per sheet origin, AOTM, Foundry or Roll20). Written here from that description, so this
 * extension stays MIT; the slot tables are AOTM's data, fetched at run time, not bundled.
 *
 * Unlike AOTM's sheets, the card does not compute derived values (a Foundry export's skill
 * totals): a slot the sheet does not store is left out.
 */
export const MAX_TRACKS = 6;
export const MAX_STATS = 6;
export const MAX_CONDITIONS = 16;
export const MAX_ROLLS = 24;
export const ESSENTIAL = 'essential';

export interface Slot {
  id: string;
  label: string;
  kind: 'counter' | 'track' | 'value' | 'flag' | 'list' | 'rollable';
  group?: string;
  max?: number;
  maxAt?: Record<string, string>;
  type?: 'number' | 'text';
  dice?: string;
  bonus?: 'ability';
  plus?: Record<string, string>;
  /** The card's own: a rollable whose number is not shown again among the stats. */
  noRating?: boolean;
  at: Record<string, any>;
}

export interface Track { id: string; label: string; value: number; max: number | null }
export interface Stat { id: string; label: string; value: string | number }
export interface Condition { id: string; label: string; on: boolean }
export interface RollOption { id: string; label: string; group: string; mode: string; number: number }

export interface Summary {
  name: string;
  template: string;
  portrait: string;
  tracks: Track[];
  stats: Stat[];
  conditions: Condition[];
  rolls: RollOption[];
}

export type Origin = 'aotm' | 'foundry' | 'roll20';

/** Where a sheet comes from: a Roll20 export (attribs), a Foundry export (_stats.systemId), or AOTM's own. */
export function originOf(sheet: any): Origin {
  if (sheet && Array.isArray(sheet.attribs)) return 'roll20';
  if (sheet && sheet._stats && typeof sheet._stats.systemId === 'string') return 'foundry';
  return 'aotm';
}

/**
 * A slot path's value: dotted keys; in a list, a number is an index, `@name` an element by name,
 * a word the element of that `type`. `@attr` (or `@attr.max`) is a Roll20 attribute.
 */
export function readPath(sheet: any, path: unknown): any {
  if (typeof path !== 'string' || !path) return undefined;
  if (path.startsWith('@')) {
    const [name, field = 'current'] = path.slice(1).split('.');
    const attribs: any[] = Array.isArray(sheet?.attribs) ? sheet.attribs : [];
    const a = attribs.find((x) => x && x.name === name);
    if (field === 'max') {
      if (a && a.max !== undefined && a.max !== '') return a.max;
      return attribs.find((x) => x && x.name === `${name}_max`)?.current;
    }
    return a ? a.current : undefined;
  }
  let cur = sheet;
  for (const step of path.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      if (/^\d+$/.test(step)) cur = cur[Number(step)];
      else if (step.startsWith('@')) cur = cur.find((x) => x?.name === step.slice(1));
      else {
        const hits = cur.filter((x) => x?.type === step);
        cur = hits.length === 1 ? hits[0] : undefined;
      }
    } else if (typeof cur === 'object') cur = cur[step];
    else return undefined;
  }
  return cur;
}

const text = (v: unknown, max = 300) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim().slice(0, max);
export const finite = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const normalValue = (v: unknown): string | number => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().slice(0, 40);
  return s !== '' && /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
};

/** A portrait the card may show: an http(s) address or a raster data: image. */
export function portraitOf(v: unknown): string {
  const s = text(v, 200_000);
  if (/^https?:\/\//i.test(s)) {
    try { return new URL(s).host ? s : ''; } catch { return ''; }
  }
  return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
}

export function isEssential(template: string | null | undefined, sheet?: any): boolean {
  return template === ESSENTIAL || sheet?.sheet === ESSENTIAL;
}

/** The template a sheet is read with: the essential one, else its game's. */
export function templateFor(sheet: any, game?: string | null): string {
  if (sheet?.sheet === ESSENTIAL) return ESSENTIAL;
  return text(sheet?.game || game || '', 64);
}

/** The essential sheet's groups, in their order (`n`, then key). */
function entries(sheet: any, g: 'tracks' | 'stats' | 'conditions'): [string, any][] {
  const v = sheet?.system?.[g];
  const grp = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return Object.entries(grp).filter(([, e]) => e && typeof e === 'object')
    .sort((a: any, b: any) => (a[1].n ?? 0) - (b[1].n ?? 0) || a[0].localeCompare(b[0]));
}

/** An essential stat's dice: a die ("d8") rolls that die; a number rolls the sheet's mode. */
export function essentialDice(value: unknown, mode: unknown): string | null {
  const m = /^d(\d{1,3})$/i.exec(String(value ?? '').trim());
  if (m) return `1d${m[1]}+`;
  if (typeof normalValue(value) === 'number') return typeof mode === 'string' && mode ? mode : '1d20+';
  return null;
}

/** The number a rollable slot adds (or rolls under): the stored value, an ability's modifier, a 2d20 pair's sum. */
export function rollNumber(sheet: any, slot: Slot): number | null {
  const origin = originOf(sheet);
  const p = slot.at?.[origin];
  const raw = readPath(sheet, p);
  let n = finite(raw);
  if (n === null) return null;
  const plus = slot.plus?.[origin];
  if (typeof plus === 'string') {
    const m = finite(readPath(sheet, plus));
    if (m !== null) n += m;
  }
  if (slot.bonus === 'ability') {
    const mod = origin === 'roll20' ? finite(readPath(sheet, `${p}_mod`)) : null;
    n = mod !== null ? mod : Math.floor((n - 10) / 2);
  }
  return n;
}

/** The value of a slot that is not a rollable: a number, {value, max}, a boolean, text. */
export function readSlot(sheet: any, slot: Slot): any {
  const origin = originOf(sheet);
  const v = readPath(sheet, slot.at?.[origin]);
  if (slot.kind === 'flag') return v === true || v === 1 || v === '1' || v === 'on' || v === 'true';
  if (slot.kind === 'track' || slot.kind === 'counter') {
    const value = finite(v && typeof v === 'object' ? v.value : v);
    if (value === null) return undefined;
    // Where the slot table names no max for this origin, a `….value` path's sibling `….max`
    // (AOTM's own sheets keep hit points as {value, max}, as Foundry's do).
    const at = slot.at?.[origin];
    const maxPath = slot.maxAt?.[origin] ?? (typeof at === 'string' && at.endsWith('.value') ? at.replace(/\.value$/, '.max') : undefined);
    const maxRaw = maxPath !== undefined ? readPath(sheet, maxPath) : (v && typeof v === 'object' ? v.max : undefined);
    const max = finite(maxRaw) ?? (typeof slot.max === 'number' ? slot.max : null);
    return { value, max };
  }
  if (slot.kind === 'value' && slot.type === 'text') return v;
  const n = finite(v);
  return n === null ? v : n;
}

/** Defence first, then the rest: the stats a card leads with. */
const DEFENCE_RE = /(^|\.)(ac|armou?r(-class)?|defen[cs]e|parry|toughness|evasion)$/i;
const HP_RE = /(^|\.)(hp|health|hit-points|wounds|vitality|stamina|stress)$/i;
const lead = <T extends { id: string }>(xs: T[], re: RegExp): T[] => [...xs.filter((x) => re.test(x.id)), ...xs.filter((x) => !re.test(x.id))];

/**
 * The summary of a raw sheet. `slots`: its system's slot table (none needed for the essential
 * sheet); without one, a dedicated sheet gives its name and portrait only.
 */
export function summarize(sheet: any, template: string, slots?: Slot[] | null): Summary {
  if (Array.isArray(slots)) slots = withExtras(template, slots);
  const out: Summary = { name: text(sheet?.name), template: template || '', portrait: portraitOf(sheet?.img), tracks: [], stats: [], conditions: [], rolls: [] };
  if (!sheet || typeof sheet !== 'object') return out;
  if (isEssential(template, sheet)) {
    const mode = sheet.system?.roll;
    for (const [k, e] of entries(sheet, 'tracks')) {
      const hasMax = e.max !== null && e.max !== undefined && e.max !== '';
      out.tracks.push({ id: `tracks.${k}`, label: text(e.label, 60) || k, value: finite(e.value) ?? 0, max: hasMax ? finite(e.max) : null });
    }
    for (const [k, e] of entries(sheet, 'stats')) {
      const v = normalValue(e.value);
      if (v === '') continue;
      out.stats.push({ id: `values.${k}`, label: text(e.label, 60) || k, value: v });
      const dice = essentialDice(v, mode);
      if (dice) out.rolls.push({ id: `roll.${k}`, label: text(e.label, 60) || k, group: 'Stats', mode: dice, number: typeof v === 'number' ? v : 0 });
    }
    for (const [k, e] of entries(sheet, 'conditions')) out.conditions.push({ id: `conditions.${k}`, label: text(e.label, 60) || k, on: !!e.on });
  } else if (Array.isArray(slots)) {
    const ratings: Stat[] = [];
    for (const s of slots) {
      if (!s || typeof s.id !== 'string' || !s.at) continue;
      if (s.kind === 'rollable') {
        const n = rollNumber(sheet, s);
        if (n === null) continue;
        const raw = finite(readPath(sheet, s.at?.[originOf(sheet)]));
        if (raw && !s.noRating) ratings.push({ id: s.id, label: s.label, value: raw });
        out.rolls.push({ id: s.id, label: s.label, group: s.group || '', mode: s.dice || '1d20+', number: n });
        continue;
      }
      let v: any;
      try { v = readSlot(sheet, s); } catch { v = undefined; }
      if ((s.kind === 'track' || s.kind === 'counter') && s.id.startsWith('tracks.')) {
        if (v) out.tracks.push({ id: s.id, label: s.label, value: v.value, max: v.max });
      } else if (s.kind === 'value') {
        const value = typeof v === 'number' ? v : text(v, 40);
        if (value !== '') out.stats.push({ id: s.id, label: s.label, value });
      } else if (s.kind === 'flag') {
        out.conditions.push({ id: s.id, label: s.label, on: v === true });
      }
    }
    out.stats.push(...ratings);
  }
  out.tracks = lead(out.tracks, HP_RE).slice(0, MAX_TRACKS);
  out.stats = lead(out.stats, DEFENCE_RE).slice(0, MAX_STATS);
  out.conditions = out.conditions.slice(0, MAX_CONDITIONS);
  out.rolls = out.rolls.slice(0, MAX_ROLLS);
  return out;
}

/**
 * Key numbers a card shows that a system's slot table has no slot for (the slot tables are made
 * for the live table, which never changes a D&D character's armour class). The card's own data,
 * placed first: defence and initiative lead.
 */
export const CARD_EXTRAS: Record<string, Slot[]> = {
  dnd5e: [
    { id: 'values.ac', label: 'Armor Class', kind: 'value', type: 'number', at: { aotm: 'system.attributes.ac.value', foundry: 'system.attributes.ac.value', roll20: '@ac' } },
    { id: 'values.speed', label: 'Speed', kind: 'value', type: 'text', at: { aotm: 'system.attributes.movement.walk', foundry: 'system.attributes.movement.walk', roll20: '@speed' } },
    { id: 'roll.initiative', label: 'Initiative', kind: 'rollable', group: 'Combat', dice: '1d20+', noRating: true, at: { aotm: 'system.attributes.init.total', foundry: 'system.attributes.init.total', roll20: '@initiative_bonus' } },
  ],
};

export function withExtras(template: string, slots: Slot[]): Slot[] {
  const extra = (CARD_EXTRAS[template] || []).filter((x) => !slots.some((s) => s.id === x.id));
  return extra.length ? [...extra, ...slots] : slots;
}

/** A track in words: "7/12", or "3" when it has no maximum. */
export function trackText(t: { value: number; max?: number | null }): string {
  return t.max === null || t.max === undefined ? String(t.value) : `${t.value}/${t.max}`;
}

/** The number a roll button shows: "+3" for an added number, "≤ 45" for a target, "3d" for a pool. */
export function rollBadge(r: RollOption): string {
  if (/\+$/.test(r.mode)) return r.number >= 0 ? `+${r.number}` : String(r.number);
  if (/<=$/.test(r.mode)) return `≤ ${r.number}`;
  if (r.mode.startsWith('pool:')) return `${Math.max(0, r.number)}d`;
  return String(r.number);
}

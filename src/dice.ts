/**
 * The dice of a roll from the card. The player's own dice (WebCrypto), sent to the table as a
 * `declared` roll, as AOTM's sheets do. The modes are the slot tables' (`dice` of a rollable):
 *
 *   NdS+       the dice plus the sheet's number (a d20 check, 2d6+stat)
 *   NdS<=      at or under the sheet's number (d100: extreme / hard / success / failure)
 *   pool:dS    a pool of the number's dice, the highest counts (Forged in the Dark)
 *   pool:d6>=6 a pool of d6, each 6 a success (Year Zero)
 *
 * The 2d20 mode (two stats picked for each roll) is not offered from the card yet.
 */
export interface Rolled {
  /** The dice as Tabula writes them: `1d20+5`, `3d6`, `1d100`. */
  dice: string;
  results: number[];
  /** The dice's reading (sum, highest, successes) before the number is added. */
  value: number;
  /** What the roll comes to: value plus the number for NdS+, else the value. */
  total: number;
  read: 'sum' | 'highest' | 'fitd' | 'successes';
  target?: number;
  critical?: boolean;
  /** critical, success, partial, failure, extreme, hard, rolled. */
  outcome: string;
}

export type Die = (sides: number) => number;

/** A fair die from WebCrypto (rejection sampling, no modulo bias). */
export const cryptoDie: Die = (sides) => {
  const limit = Math.floor(0x100000000 / sides) * sides;
  const a = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(a);
    if (a[0] < limit) return (a[0] % sides) + 1;
  }
};

export const YZE = 'pool:d6>=6';
/** 2d20 games: two stats picked for each roll, each die at or under their sum (not from the card yet). */
export const TWO_D20 = '2d20<=';

/** Whether the card can roll this mode. */
export function rollable(mode: string | undefined): boolean {
  const d = mode || '1d20+';
  if (d === TWO_D20) return false;
  return d === YZE || /^pool:d\d{1,3}$/.test(d) || /^\d{1,2}d\d{1,3}(\+|<=)$/.test(d);
}

const clampInt = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.trunc(Number.isFinite(n) ? n : 0)));

/** Rolls `mode` with the sheet's `number`. Throws on a mode the card does not roll. */
export function roll(mode: string | undefined, number: number, die: Die = cryptoDie): Rolled {
  const d = mode || '1d20+';
  if (d === TWO_D20) throw new Error('the card does not roll 2d20 yet');
  let m: RegExpExecArray | null;
  if (d === YZE) {
    const n = clampInt(number, 1, 12);
    const results = Array.from({ length: n }, () => die(6));
    const value = results.filter((x) => x === 6).length;
    return { dice: `${n}d6`, results, value, total: value, read: 'successes', outcome: value > 0 ? 'success' : 'failure' };
  }
  if ((m = /^pool:d(\d{1,3})$/.exec(d))) {
    const sides = Number(m[1]);
    const zero = number <= 0;
    const n = zero ? 2 : clampInt(number, 1, 12);
    const results = Array.from({ length: n }, () => die(sides));
    const value = zero ? Math.min(...results) : Math.max(...results);
    const critical = !zero && results.filter((x) => x === sides).length >= 2;
    const outcome = critical ? 'critical' : value === sides ? 'success' : value >= sides - 2 ? 'partial' : 'failure';
    return { dice: `${n}d${sides}`, results, value, total: value, read: 'fitd', critical, outcome };
  }
  if ((m = /^(\d{1,2})d(\d{1,3})\+$/.exec(d))) {
    const [n, sides] = [Number(m[1]), Number(m[2])];
    const bonus = clampInt(number, -999, 999);
    const results = Array.from({ length: n }, () => die(sides));
    const value = results.reduce((a, b) => a + b, 0);
    const critical = sides === 20 && n === 1 && results[0] === 20;
    const dice = bonus === 0 ? `${n}d${sides}` : `${n}d${sides}${bonus > 0 ? '+' : '-'}${Math.abs(bonus)}`;
    return { dice, results, value, total: value + bonus, read: 'sum', critical, outcome: critical ? 'critical' : 'rolled' };
  }
  if ((m = /^(\d{1,2})d(\d{1,3})<=$/.exec(d))) {
    const [n, sides] = [Number(m[1]), Number(m[2])];
    const target = clampInt(number, 0, 999);
    const results = Array.from({ length: n }, () => die(sides));
    const value = results.reduce((a, b) => a + b, 0);
    const outcome = value > target ? 'failure'
      : sides === 100 && n === 1 && value <= Math.floor(target / 5) ? 'extreme'
        : sides === 100 && n === 1 && value <= Math.floor(target / 2) ? 'hard' : 'success';
    return { dice: `${n}d${sides}`, results, value, total: value, read: 'sum', target, outcome };
  }
  throw new Error(`the card does not roll "${d}"`);
}

/** The roll in words: "17 (1d20+5: 12)", "2 successes (4d6: 6, 6, 3, 1)". */
export function rollText(r: Rolled): string {
  const head = r.read === 'successes' ? `${r.total} success${r.total === 1 ? '' : 'es'}`
    : r.target !== undefined ? `${r.total} vs ${r.target}` : String(r.total);
  const word = r.outcome && r.outcome !== 'rolled' && r.read !== 'successes' ? ` ${r.outcome}` : '';
  return `${head}${word} (${r.dice}: ${r.results.join(', ')})`;
}

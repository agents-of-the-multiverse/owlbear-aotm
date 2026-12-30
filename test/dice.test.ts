import { describe, expect, it } from 'vitest';
import { cryptoDie, roll, rollable, rollText } from '../src/dice';

const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

describe('dice', () => {
  it('a d20 check adds the number', () => {
    const r = roll('1d20+', 5, seq(12));
    expect(r).toMatchObject({ dice: '1d20+5', results: [12], value: 12, total: 17, read: 'sum', critical: false, outcome: 'rolled' });
    expect(roll('1d20+', -1, seq(20))).toMatchObject({ dice: '1d20-1', total: 19, critical: true, outcome: 'critical' });
    expect(roll('1d20+', 0, seq(3)).dice).toBe('1d20');
    expect(roll('2d6+', 2, seq(3, 4))).toMatchObject({ dice: '2d6+2', total: 9 });
  });
  it('roll under: d100 levels', () => {
    expect(roll('1d100<=', 60, seq(10)).outcome).toBe('extreme');
    expect(roll('1d100<=', 60, seq(30)).outcome).toBe('hard');
    expect(roll('1d100<=', 60, seq(55))).toMatchObject({ outcome: 'success', target: 60, dice: '1d100' });
    expect(roll('1d100<=', 60, seq(61)).outcome).toBe('failure');
  });
  it('Forged in the Dark pools', () => {
    expect(roll('pool:d6', 3, seq(6, 6, 2))).toMatchObject({ dice: '3d6', value: 6, critical: true, outcome: 'critical', read: 'fitd' });
    expect(roll('pool:d6', 2, seq(4, 5))).toMatchObject({ value: 5, outcome: 'partial' });
    expect(roll('pool:d6', 0, seq(6, 2))).toMatchObject({ dice: '2d6', value: 2, outcome: 'failure', critical: false });
  });
  it('Year Zero: sixes are successes', () => {
    expect(roll('pool:d6>=6', 4, seq(6, 1, 6, 3))).toMatchObject({ dice: '4d6', value: 2, total: 2, read: 'successes', outcome: 'success' });
  });
  it('knows what it can roll', () => {
    expect(rollable('1d20+')).toBe(true);
    expect(rollable(undefined)).toBe(true);
    expect(rollable('2d20<=')).toBe(false);
    expect(rollable('weird')).toBe(false);
    expect(() => roll('weird', 1)).toThrow();
  });
  it('crypto dice stay in range', () => {
    for (let i = 0; i < 500; i++) { const x = cryptoDie(20); expect(x).toBeGreaterThanOrEqual(1); expect(x).toBeLessThanOrEqual(20); }
  });
  it('says the roll in words', () => {
    expect(rollText(roll('1d20+', 5, seq(12)))).toBe('17 (1d20+5: 12)');
    expect(rollText(roll('pool:d6>=6', 2, seq(6, 6)))).toBe('2 successes (2d6: 6, 6)');
  });
});

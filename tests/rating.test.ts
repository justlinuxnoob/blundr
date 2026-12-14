import { describe, expect, it } from 'vitest';
import { expectedPoints, gameAccuracy, ratingScale, winFromCp } from '../src/shared/analysis';
import { RATING_CURVE } from '../src/shared/classify-config';
import { gameRating, ratingFromAccuracy } from '../src/shared/game-rating';
import type { PositionEval } from '../src/shared/types';

const cp = (c: number): PositionEval => ({ win: winFromCp(c), cp: c, pv: [], depth: 1 });
const mate = (m: number): PositionEval => ({ win: m > 0 ? 100 : 0, mate: m, pv: [], depth: 1 });

describe('rating-aware expected points', () => {
  it('is the Lichess curve when the rating is unknown or high', () => {
    expect(expectedPoints(cp(150), 'white')).toBeCloseTo(winFromCp(150) / 100, 10);
    expect(expectedPoints(cp(150), 'white', RATING_CURVE.highRating + 400)).toBeCloseTo(winFromCp(150) / 100, 10);
  });
  it('gets flatter for lower ratings', () => {
    expect(ratingScale(400)).toBe(RATING_CURVE.lowScale);
    expect(ratingScale(1200)).toBeGreaterThan(ratingScale(600));
    expect(expectedPoints(cp(300), 'white', 600)).toBeLessThan(expectedPoints(cp(300), 'white', 1800));
    expect(expectedPoints(cp(300), 'white', 600)).toBeGreaterThan(0.5);
  });
  it('is symmetric between the two sides', () => {
    expect(expectedPoints(cp(-220), 'black', 700) + expectedPoints(cp(-220), 'white', 700)).toBeCloseTo(1, 10);
  });
  it('the same eval swing costs a lower-rated player fewer expected points', () => {
    const drop = (r?: number) => expectedPoints(cp(100), 'white', r) - expectedPoints(cp(-200), 'white', r);
    expect(drop(600)).toBeLessThan(drop(2000));
  });
  it('counts a forced mate as ±1000 cp (the Lichess ceiling)', () => {
    expect(expectedPoints(mate(3), 'white')).toBeCloseTo(winFromCp(1000) / 100, 10);
    expect(expectedPoints(mate(-2), 'white', 600)).toBeCloseTo(expectedPoints(cp(-1000), 'white', 600), 10);
    // A checkmated position (mate 0): the side that won is read from win%.
    expect(expectedPoints({ win: 0, mate: 0 }, 'black')).toBeGreaterThan(0.97);
  });
});

describe('game accuracy', () => {
  // White blunders from equal to -5 once; otherwise nothing happens.
  const evals = [cp(20), cp(20), cp(20), cp(-500), cp(-500), cp(-500), cp(-500)];
  it('is the same as before for unknown ratings', () => {
    const a = gameAccuracy(evals, 'white');
    expect(a.black).toBe(100);
    expect(a.white).toBeLessThan(80);
  });
  it('is higher for a low-rated player with the same mistakes', () => {
    expect(gameAccuracy(evals, 'white', { white: 600 }).white).toBeGreaterThan(gameAccuracy(evals, 'white', { white: 1900 }).white);
  });
});

describe('game rating', () => {
  it('maps accuracy to rating monotonically', () => {
    let last = -1;
    for (let a = 0; a <= 100; a += 5) {
      const r = ratingFromAccuracy(a);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
  });
  it('is pulled toward the real rating, more in short games', () => {
    const long = gameRating(80, 40, 800)!;
    const short = gameRating(80, 8, 800)!;
    expect(long).toBeGreaterThan(short);
    expect(short).toBeGreaterThan(800);
    expect(gameRating(80, 40)).toBe(1500);
  });
  it('is undefined without moves and rounded to 10', () => {
    expect(gameRating(90, 0, 1500)).toBeUndefined();
    expect(gameRating(72.3, 21, 632)! % 10).toBe(0);
  });
});

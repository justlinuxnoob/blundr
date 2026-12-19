import { describe, expect, it } from 'vitest';
import { winFromCp } from '../src/shared/analysis';
import { classifyMove, type ClassifyInput } from '../src/shared/classify';
import { keyMoments } from '../src/shared/moments';
import { shownClass, trickyCandidate, withTrickySetting } from '../src/shared/tricky';
import type { MoveReview, PositionEval, ReplyLine } from '../src/shared/types';

/*
 * Tricky: a Good-or-better move that leaves the opponent one good answer.
 * Evals are White POV centipawns, as the engine reports them after toPositionEval.
 */
const cp = (c: number, extra: Partial<PositionEval> = {}): PositionEval => ({ win: winFromCp(c), cp: c, pv: [], depth: 18, ...extra });
const line = (move: string, c: number): ReplyLine => ({ move, cp: c, win: winFromCp(c) });

// From a 500-1200 Lichess game (CC0): 7...c6 hits the b5 bishop. Only 8.Bxf6 holds; retreating loses the e4 pawn and more.
const TRAP = 'rnbqkb1r/ppp3p1/3p1n1p/1B2p1B1/4P3/2N2N2/PPP2PPP/R2QK2R b KQkq - 1 7';

function input(replies: ReplyLine[], extra: Partial<ClassifyInput> = {}): ClassifyInput {
  return {
    fenBefore: TRAP,
    uci: 'c7c6',
    mover: 'black',
    pre: cp(-10, { best: 'c7c6', second: { move: 'a7a6', win: winFromCp(40), cp: 40 } }),
    post: cp(-10),
    isBook: false,
    rating: 900,
    replies,
    ...extra,
  };
}

describe('Tricky', () => {
  const trap = [line('g5f6', -12), line('b5c4', -300), line('g5e3', -360)];

  it('a good move with a single good reply is Tricky', () => {
    const r = classifyMove(input(trap));
    expect(r.classification).toBe('tricky');
    expect(r.tricky).toMatchObject({ base: 'best', reply: 'g5f6', fell: false });
  });

  it('knows when the opponent fell for it', () => {
    const r = classifyMove(input(trap, { next: { uci: 'b5a4', post: cp(-260) } }));
    expect(r.tricky?.fell).toBe(true);
    // The right answer is not falling for it.
    expect(classifyMove(input(trap, { next: { uci: 'g5f6', post: cp(-12) } })).tricky?.fell).toBe(false);
  });

  it('is not Tricky when several replies are fine', () => {
    const r = classifyMove(input([line('g5f6', -12), line('b5c4', -40), line('b5a4', -55)]));
    expect(r.classification).toBe('best');
    expect(r.tricky).toBeUndefined();
  });

  it('is not Tricky when the only answer is the obvious recapture', () => {
    // 8.Bxf6: ...Qxf6 is the one good reply, but taking back is not hard to find.
    const fen = 'rnbqkb1r/pp4p1/2pp1n1p/1B2p1B1/4P3/2N2N2/PPP2PPP/R2QK2R w KQkq - 0 8';
    const r = classifyMove({
      fenBefore: fen,
      uci: 'g5f6',
      mover: 'white',
      pre: cp(10, { best: 'g5f6', second: { move: 'b5a4', win: winFromCp(-200), cp: -200 } }),
      post: cp(10),
      isBook: false,
      replies: [line('d8f6', 10), line('c6b5', 500), line('g7f6', 520)].map((l) => l),
    });
    expect(r.classification).not.toBe('tricky');
  });

  it('never replaces Brilliant, Great or a bad move, nor a decided position', () => {
    // A mistake (big loss) is never Tricky, whatever the replies.
    expect(classifyMove(input(trap, { post: cp(250) })).classification).not.toBe('tricky');
    // Already lost for the mover (about -9 for Black): decided.
    expect(classifyMove(input(trap, { pre: cp(900, { best: 'c7c6', second: { move: 'a7a6', win: winFromCp(950), cp: 950 } }), post: cp(900) })).classification).not.toBe('tricky');
  });

  it('the prefilter only lets through positions whose quick 2nd reply already looks worse', () => {
    expect(trickyCandidate('best', 0, 0.5, 'black', cp(-12, { second: { move: 'b5c4', win: winFromCp(-300), cp: -300 } }))).toBe(true);
    expect(trickyCandidate('best', 0, 0.5, 'black', cp(-12, { second: { move: 'b5c4', win: winFromCp(-30), cp: -30 } }))).toBe(false);
    expect(trickyCandidate('inaccuracy', 0.07, 0.5, 'black', cp(-12, { second: { move: 'b5c4', win: winFromCp(-300), cp: -300 } }))).toBe(false);
  });

  it('the setting folds Tricky back into its base class', () => {
    const m = { classification: 'tricky' as const, tricky: { base: 'excellent' as const, reply: 'g5f6', fell: true } };
    expect(shownClass(m, true)).toBe('tricky');
    expect(shownClass(m, false)).toBe('excellent');
    expect(withTrickySetting([m, undefined], false)[0]?.classification).toBe('excellent');
  });

  it('a Tricky move the opponent fell for is a key moment', () => {
    const plies = [
      { san: 'c6', uci: 'c7c6', color: 'black' as const, fenBefore: TRAP, fenAfter: 'rnbqkb1r/pp4p1/2pp1n1p/1B2p1B1/4P3/2N2N2/PPP2PPP/R2QK2R w KQkq - 0 8' },
      { san: 'Ba4', uci: 'b5a4', color: 'white' as const, fenBefore: 'rnbqkb1r/pp4p1/2pp1n1p/1B2p1B1/4P3/2N2N2/PPP2PPP/R2QK2R w KQkq - 0 8', fenAfter: 'rnbqkb1r/pp4p1/2pp1n1p/4p1B1/B3P3/2N2N2/PPP2PPP/R2QK2R b KQkq - 1 8' },
    ];
    const moves = [
      { ply: 1, color: 'black', san: 'c6', classification: 'tricky', winDrop: 0, accuracy: 100, tricky: { base: 'best', reply: 'g5f6', fell: true } },
      { ply: 2, color: 'white', san: 'Ba4', classification: 'good', winDrop: 4, accuracy: 90 },
    ] as unknown as MoveReview[];
    const km = keyMoments(plies, [cp(-10), cp(-10), cp(-260)], moves);
    expect(km.map((m) => m.text)).toContain('Move 7… c6: Tricky, only Bxf6 holds. White fell for it with Ba4.');
  });
});

import { describe, it, expect } from 'vitest';
import { scorePlayer, finishMatch, parseUnfinishedSet, bracketSize, currentRound, roundName, halfOf, roundCount, feeders, matchForPosition, matchesInRound, parseScore, normalizeName, pickCodes, windowState, lockTime, parseDrawCsv, validateDraw, generateBracket, advance, autopick, pickablePool, resolvePendingPicks, scorePick, type Draw, type Match, type Pick, type Player } from './index';

describe('reference scoring examples', () => {
  it.each([
    ['7-6 3-6 6-0 6-4', 'A', 'A', 15], ['7-6 3-6 6-0 6-4', 'A', 'B', 0],
    ['6-4 6-4 6-4', 'A', 'A', 18], ['6-3 6-2', 'A', 'A', 16], ['6-4 6-4', 'A', 'B', 0],
    ['0-6 0-6 7-6 7-6 7-5', 'A', 'A', 7], ['0-6 0-6 7-6 7-6 7-5', 'A', 'B', 9], ['6-0 6-0 6-0', 'A', 'A', 30],
  ] as const)('%s winner %s picked %s = %i', (score, winner, side, points) => {
    expect(scorePlayer({ winner, outcome: 'COMPLETED', completedSets: parseScore(score) }, side).total).toBe(points);
  });
  // B retires between sets: every set not started is 6-3 to A.
  it.each([['6-3', 'A', 15], ['6-3', 'B', 0], ['3-6', 'A', 9], ['3-6', 'B', 0]] as const)('retirement after %s, picked %s = %i points', (score, side, points) => {
    expect(scorePlayer({ winner: 'A', outcome: 'RETIRED', completedSets: parseScore(score) }, side).total).toBe(points);
  });
  // B retires mid-set: A takes that set with 6 games or 2 clear; a tiebreak is 7-6.
  it.each([
    ['6-4', '1-3', 3, 14], ['6-4', '6-6', 3, 12], ['6-4', '4-5', 3, 13], ['3-6', '2-1', 5, 17],
  ] as const)('retirement %s with %s unfinished (best of %i) = %i points', (score, unfinished, bestOf, points) => {
    const result = { winner: 'A' as const, outcome: 'RETIRED' as const, completedSets: parseScore(score), unfinishedSet: parseUnfinishedSet(unfinished), bestOf };
    expect(scorePlayer(result, 'A').total).toBe(points);
    expect(scorePlayer(result, 'B').total).toBe(0);
  });
  it('completes unfinished sets for scoring', () => {
    expect(finishMatch(parseScore('6-4'), { a:4, b:5 }, 'A', 3)).toEqual([{ a:6, b:4 }, { a:7, b:5 }]);
    expect(finishMatch([], { a:6, b:5 }, 'B', 3)).toEqual([{ a:6, b:7 }, { a:3, b:6 }]);
    expect(() => parseUnfinishedSet('6-3')).toThrow();
    expect(parseUnfinishedSet('')).toBeUndefined();
  });
  it('scores a walkover as a 6-3 straight-sets win', () => {
    // Best of 3 = 6-3 6-3: 6 net-set points + 6 game points + 3 bonus.
    expect(scorePlayer({ winner: 'A', outcome: 'WALKOVER', completedSets: [], bestOf: 3 }, 'A')).toEqual({ netSets: 6, gamePoints: 6, bonus: 3, total: 15 });
    // Best of 5 = 6-3 6-3 6-3: 9 + 9 + 3.
    expect(scorePlayer({ winner: 'B', outcome: 'WALKOVER', completedSets: [], bestOf: 5 }, 'B').total).toBe(21);
    expect(scorePlayer({ winner: 'A', outcome: 'WALKOVER', completedSets: [] }, 'A').total).toBe(15);
    // The player who withdrew still can't score below zero.
    expect(scorePlayer({ winner: 'A', outcome: 'WALKOVER', completedSets: [], bestOf: 5 }, 'B').total).toBe(0);
  });
  it('rejects unfinished sets and malformed scores', () => {
    for (const score of ['2-1', '6-5', '6-6', 'hello', '7-4']) expect(() => parseScore(score)).toThrow();
    expect(parseScore('7-6(4) 10-8')).toEqual([{ a: 7, b: 6 }, { a: 10, b: 8 }]);
  });
});
describe('bracket math', () => {
  it.each([[96,128],[56,64],[48,64],[28,32],[32,32],[128,128]])('%i → %i', (size, expected) => expect(bracketSize(size)).toBe(expected));
  it('validates shape and rounds', () => {
    expect(roundCount(128)).toBe(7); expect(roundCount(64)).toBe(6);
    expect(() => bracketSize(0)).toThrow(); expect(() => roundCount(96)).toThrow();
    expect(() => matchesInRound(128, 8)).toThrow(); expect(() => halfOf(128, 1, 65)).toThrow();
  });
  it('assigns halves and feeders correctly', () => {
    expect(halfOf(128, 1, 32)).toBe('TOP'); expect(halfOf(128, 1, 33)).toBe('BOTTOM');
    expect(halfOf(128, 6, 1)).toBe('TOP'); expect(halfOf(128, 6, 2)).toBe('BOTTOM'); expect(halfOf(128, 7, 1)).toBe('FINAL');
    expect(matchForPosition(64, 6)).toBe(1); expect(matchForPosition(65, 6)).toBe(2);
    expect(feeders(1, 2)).toEqual({ A: { position: 3 }, B: { position: 4 } });
    expect(feeders(3, 2)).toEqual({ A: { round: 2, match: 3 }, B: { round: 2, match: 4 } });
  });
  it('has four, two, or final picks depending on format', () => {
    expect(pickCodes('COMBINED')).toEqual(['M1','M2','W1','W2']); expect(pickCodes('ATP_ONLY')).toEqual(['M1','M2']);
    expect(pickCodes('WTA_ONLY', true)).toEqual(['WF']); expect(pickCodes('COMBINED', true)).toEqual(['MF','WF']);
  });
});
const draw: Draw = { id:'d', tournamentId:'t', tour:'ATP', drawSize:4, bracketSize:4, bestOf:3 };
const players: Player[] = ['a','b','c','d'].map(id => ({ id, name:id, country:'USA', tour:'ATP' }));
const bracket = () => generateBracket(draw, players.map((p,i) => ({ position:i+1, playerId:p.id })));
const pick: Pick = { id:'p', userId:'u', tournamentId:'t', drawId:'d', round:1, code:'M1', matchId:'d-r1-m1', side:'B', playerId:'b', isAuto:false, updatedAt:'' };
describe('delay, advancement and autopick rules', () => {
  it('advances a match and follows the conqueror', () => {
    const matches = bracket(); matches[0] = { ...matches[0], status:'completed', winner:'A', sets:parseScore('6-3 6-2') };
    const next = advance(matches[0], matches);
    expect(next[2].playerA).toBe('a');
    expect(autopick([pick], 'MF', [next[2]], next)).toMatchObject({ playerId:'a', isAuto:true, matchId:'d-r2-m1' });
  });
  it('uses placeholders only in early windows and resolves them', () => {
    const matches = bracket();
    expect(pickablePool(draw, 2, 'FINAL', matches, players)).toHaveLength(0);
    // Delay picks are "Winner of X v Y" only: one placeholder per unfinished side, no individual-player options.
    const early = pickablePool(draw, 2, 'FINAL', matches, players, true);
    expect(early).toHaveLength(2);
    expect(early.every(c => c.pendingFrom && !c.player && c.label.startsWith('Winner of'))).toBe(true);
    const auto = autopick([pick], 'MF', [matches[2]], matches)!;
    expect(auto).toMatchObject({ playerId:null, pendingFromMatchId:'d-r1-m1' });
    matches[0] = { ...matches[0], status:'walkover', winner:'A' };
    expect(resolvePendingPicks([{ ...pick, ...auto }], matches)[0]).toMatchObject({ playerId:'a', pendingFromMatchId:null });
  });
  it('chooses the higher scoring semifinal winner, M1 on a tie', () => {
    const matches = bracket().map(m => m.round === 1 ? { ...m, status:'completed' as const, winner:'A' as const, sets:parseScore(m.matchNo === 1 ? '6-3 6-2' : '6-0 6-0') } : m);
    const p1 = { ...pick, playerId:'a', side:'A' as const }, p2 = { ...pick, code:'M2' as const, matchId:'d-r1-m2', playerId:'c', side:'A' as const };
    expect(autopick([p1,p2], 'MF', [matches[2]], matches)?.playerId).toBe('c');
    matches[1].sets = matches[0].sets;
    expect(autopick([p1,p2], 'MF', [matches[2]], matches)?.playerId).toBe('a');
    expect(autopick([], 'M1', [], matches)).toBeNull();
  });
  it('scores a failed conditional pick zero', () => {
    const matches = bracket(); matches[2] = { ...matches[2], playerA:'a', playerB:'c', status:'completed', winner:'A', sets:parseScore('6-3 6-3') };
    expect(scorePick({ ...pick, matchId:matches[2].id, round:2 }, matches)?.total).toBe(0);
  });
  it('excludes byes from pickable R1 pools', () => {
    const d: Draw = { ...draw, drawSize:96, bracketSize:128 };
    const entries = Array.from({ length:128 }, (_,i) => ({ position:i+1, playerId:i % 4 === 1 ? null : `p${i}` }));
    const ps: Player[] = entries.filter(e=>e.playerId).map(e=>({ id:e.playerId!, name:e.playerId!, country:'USA', tour:'ATP' }));
    expect(pickablePool(d, 1, 'TOP', generateBracket(d, entries), ps)).toHaveLength(32);
  });
});
describe('irreversible round locks', () => {
  const window = { drawId:'d', round:1, opensAt:'2027-01-01T00:00:00Z', locksAt:'2027-01-02T00:00:00Z', openedEarly:false, locked:false };
  it('locks exactly at the cutoff, and never reopens a locked window', () => {
    expect(windowState(window, [], Date.parse('2026-12-31'))).toBe('closed');
    expect(windowState(window, [], Date.parse('2027-01-01T23:59:59Z'))).toBe('open');
    expect(windowState(window, [], Date.parse(window.locksAt))).toBe('locked');
    expect(windowState({ ...window, locked:true, locksAt:'2099-01-01' }, [])).toBe('locked');
  });
  it('subtracts one minute from the first scheduled match', () => {
    const matches = bracket(); matches[0].scheduledAt = '2027-01-02T11:00:00Z';
    expect(lockTime({ ...window, locksAt:undefined }, matches)).toBe(Date.parse('2027-01-02T10:59:00Z'));
    expect(windowState({ ...window, openedEarly:true }, [], Date.parse('2027-01-01T02:00:00Z'))).toBe('open-early');
  });
});
describe('safe draw import and search', () => {
  it('handles quoted names, accents, and reversed names', () => {
    expect(normalizeName('Świątek, Iga')).toBe('iga swiatek');
    expect(parseDrawCsv('position,name,country,seed\n1,"Sinner, Jannik",ITA,1\n2,BYE,,')[0].name).toBe('Sinner, Jannik');
    expect(validateDraw(parseDrawCsv('1,Sinner,ITA,1\n2,BYE,,'))).toEqual([]);
  });
  it('rejects duplicates, invalid seeds, missing positions, and unseeded byes', () => {
    expect(validateDraw(parseDrawCsv('1,A,USA,1\n2,A,USA,2')).join()).toContain('Duplicate player');
    expect(validateDraw(parseDrawCsv('1,A,USA,\n2,BYE,,')).join()).toContain('seeded');
    expect(() => parseDrawCsv('1,A,USA,no')).toThrow();
    expect(() => parseDrawCsv('1,"A,USA,1')).toThrow();
  });
  it('defaults to the round being played, with real round names', () => {
    const d16: Draw = { ...draw, drawSize:16, bracketSize:16 };
    const entries = Array.from({ length:16 }, (_,i) => ({ position:i+1, playerId:`p${i+1}` }));
    let ms = generateBracket(d16, entries).map(m => m.round === 1 ? { ...m, status:'scheduled' as const } : m);
    const t0 = Date.parse('2026-11-29T03:35:00Z');
    const r1 = { drawId:d16.id, round:1, opensAt:new Date(t0-3600e3).toISOString(), locksAt:new Date(t0-60e3).toISOString(), openedEarly:false, locked:true };
    expect(currentRound([d16], [r1], ms, t0+3600e3)).toBe(1);
    ms = ms.map(m => m.round === 1 ? { ...m, status:'completed' as const, winner:'A' as const } : m);
    const r2 = { drawId:d16.id, round:2, opensAt:new Date(t0).toISOString(), locksAt:new Date(t0+86400e3).toISOString(), openedEarly:false, locked:false };
    expect(currentRound([d16], [r1, r2], ms, t0+3600e3)).toBe(2);
    expect([1,2,3,4].map(r => roundName(16, r))).toEqual(['Round 1','Quarter-finals','Semi-finals','Final']);
  });
});

export type Tour = 'ATP' | 'WTA';
export type Half = 'TOP' | 'BOTTOM' | 'FINAL';
export type Side = 'A' | 'B';
export type PickCode = 'M1' | 'M2' | 'W1' | 'W2' | 'MF' | 'WF';
export type Format = 'COMBINED' | 'ATP_ONLY' | 'WTA_ONLY';
export type Outcome = 'COMPLETED' | 'RETIRED' | 'DEFAULTED' | 'WALKOVER';
export type Status = 'pending' | 'scheduled' | 'live' | 'suspended' | 'completed' | 'retired' | 'defaulted' | 'walkover' | 'bye' | 'cancelled';
export interface Player { id: string; name: string; country: string; tour: Tour; seed?: number; espnId?: string }
export interface SetScore { a: number; b: number }
export interface MatchResult { winner: Side; outcome: Outcome; completedSets: SetScore[]; bestOf?: 3 | 5; unfinishedSet?: SetScore }
// walkoverPoints is kept for older stored configs but no longer used: a walkover scores as a 6-3 straight-sets win.
export interface ScoringConfig { pointsPerNetSet: number; pointsPerNetGameInSetWon: number; straightSetsBonus: number; walkoverPoints: number; minPickScore: number }
export const LEGENDS: ScoringConfig = { pointsPerNetSet: 3, pointsPerNetGameInSetWon: 1, straightSetsBonus: 3, walkoverPoints: 0, minPickScore: 0 };
export interface Breakdown { netSets: number; gamePoints: number; bonus: number; total: number }
export interface Match {
  id: string; drawId: string; round: number; matchNo: number; half: Half;
  playerA: string | null; playerB: string | null; scheduledAt?: string;
  status: Status; winner?: Side; sets: SetScore[]; liveSet?: SetScore;
  source: 'feed' | 'manual' | 'backup'; updatedAt?: string; court?: string;
}
export interface Draw { id: string; tournamentId: string; tour: Tour; drawSize: number; bracketSize: number; bestOf: 3 | 5 }
export interface Tournament { id: string; name: string; season: number; level: 'SLAM' | '1000' | '500'; format: Format; startsOn: string; endsOn: string; timezone: string; status: 'setup' | 'open' | 'live' | 'complete'; city: string; surface: string; scoringConfig: ScoringConfig }
export interface Pick { id: string; userId: string; tournamentId: string; drawId: string; round: number; code: PickCode; matchId: string; side: Side; playerId: string | null; pendingFromMatchId?: string | null; isAuto: boolean; updatedAt: string }
export interface PickWindow { drawId: string; round: number; opensAt?: string; locksAt?: string; locksAtOverride?: string; openedEarly: boolean; locked: boolean; orderPublishedAt?: string }
export interface Candidate { match: Match; side: Side; player?: Player; pendingFrom?: Match; conditional?: boolean; label: string }

export function bracketSize(drawSize: number): number {
  if (!Number.isInteger(drawSize) || drawSize < 2 || drawSize > 256) throw new Error('Draw size must be an integer between 2 and 256.');
  return 2 ** Math.ceil(Math.log2(drawSize));
}
export function roundCount(size: number): number {
  if (size < 2 || !Number.isInteger(Math.log2(size))) throw new Error('Bracket size must be a power of two.');
  return Math.log2(size);
}
export function matchesInRound(size: number, round: number): number {
  if (!Number.isInteger(round) || round < 1 || round > roundCount(size)) throw new Error('Invalid round.');
  return size / 2 ** round;
}
export function halfOf(size: number, round: number, matchNo: number): Half {
  const count = matchesInRound(size, round);
  if (!Number.isInteger(matchNo) || matchNo < 1 || matchNo > count) throw new Error('Invalid match number.');
  return count === 1 ? 'FINAL' : matchNo <= count / 2 ? 'TOP' : 'BOTTOM';
}
export function feeders(round: number, matchNo: number) {
  return round === 1
    ? { A: { position: 2 * matchNo - 1 }, B: { position: 2 * matchNo } }
    : { A: { round: round - 1, match: 2 * matchNo - 1 }, B: { round: round - 1, match: 2 * matchNo } };
}
export const matchForPosition = (position: number, round: number) => Math.ceil(position / 2 ** round);
export const normalizeName = (name: string) => {
  const reordered = name.includes(',') ? name.split(',').reverse().join(' ') : name;
  return reordered.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
};
export function roundName(size: number, round: number): string {
  const remaining = roundCount(size) - round;
  return remaining === 0 ? 'Final' : remaining === 1 ? 'Semi-finals' : remaining === 2 ? 'Quarter-finals' : `Round ${round}`;
}
/** The round to show by default: the earliest round with picks open; else the earliest round with unfinished matches; else the last round. */
export function currentRound(draws: Draw[], windows: PickWindow[], matches: Match[], now = Date.now()): number {
  if (!draws.length) return 1;
  const ids = new Set(draws.map(d => d.id));
  const open = windows.filter(w => ids.has(w.drawId) && ['open', 'open-early'].includes(windowState(w, matches, now))).map(w => w.round);
  if (open.length) return Math.min(...open);
  const unfinished = matches.filter(m => ids.has(m.drawId) && !isFinished(m) && m.status !== 'cancelled').map(m => m.round);
  if (unfinished.length) return Math.min(...unfinished);
  return Math.max(...draws.map(d => roundCount(d.bracketSize)));
}
export function pickCodes(format: Format, final = false): PickCode[] {
  const men: PickCode[] = final ? ['MF'] : ['M1', 'M2'];
  const women: PickCode[] = final ? ['WF'] : ['W1', 'W2'];
  return format === 'ATP_ONLY' ? men : format === 'WTA_ONLY' ? women : [...men, ...women];
}
export const tourForCode = (code: PickCode): Tour => code.startsWith('M') ? 'ATP' : 'WTA';
export const halfForCode = (code: PickCode): Half => code.endsWith('F') ? 'FINAL' : code.endsWith('1') ? 'TOP' : 'BOTTOM';
export const isFinished = (match: Match) => ['completed', 'retired', 'defaulted', 'walkover', 'bye'].includes(match.status);
export const winnerId = (match: Match) => match.winner === 'A' ? match.playerA : match.winner === 'B' ? match.playerB : null;

/** A walkover counts as 6-3 in every set the winner needs: 6-3 6-3 (best of 3) or 6-3 6-3 6-3 (best of 5). */
export function walkoverSets(winner: Side, bestOf: 3 | 5 = 3): SetScore[] {
  return finishMatch([], undefined, winner, bestOf);
}
/**
 * Completes a match that stopped early (walkover, retirement, default) for scoring:
 * - the set in progress goes to the player who advances: 6 games, or 2 clear of the retiring player
 *   (e.g. 3-1 → 6-1, 4-5 → 7-5); a set at 6-6 or 5-6 (tiebreak) goes 7-6;
 * - every set not yet started is 6-3, until the player who advances has won the match.
 */
export function finishMatch(sets: SetScore[], unfinished: SetScore | undefined, winner: Side, bestOf: 3 | 5 = 3): SetScore[] {
  const out = [...sets];
  const make = (w: number, l: number): SetScore => winner === 'A' ? { a: w, b: l } : { a: l, b: w };
  if (unfinished) {
    const l = winner === 'A' ? unfinished.b : unfinished.a, w = winner === 'A' ? unfinished.a : unfinished.b;
    if (w || l) out.push(l >= 6 ? make(7, 6) : make(Math.max(6, l + 2), l));
  }
  const won = () => out.filter(s => winner === 'A' ? s.a > s.b : s.b > s.a).length;
  while (won() < Math.ceil(bestOf / 2)) out.push(make(6, 3));
  return out;
}
/** Parses the score of a set that was still being played ("3-1", "6-6"). Empty input = the next set had not started. */
export function parseUnfinishedSet(input: string): SetScore | undefined {
  if (!input.trim()) return undefined;
  const match = /^(\d)[-–](\d)$/.exec(input.trim());
  if (!match) throw new Error(`Invalid unfinished set “${input.trim()}”. Use a score like 3-1, or 6-6 for a tiebreak.`);
  const a = Number(match[1]), b = Number(match[2]), hi = Math.max(a, b), lo = Math.min(a, b);
  if (hi > 6 || (hi === 6 && lo <= 4)) throw new Error(`“${input.trim()}” is a finished set. Put it with the completed sets.`);
  return a || b ? { a, b } : undefined;
}
export function scorePlayer(result: MatchResult, side: Side, config = LEGENDS): Breakdown {
  if (result.outcome !== 'COMPLETED') result = { ...result, completedSets: finishMatch(result.outcome === 'WALKOVER' ? [] : result.completedSets, result.outcome === 'WALKOVER' ? undefined : result.unfinishedSet, result.winner, result.bestOf ?? 3) };
  let won = 0, lost = 0, gamePoints = 0;
  for (const set of result.completedSets) {
    const mine = side === 'A' ? set.a : set.b, theirs = side === 'A' ? set.b : set.a;
    if (mine > theirs) { won++; gamePoints += (mine - theirs) * config.pointsPerNetGameInSetWon; }
    else if (mine < theirs) lost++;
  }
  const netSets = (won - lost) * config.pointsPerNetSet;
  const bonus = result.winner === side && lost === 0 ? config.straightSetsBonus : 0;
  return { netSets, gamePoints, bonus, total: Math.max(config.minPickScore, netSets + gamePoints + bonus) };
}
export function scorePick(pick: Pick, matches: Match[], config = LEGENDS, draws: Draw[] = []): Breakdown | null {
  const match = matches.find(m => m.id === pick.matchId);
  if (!match || !isFinished(match) || !match.winner) return null;
  if (match.status === 'bye') return { netSets: 0, gamePoints: 0, bonus: 0, total: 0 };
  let playerId = pick.playerId;
  if (pick.pendingFromMatchId) {
    const feeder = matches.find(m => m.id === pick.pendingFromMatchId);
    if (!feeder || !isFinished(feeder)) return null;
    playerId = winnerId(feeder);
  }
  const side = match.playerA === playerId ? 'A' : match.playerB === playerId ? 'B' : undefined;
  if (!side) return { netSets: 0, gamePoints: 0, bonus: 0, total: 0 };
  const bestOf = draws.find(d => d.id === match.drawId)?.bestOf ?? 3;
  return scorePlayer({ winner: match.winner, outcome: match.status.toUpperCase() as Outcome, completedSets: match.sets, bestOf, unfinishedSet: match.liveSet }, side, config);
}
export function advance(match: Match, matches: Match[]): Match[] {
  if (!isFinished(match) || !match.winner) return matches;
  const id = winnerId(match);
  return matches.map(m => m.drawId === match.drawId && m.round === match.round + 1 && m.matchNo === Math.ceil(match.matchNo / 2)
    ? { ...m, [match.matchNo % 2 ? 'playerA' : 'playerB']: id } : m);
}
export function resolveSide(match: Match, side: Side, matches: Match[], players: Player[]): Candidate | null {
  const id = side === 'A' ? match.playerA : match.playerB;
  const player = players.find(p => p.id === id);
  if (player) return { match, side, player, label: player.name };
  const feeder = matches.find(m => m.drawId === match.drawId && m.round === match.round - 1 && m.matchNo === match.matchNo * 2 - (side === 'A' ? 1 : 0));
  if (!feeder || isFinished(feeder)) return null;
  const a = players.find(p => p.id === feeder.playerA)?.name ?? 'TBD';
  const b = players.find(p => p.id === feeder.playerB)?.name ?? 'TBD';
  return { match, side, pendingFrom: feeder, label: `Winner of ${a} v ${b}` };
}
export function pickablePool(draw: Draw, round: number, half: Half, matches: Match[], players: Player[], early = false): Candidate[] {
  return matches.filter(m => m.drawId === draw.id && m.round === round && m.half === half && m.status !== 'bye' && m.status !== 'cancelled')
    .flatMap(m => (['A', 'B'] as Side[]).flatMap(side => {
      const candidate = resolveSide(m, side, matches, players);
      if (!candidate || (candidate.pendingFrom && !early)) return [];
      // An unfinished match is offered only as "Winner of X v Y"; whoever wins is picked automatically.
      return [candidate];
    }));
}
export function lockTime(window: PickWindow, matches: Match[]): number | null {
  if (window.locksAtOverride) return Date.parse(window.locksAtOverride);
  if (window.locksAt) return Date.parse(window.locksAt);
  const dates = matches.filter(m => m.drawId === window.drawId && m.round === window.round && m.status !== 'bye' && m.scheduledAt).map(m => Date.parse(m.scheduledAt!));
  return dates.length ? Math.min(...dates) - 60_000 : null;
}
export function windowState(window: PickWindow, matches: Match[], now = Date.now()): 'closed' | 'open' | 'open-early' | 'locked' {
  const locks = lockTime(window, matches);
  if (window.locked || (locks !== null && now >= locks)) return 'locked';
  if (!window.opensAt || now < Date.parse(window.opensAt)) return 'closed';
  return window.openedEarly ? 'open-early' : 'open';
}
/**
 * When a round that is not open yet will open: the exact time once it is set, otherwise the latest it can
 * open (12 hours before its first scheduled match, or when the order of play is published; it opens
 * sooner if the previous round finishes first). null while the round has no schedule at all.
 */
export function expectedOpening(window: PickWindow, matches: Match[]): { at: number; exact: boolean } | null {
  if (window.opensAt) return { at: Date.parse(window.opensAt), exact: true };
  const starts = matches.filter(m => m.drawId === window.drawId && m.round === window.round && m.status !== 'bye' && m.scheduledAt).map(m => Date.parse(m.scheduledAt!));
  if (!starts.length) return null;
  return { at: window.orderPublishedAt ? Date.parse(window.orderPublishedAt) : Math.min(...starts) - 12 * 3_600_000, exact: false };
}
export function openingTime(draw: Draw, round: number, matches: Match[], orderPublishedAt?: string): { opensAt?: string; openedEarly: boolean } {
  const previous = matches.filter(m => m.drawId === draw.id && m.round === round - 1);
  if (round === 1 || (previous.length > 0 && previous.every(isFinished))) return { opensAt: new Date().toISOString(), openedEarly: false };
  const starts = matches.filter(m => m.drawId === draw.id && m.round === round && m.scheduledAt).map(m => Date.parse(m.scheduledAt!));
  if (!starts.length) return { openedEarly: false };
  return { opensAt: orderPublishedAt ?? new Date(Math.min(...starts) - 12 * 3_600_000).toISOString(), openedEarly: true };
}
export function autopick(previous: Pick[], code: PickCode, nextMatches: Match[], allMatches: Match[], config = LEGENDS): Partial<Pick> | null {
  let prior = previous.filter(p => p.code === code);
  if (code.endsWith('F')) {
    prior = previous.filter(p => p.code.startsWith(code[0])).sort((a, b) => {
      const ma = allMatches.find(m => m.id === a.matchId), mb = allMatches.find(m => m.id === b.matchId);
      const aWon = !!ma && winnerId(ma) === a.playerId, bWon = !!mb && winnerId(mb) === b.playerId;
      return Number(bWon) - Number(aWon) || (aWon && bWon ? (scorePick(b, allMatches, config)?.total ?? 0) - (scorePick(a, allMatches, config)?.total ?? 0) : 0) || a.code.localeCompare(b.code);
    });
  }
  const pick = prior[0];
  if (!pick) return null;
  const old = allMatches.find(m => m.id === pick.matchId);
  if (!old) return null;
  const parent = nextMatches.find(m => m.drawId === old.drawId && m.round === old.round + 1 && m.matchNo === Math.ceil(old.matchNo / 2));
  if (!parent) return null;
  return { code, matchId: parent.id, drawId: parent.drawId, round: parent.round, side: old.matchNo % 2 ? 'A' : 'B', playerId: isFinished(old) ? winnerId(old) : null, pendingFromMatchId: isFinished(old) ? null : old.id, isAuto: true };
}
export function resolvePendingPicks(picks: Pick[], matches: Match[]): Pick[] {
  return picks.map(p => {
    if (!p.pendingFromMatchId) return p;
    const feeder = matches.find(m => m.id === p.pendingFromMatchId);
    return feeder && isFinished(feeder) ? { ...p, playerId: winnerId(feeder), pendingFromMatchId: null } : p;
  });
}
export function parseScore(input: string): SetScore[] {
  if (!input.trim()) return [];
  return input.trim().split(/\s+/).map(token => {
    const match = /^(\d{1,2})[-–](\d{1,2})(?:\(\d+\))?$/.exec(token);
    if (!match) throw new Error(`Invalid set “${token}”. Use scores like 6-4 7-6.`);
    const a = Number(match[1]), b = Number(match[2]), hi = Math.max(a, b), lo = Math.min(a, b);
    if (!(hi === 6 && lo <= 4 || hi === 7 && (lo === 5 || lo === 6) || hi > 7 && hi - lo === 2)) throw new Error(`“${token}” is not a completed set. Leave unfinished retirement sets out.`);
    return { a, b };
  });
}
export interface DrawEntry { position: number; name: string; country: string; seed?: number; entryType?: string }
function csvFields(line: string): string[] {
  const fields: string[] = []; let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
    else if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ',' && !quoted) { fields.push(value.trim()); value = ''; }
    else value += line[i];
  }
  if (quoted) throw new Error('Unclosed quote in CSV.');
  fields.push(value.trim()); return fields;
}
export function parseDrawCsv(csv: string): DrawEntry[] {
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(l => l.trim());
  return lines.filter((l, i) => !(i === 0 && /^position\s*,/i.test(l))).map(line => {
    const [position, name, country = '', seed = '', entryType = ''] = csvFields(line);
    if (!/^\d+$/.test(position) || !name) throw new Error('Each row needs position,name,country,seed,entry_type. Use BYE for empty slots.');
    if (seed && (!/^\d+$/.test(seed) || Number(seed) < 1)) throw new Error('Seeds must be positive integers.');
    return { position: Number(position), name, country, seed: seed ? Number(seed) : undefined, entryType };
  });
}
export function validateDraw(entries: DrawEntry[]): string[] {
  const errors: string[] = [], size = entries.length;
  if (size < 2 || size > 256 || !Number.isInteger(Math.log2(size))) errors.push('Include every bracket position, including BYE rows, in a power-of-two bracket.');
  const positions = new Set<number>(), names = new Set<string>(), seeds = new Set<number>();
  for (const entry of entries) {
    if (positions.has(entry.position) || entry.position < 1 || entry.position > size) errors.push(`Invalid or duplicate position ${entry.position}.`);
    positions.add(entry.position);
    if (entry.name.toUpperCase() === 'BYE') {
      const opponent = entries.find(e => e.position === (entry.position % 2 ? entry.position + 1 : entry.position - 1));
      if (!opponent?.seed) errors.push(`Bye at ${entry.position} must face a seeded player.`);
      continue;
    }
    const key = normalizeName(entry.name);
    if (names.has(key)) errors.push(`Duplicate player: ${entry.name}.`);
    names.add(key);
    if (entry.seed) { if (seeds.has(entry.seed)) errors.push(`Duplicate seed ${entry.seed}.`); seeds.add(entry.seed); }
  }
  if (seeds.size && [...seeds].some(s => s > seeds.size)) errors.push('Seed numbers must be consecutive with no missing seed.');
  return [...new Set(errors)];
}
export function generateBracket(draw: Draw, entries: { position: number; playerId: string | null }[]): Match[] {
  let matches: Match[] = [];
  for (let round = 1; round <= roundCount(draw.bracketSize); round++) {
    for (let matchNo = 1; matchNo <= matchesInRound(draw.bracketSize, round); matchNo++) {
      const a = round === 1 ? entries.find(e => e.position === matchNo * 2 - 1)?.playerId ?? null : null;
      const b = round === 1 ? entries.find(e => e.position === matchNo * 2)?.playerId ?? null : null;
      const bye = round === 1 && (!a || !b);
      matches.push({ id: `${draw.id}-r${round}-m${matchNo}`, drawId: draw.id, round, matchNo, half: halfOf(draw.bracketSize, round, matchNo), playerA: a, playerB: b, status: bye ? 'bye' : 'pending', winner: bye && (a || b) ? a ? 'A' : 'B' : undefined, sets: [], source: 'manual' });
    }
  }
  for (const match of matches.filter(m => m.status === 'bye')) matches = advance(match, matches);
  return matches;
}
export * from './odds.ts';

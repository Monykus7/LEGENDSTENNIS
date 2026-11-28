// Win probabilities from Kalshi's public tennis match markets (KXATPMATCH / KXWTAMATCH).
// Each match is one Kalshi "event" with one binary market per player ("<Player> wins").
// A market's price in dollars reads as the probability of that player winning (0.64 = 64%).

export interface KalshiMarket {
  ticker: string; event_ticker: string; status: string; yes_sub_title?: string; title?: string;
  yes_bid_dollars?: string; yes_ask_dollars?: string; last_price_dollars?: string; updated_time?: string;
}
export interface WinOdds { probability: number; source: 'Kalshi'; eventTicker: string; updatedAt?: string }
export interface OddsIndex { byPlayer: Map<string, { market: KalshiMarket; opponents: string[] }[]>; fetchedAt: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const lastName = (s: string) => norm(s).split(' ').at(-1) ?? '';
const OPEN = new Set(['active', 'open', 'initialized']);

/** Price as a probability, or null when the market has no usable price. Uses the bid/ask midpoint when the spread is tight, else the last trade. */
export function marketProbability(m: KalshiMarket): number | null {
  const bid = Number(m.yes_bid_dollars ?? NaN), ask = Number(m.yes_ask_dollars ?? NaN), last = Number(m.last_price_dollars ?? NaN);
  if (bid > 0 && ask > 0 && ask < 1 && ask >= bid && ask - bid <= 0.1) return (bid + ask) / 2;
  if (last > 0 && last < 1) return last;
  return null;
}

export function buildOddsIndex(markets: KalshiMarket[], fetchedAt = new Date().toISOString()): OddsIndex {
  const open = markets.filter(m => OPEN.has(m.status) && m.yes_sub_title);
  const byEvent = new Map<string, KalshiMarket[]>();
  for (const m of open) byEvent.set(m.event_ticker, [...(byEvent.get(m.event_ticker) ?? []), m]);
  const byPlayer: OddsIndex['byPlayer'] = new Map();
  for (const [, ms] of byEvent) for (const m of ms) {
    const key = norm(m.yes_sub_title!);
    const opponents = ms.filter(o => o !== m).map(o => norm(o.yes_sub_title!));
    byPlayer.set(key, [...(byPlayer.get(key) ?? []), { market: m, opponents }]);
  }
  return { byPlayer, fetchedAt };
}

/** Odds for `player` to win the match against `opponent`. Returns null unless exactly one open Kalshi match fits, so a wrong match is never shown. */
export function findOdds(index: OddsIndex | null, player: string, opponent?: string | null): WinOdds | null {
  if (!index) return null;
  let entries = index.byPlayer.get(norm(player)) ?? [];
  if (opponent) entries = entries.filter(e => e.opponents.some(o => o === norm(opponent) || lastName(o) === lastName(opponent)));
  if (entries.length !== 1) return null;
  const p = marketProbability(entries[0].market);
  return p === null ? null : { probability: p, source: 'Kalshi', eventTicker: entries[0].market.event_ticker, updatedAt: entries[0].market.updated_time };
}

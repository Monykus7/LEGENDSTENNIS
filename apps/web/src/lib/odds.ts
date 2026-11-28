import { useEffect, useState } from 'react';
import { buildOddsIndex, type KalshiMarket, type OddsIndex } from '../../../../packages/engine/src';

// Kalshi's API doesn't allow browser calls from other sites, so requests go through a relay:
//  • with Supabase configured: the `kalshi-odds` Edge Function
//  • local development: the Vite dev-server proxy at /kalshi-api (see vite.config.ts)
// If neither is available, or Kalshi has nothing open, the app simply shows no odds.
const SB_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const REFRESH_MS = 30_000;
let cache: { at: number; index: OddsIndex } | null = null;
let inflight: Promise<OddsIndex | null> | null = null;

async function fetchSeries(series: string): Promise<KalshiMarket[]> {
  const out: KalshiMarket[] = []; let cursor = '';
  for (let page = 0; page < 5; page++) {
    const qs = `series_ticker=${series}&status=open&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const r = await fetch(`/kalshi-api/markets?${qs}`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`Kalshi ${r.status}`);
    const j = await r.json(); out.push(...(j.markets ?? [])); cursor = j.cursor ?? '';
    if (!cursor) break;
  }
  return out;
}

async function load(): Promise<OddsIndex | null> {
  if (cache && Date.now() - cache.at < REFRESH_MS) return cache.index;
  inflight ??= (async () => {
    try {
      let markets: KalshiMarket[];
      if (SB_URL && SB_KEY) {
        const r = await fetch(`${SB_URL}/functions/v1/kalshi-odds`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, signal: AbortSignal.timeout(10_000) });
        if (!r.ok) throw new Error(`odds relay ${r.status}`);
        markets = (await r.json()).markets ?? [];
      } else if (import.meta.env.DEV) {
        markets = (await Promise.all(['KXATPMATCH', 'KXWTAMATCH'].map(fetchSeries))).flat();
      } else return null;
      const index = buildOddsIndex(markets);
      cache = { at: Date.now(), index }; return index;
    } catch { return cache?.index ?? null; } finally { inflight = null; }
  })();
  return inflight;
}

/** Live Kalshi win odds, refreshed every 30 seconds while the component is on screen. Null until loaded or when unavailable. */
export function useKalshiOdds(): OddsIndex | null {
  const [index, setIndex] = useState<OddsIndex | null>(cache?.index ?? null);
  useEffect(() => {
    let alive = true;
    const tick = () => void load().then(i => { if (alive) setIndex(i); });
    tick(); const id = setInterval(tick, REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return index;
}

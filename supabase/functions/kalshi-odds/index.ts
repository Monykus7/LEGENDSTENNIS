// Read-only relay for Kalshi's public tennis match markets. No keys, no user data, no trading.
// The browser can't call Kalshi directly, so the app asks this function instead.
const KALSHI = 'https://api.elections.kalshi.com/trade-api/v2';
const SERIES = ['KXATPMATCH', 'KXWTAMATCH'];
const headers = { 'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? 'http://localhost:5173', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Vary': 'Origin' };
let cache: { at: number; body: string } | null = null;

async function series(ticker: string) {
  const out: unknown[] = []; let cursor = '';
  for (let page = 0; page < 5; page++) {
    const r = await fetch(`${KALSHI}/markets?series_ticker=${ticker}&status=open&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Kalshi HTTP ${r.status}`);
    const j = await r.json(); out.push(...(j.markets ?? [])); cursor = j.cursor ?? ''; if (!cursor) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'GET') return new Response('GET only', { status: 405, headers });
  try {
    if (!cache || Date.now() - cache.at > 30_000) {
      const markets = (await Promise.all(SERIES.map(series))).flat().map((m: any) => ({
        ticker: m.ticker, event_ticker: m.event_ticker, status: m.status, yes_sub_title: m.yes_sub_title, title: m.title,
        yes_bid_dollars: m.yes_bid_dollars, yes_ask_dollars: m.yes_ask_dollars, last_price_dollars: m.last_price_dollars, updated_time: m.updated_time,
      }));
      cache = { at: Date.now(), body: JSON.stringify({ markets, fetchedAt: new Date().toISOString() }) };
    }
    return new Response(cache.body, { headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' } });
  } catch (e) {
    // Odds are optional: on failure the app just hides them.
    return new Response(JSON.stringify({ markets: [], error: (e as Error).message }), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
});

import { NextRequest, NextResponse } from "next/server";
import type { Place, RouteInfo } from "@/lib/route";

/**
 * GET /api/route-info?callsign=BAW117            one flight
 * GET /api/route-info?callsigns=BAW117,AAL1433   many flights at once (max 60)
 *
 * Looks up where flights are going (origin and destination airport) using adsbdb.com,
 * a free community database, no API key. The ADS-B networks only report a plane's position,
 * not its route, so we ask adsbdb. Answers are cached for 6 hours.
 */

export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; info: RouteInfo | null }>();
const TTL_MS = 6 * 3600_000;
const MAX_BATCH = 60;
const CONCURRENCY = 8; // be polite to the free API

const place = (p: any): Place | null =>
  p ? { iata: p.iata_code, city: p.municipality, country: p.country_name ?? "", name: p.name, lat: p.latitude, lon: p.longitude } : null;

// Only letters and digits, so nothing odd ends up in the upstream URL.
const valid = (c: string) => /^[A-Z0-9]{3,8}$/.test(c);

async function lookup(callsign: string): Promise<RouteInfo | null> {
  const hit = cache.get(callsign);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.info;
  try {
    const res = await fetch(`https://api.adsbdb.com/v0/callsign/${callsign}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    // adsbdb answers 404 for callsigns it has no route for. That is normal, and worth caching.
    const body = res.ok ? await res.json() : null;
    const fr = body?.response?.flightroute;
    const info: RouteInfo | null = fr
      ? { airline: fr.airline?.name ?? null, origin: place(fr.origin), destination: place(fr.destination) }
      : null;
    if (res.ok || res.status === 404) cache.set(callsign, { at: Date.now(), info });
    return info;
  } catch {
    return null; // network problem: don't cache, we'll retry next time
  }
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;

  const many = params.get("callsigns");
  if (many !== null) {
    const list = [...new Set(many.toUpperCase().split(",").map((c) => c.trim()))].filter(valid).slice(0, MAX_BATCH);
    const routes: Record<string, RouteInfo | null> = {};
    let next = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < list.length) {
          const c = list[next++];
          routes[c] = await lookup(c);
        }
      })
    );
    return NextResponse.json({ routes });
  }

  const callsign = (params.get("callsign") ?? "").toUpperCase();
  if (!valid(callsign)) return NextResponse.json({ error: "invalid callsign" }, { status: 400 });
  return NextResponse.json({ route: await lookup(callsign) });
}

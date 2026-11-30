import { NextResponse } from "next/server";
import type { LiveFlight } from "@/lib/types";

/**
 * GET /api/flights   a sample of ~120 airliners flying right now, for the moving planes on the globe.
 *
 * The aircraft come from the free community ADS-B networks, tried in order (the first that works wins):
 *   1. adsb.lol
 *   2. adsb.fi
 * Both need no key and have no daily quota, and both work from cloud hosts such as Vercel.
 *
 * The networks answer per area (a circle of up to 250 nautical miles), so we ask about ~16 busy areas of
 * the world and merge the results. The answer is kept in memory for a few minutes.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30; // seconds; several upstream calls can take a while

const MAX_SAMPLE = 120;
const CACHE_MS = 180_000;
const UA = "AviatorX/0.1 (open-source demo)"; // generic on purpose: no personal details go to third parties

let cache: { at: number; sample: LiveFlight[] } | null = null;

// Cruising airliners only (not gliders, helicopters or planes on the ground).
const isAirliner = (f: LiveFlight) => f.callsign.length >= 3 && (f.altitudeM ?? 0) > 5000 && (f.speedMs ?? 0) > 150;

// Centres of busy airspace around the world. Each is queried with a 250 nautical mile radius.
const POINTS: [number, number][] = [
  [51, -1], [49, 10], [40, -4], [41, 29], // Europe and Turkey
  [25, 55], [28, 77], [31, 121], [35, 139], [1, 104], // Gulf, India, China, Japan, Singapore
  [-33, 151], // Australia
  [40, -74], [34, -118], [41, -88], // North America
  [-23, -46], [6, 3], [-26, 28], // South America, Lagos, Johannesburg
];

const NETWORKS = [
  { name: "adsb.lol", url: (lat: number, lon: number) => `https://api.adsb.lol/v2/point/${lat}/${lon}/250` },
  { name: "adsb.fi", url: (lat: number, lon: number) => `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/250` },
];

async function load(network: (typeof NETWORKS)[number]): Promise<LiveFlight[]> {
  const fetchedAt = Date.now();
  const byHex = new Map<string, LiveFlight>();
  let failures = 0;
  const queue = [...POINTS];

  // A few requests at a time, to be polite to a free service.
  const worker = async () => {
    while (queue.length) {
      const [lat, lon] = queue.shift()!;
      try {
        const res = await fetch(network.url(lat, lon), { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(8_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        for (const a of (body.ac ?? body.aircraft ?? []) as any[]) {
          if (typeof a.lat !== "number" || typeof a.lon !== "number" || typeof a.alt_baro !== "number") continue; // "ground" or no position
          byHex.set(a.hex, {
            id: String(a.hex),
            callsign: String(a.flight ?? "").trim(),
            country: "", // these networks don't report it
            lat: a.lat,
            lon: a.lon,
            altitudeM: a.alt_baro * 0.3048, // feet -> metres
            speedMs: typeof a.gs === "number" ? a.gs * 0.514444 : null, // knots -> m/s
            track: typeof a.track === "number" ? a.track : null,
            vRateMs: typeof a.baro_rate === "number" ? a.baro_rate * 0.00508 : null, // ft/min -> m/s
            fetchedAt,
            registration: a.r ? String(a.r) : undefined,
            aircraftType: a.t ? String(a.t) : undefined,
          });
        }
      } catch {
        failures++;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  if (byHex.size === 0 || failures > POINTS.length / 2) throw new Error(`${network.name}: ${failures} of ${POINTS.length} requests failed`);
  return [...byHex.values()];
}

async function getSample(): Promise<LiveFlight[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.sample;

  const errors: string[] = [];
  for (const network of NETWORKS) {
    try {
      const all = (await load(network)).filter(isAirliner);
      if (all.length === 0) throw new Error(`${network.name}: no airliners in the answer`);
      // An even spread across the world rather than just the first N.
      const step = Math.max(1, Math.floor(all.length / MAX_SAMPLE));
      cache = { at: Date.now(), sample: all.filter((_, i) => i % step === 0).slice(0, MAX_SAMPLE) };
      return cache.sample;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  // Every network failed: show the last good answer rather than nothing.
  if (cache) return cache.sample;
  throw new Error(errors.join("; "));
}

export async function GET() {
  try {
    return NextResponse.json({ flights: await getSample() });
  } catch (e) {
    return NextResponse.json({ flights: [], error: String((e as Error).message) }, { status: 502 });
  }
}

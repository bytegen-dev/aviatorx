import { NextRequest, NextResponse } from "next/server";
import { isFilterKey, matchesFilters, withoutTripKeys } from "@/lib/filters";
import type { LiveFlight } from "@/lib/types";

/**
 * GET /api/flights            a sample of ~120 airliners for the globe
 * GET /api/flights?q=nigeria  search ALL airliners currently in the air (callsign, registration, type, country)
 * GET /api/flights?f=climbing,east,fast   filter ALL airliners with the chips from lib/filters.ts (combine with q)
 *
 * Where the aircraft come from. We try these in order and use the first that works:
 *   1. adsb.lol   community ADS-B network, free, no key, no daily quota
 *   2. adsb.fi    same idea, a second independent network
 *   3. OpenSky    free, but a small quota and often unreachable from cloud hosts such as Vercel
 *                 (set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET for a bigger quota)
 *
 * The ADS-B networks answer per area (a circle of up to 250 nautical miles), so we ask about ~16 busy
 * areas of the world at once and merge the results. The answer is kept in memory for a few minutes,
 * the globe gets an even sample of it, and search looks through the whole thing.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30; // seconds; several upstream calls can take a while

const MAX_SAMPLE = 120;
const MAX_SEARCH_RESULTS = 80;
const UA = "AviatorX/0.1 (open-source demo)"; // generic on purpose: no personal details go to third parties

type Loaded = { flights: LiveFlight[]; ttlMs: number; source: string };
let cache: { at: number; ttlMs: number; source: string; all: LiveFlight[]; sample: LiveFlight[] } | null = null;

// Cruising airliners only (not gliders, helicopters or planes on the ground).
const isAirliner = (f: LiveFlight) => f.callsign.length >= 3 && (f.altitudeM ?? 0) > 5000 && (f.speedMs ?? 0) > 150;

// ---------- Sources 1 and 2: community ADS-B networks ----------

// Centres of busy airspace around the world. Each is queried with a 250 nautical mile radius.
const POINTS: [number, number][] = [
  [51, -1], [49, 10], [40, -4], [41, 29], // Europe and Turkey
  [25, 55], [28, 77], [31, 121], [35, 139], [1, 104], // Gulf, India, China, Japan, Singapore
  [-33, 151], // Australia
  [40, -74], [34, -118], [41, -88], // North America
  [-23, -46], [6, 3], [-26, 28], // South America, Lagos, Johannesburg
];

const ADSB_NETWORKS = [
  { name: "adsb.lol", url: (lat: number, lon: number) => `https://api.adsb.lol/v2/point/${lat}/${lon}/250` },
  { name: "adsb.fi", url: (lat: number, lon: number) => `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/250` },
];

async function loadAdsb(network: (typeof ADSB_NETWORKS)[number]): Promise<Loaded> {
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
  return { flights: [...byHex.values()], ttlMs: 180_000, source: network.name };
}

// ---------- Source 3: OpenSky ----------

const OPENSKY_URL = "https://opensky-network.org/api/states/all";
const OPENSKY_TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token";
let token: { value: string; expiresAt: number } | null = null;

/** Authorization header for OpenSky, or nothing (anonymous) if no credentials are set or login fails. */
async function openskyAuth(): Promise<Record<string, string>> {
  const id = process.env.OPENSKY_CLIENT_ID;
  const secret = process.env.OPENSKY_CLIENT_SECRET;
  if (!id || !secret) return {};
  if (token && Date.now() < token.expiresAt - 30_000) return { Authorization: `Bearer ${token.value}` };
  try {
    const res = await fetch(OPENSKY_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
      cache: "no-store",
      signal: AbortSignal.timeout(4_000), // keep it short: this is the last resort and must not eat the time limit
    });
    if (!res.ok) throw new Error(`login responded ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in?: number };
    token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 300) * 1000 };
    return { Authorization: `Bearer ${token.value}` };
  } catch (e) {
    console.warn(`OpenSky login failed (${(e as Error).message}), trying anonymously.`);
    return {};
  }
}

// Column positions in an OpenSky "state vector": https://openskynetwork.github.io/opensky-api/rest.html
const I = { icao24: 0, callsign: 1, country: 2, lon: 5, lat: 6, baroAlt: 7, onGround: 8, velocity: 9, track: 10, vRate: 11 };

async function loadOpenSky(): Promise<Loaded> {
  const headers = await openskyAuth();
  const res = await fetch(OPENSKY_URL, { cache: "no-store", headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    const why = res.status === 429 ? " (daily limit reached)" : res.status === 401 || res.status === 403 ? " (access refused)" : "";
    throw new Error(`OpenSky responded ${res.status}${why}`);
  }
  const data = (await res.json()) as { states: unknown[][] | null };
  const fetchedAt = Date.now();
  const flights = (data.states ?? [])
    .filter((s) => s[I.onGround] === false && typeof s[I.lat] === "number" && typeof s[I.lon] === "number" && typeof s[I.baroAlt] === "number")
    .map((s) => ({
      id: String(s[I.icao24]),
      callsign: String(s[I.callsign] ?? "").trim(),
      country: String(s[I.country] ?? ""),
      lat: s[I.lat] as number,
      lon: s[I.lon] as number,
      altitudeM: (s[I.baroAlt] as number | null) ?? null,
      speedMs: (s[I.velocity] as number | null) ?? null,
      track: (s[I.track] as number | null) ?? null,
      vRateMs: (s[I.vRate] as number | null) ?? null,
      fetchedAt,
    }));
  return { flights, ttlMs: Object.keys(headers).length ? 120_000 : 900_000, source: "OpenSky" };
}

// ---------- put it together ----------

async function getData() {
  if (cache && Date.now() - cache.at < cache.ttlMs) return cache;

  const attempts: (() => Promise<Loaded>)[] = [...ADSB_NETWORKS.map((n) => () => loadAdsb(n)), loadOpenSky];
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const loaded = await attempt();
      const all = loaded.flights.filter(isAirliner);
      if (all.length === 0) throw new Error(`${loaded.source}: no airliners in the answer`);
      // An even spread across the world rather than just the first N.
      const step = Math.max(1, Math.floor(all.length / MAX_SAMPLE));
      cache = { at: Date.now(), ttlMs: loaded.ttlMs, source: loaded.source, all, sample: all.filter((_, i) => i % step === 0).slice(0, MAX_SAMPLE) };
      return cache;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  // Every source failed: show the last good answer rather than nothing.
  if (cache) return cache;
  throw new Error(errors.join("; "));
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim().toLowerCase();
  // Filter chips (see lib/filters.ts). Trip length needs a route, so the browser handles those.
  const filters = withoutTripKeys((params.get("f") ?? "").split(",").filter(isFilterKey));
  try {
    const data = await getData();
    if (q.length >= 2 || filters.length > 0) {
      const words = q.length >= 2 ? q.split(/\s+/) : [];
      const hits = data.all.filter((f) => {
        const haystack = `${f.callsign} ${f.country} ${f.registration ?? ""} ${f.aircraftType ?? ""}`.toLowerCase();
        return words.every((w) => haystack.includes(w)) && matchesFilters(f, filters);
      });
      return NextResponse.json({ flights: hits.slice(0, MAX_SEARCH_RESULTS), total: hits.length, searched: data.all.length, source: data.source });
    }
    return NextResponse.json({ flights: data.sample, source: data.source });
  } catch (e) {
    return NextResponse.json({ flights: [], error: String((e as Error).message) }, { status: 502 });
  }
}

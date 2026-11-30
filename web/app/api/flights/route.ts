import { NextRequest, NextResponse } from "next/server";
import { isFilterKey, matchesFilters, withoutTripKeys } from "@/lib/filters";
import type { LiveFlight } from "@/lib/types";

/**
 * GET /api/flights            a sample of ~120 airliners for the globe
 * GET /api/flights?q=nigeria  search ALL airliners currently in the air (by callsign or registration country)
 * GET /api/flights?f=climbing,east,fast   filter ALL airliners with the chips from lib/filters.ts (combine with q)
 *
 * Real aircraft positions from the OpenSky Network (free, no API key):
 * https://openskynetwork.github.io/opensky-api/rest.html
 *
 * We call OpenSky from the server so the browser never hits its rate limit, and keep the
 * full answer in memory for a while.
 *
 * Anonymous access has a very small daily quota, and OpenSky is stricter with cloud servers (such as
 * Vercel), so for a public site add free OpenSky API credentials: set OPENSKY_CLIENT_ID and
 * OPENSKY_CLIENT_SECRET (server-side only, never NEXT_PUBLIC_). Without them this still works, just
 * with a long cache so the quota lasts. The globe gets an even sample of it (so it stays
 * readable and fast), while search looks through the whole thing.
 */

export const dynamic = "force-dynamic";

const OPENSKY_URL = "https://opensky-network.org/api/states/all";
const TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token";
const hasCredentials = () => !!(process.env.OPENSKY_CLIENT_ID && process.env.OPENSKY_CLIENT_SECRET);
// A full "all aircraft" call costs 4 of OpenSky's daily credits (anonymous: about 400 a day, logged in: about
// 4,000). Planes keep moving on screen between updates, so a longer cache costs little.
const cacheMs = () => (hasCredentials() ? 120_000 : 900_000);
const MAX_SAMPLE = 120;
const MAX_SEARCH_RESULTS = 80;

let cache: { at: number; all: LiveFlight[]; sample: LiveFlight[] } | null = null;

// Column positions in an OpenSky "state vector" (see the docs above).
const I = { icao24: 0, callsign: 1, country: 2, lon: 5, lat: 6, baroAlt: 7, onGround: 8, velocity: 9, track: 10, vRate: 11 };

let token: { value: string; expiresAt: number } | null = null;

/** Authorization header for OpenSky, or nothing (anonymous) if no credentials are set or login fails. */
async function authHeaders(): Promise<Record<string, string>> {
  const id = process.env.OPENSKY_CLIENT_ID;
  const secret = process.env.OPENSKY_CLIENT_SECRET;
  if (!id || !secret) return {};
  if (token && Date.now() < token.expiresAt - 30_000) return { Authorization: `Bearer ${token.value}` };
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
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

async function fetchAll(): Promise<LiveFlight[]> {
  const res = await fetch(OPENSKY_URL, { cache: "no-store", headers: await authHeaders(), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const why = res.status === 429 ? " (daily limit reached, add OpenSky credentials)" : res.status === 401 || res.status === 403 ? " (access refused)" : "";
    throw new Error(`OpenSky responded ${res.status}${why}`);
  }
  const data = (await res.json()) as { time: number; states: unknown[][] | null };
  const fetchedAt = Date.now();

  return (data.states ?? [])
    .filter((s) => {
      const callsign = String(s[I.callsign] ?? "").trim();
      return (
        callsign.length >= 3 &&
        s[I.onGround] === false &&
        typeof s[I.lat] === "number" &&
        typeof s[I.lon] === "number" &&
        typeof s[I.baroAlt] === "number" &&
        (s[I.baroAlt] as number) > 5000 && // cruising airliners, not gliders or helicopters
        typeof s[I.velocity] === "number" &&
        (s[I.velocity] as number) > 150
      );
    })
    .map((s) => ({
      id: String(s[I.icao24]),
      callsign: String(s[I.callsign]).trim(),
      country: String(s[I.country] ?? ""),
      lat: s[I.lat] as number,
      lon: s[I.lon] as number,
      altitudeM: (s[I.baroAlt] as number | null) ?? null,
      speedMs: (s[I.velocity] as number | null) ?? null,
      track: (s[I.track] as number | null) ?? null,
      vRateMs: (s[I.vRate] as number | null) ?? null,
      fetchedAt,
    }));
}

async function getData() {
  if (cache && Date.now() - cache.at < cacheMs()) return cache;
  try {
    const all = await fetchAll();
    // An even spread across the world rather than just the first N.
    const step = Math.max(1, Math.floor(all.length / MAX_SAMPLE));
    cache = { at: Date.now(), all, sample: all.filter((_, i) => i % step === 0).slice(0, MAX_SAMPLE) };
    return cache;
  } catch (e) {
    // If OpenSky is rate limiting us, serve the last good answer rather than nothing.
    if (cache) return cache;
    throw e;
  }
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
        const haystack = `${f.callsign} ${f.country}`.toLowerCase();
        return words.every((w) => haystack.includes(w)) && matchesFilters(f, filters);
      });
      return NextResponse.json({ flights: hits.slice(0, MAX_SEARCH_RESULTS), total: hits.length, searched: data.all.length });
    }
    return NextResponse.json({ flights: data.sample, source: "opensky" });
  } catch (e) {
    return NextResponse.json({ flights: [], error: String((e as Error).message) }, { status: 502 });
  }
}

/// <reference types="node" />
/**
 * Real flight schedules and arrivals from AeroDataBox (https://rapidapi.com/aedbx-aedbx/api/aerodatabox).
 *
 * The one call we use is an airport's DEPARTURES for a time window. Per flight it gives the scheduled
 * departure and arrival, the status, and (once a flight has landed) the actual arrival times. So one call
 * both lists upcoming flights to create markets for, and settles the markets of flights that have landed.
 *
 * The free plan is small (400 units a month, and each call costs 2), so the keeper makes very few calls.
 */
import * as fs from "fs";
import * as path from "path";

export type Leg = {
  number: string; // "BA117"
  status: string; // Expected, Boarding, Departed, Canceled, Diverted, ...
  depSched: number; // scheduled departure, unix seconds (UTC)
  arrSched?: number; // scheduled arrival, unix seconds (UTC); missing for some cancelled flights
  arrRevised?: number; // best known arrival: an estimate while flying, the actual gate arrival once landed
  arrRunway?: number; // touchdown time. Its presence means the flight has landed.
  origin: string;
  destination: string;
  airline: string;
  operator: boolean; // the airline operating it, not a codeshare
  cargo: boolean;
};

const HOST = "aerodatabox.p.rapidapi.com";

/** The API key: from the environment, or from web/.env.local (handy when running locally). */
export function apiKey(): string | undefined {
  if (process.env.AERODATABOX_API_KEY) return process.env.AERODATABOX_API_KEY;
  try {
    const text = fs.readFileSync(path.join(__dirname, "../web/.env.local"), "utf8");
    const m = text.match(/^AERODATABOX_API_KEY=(.+)$/m);
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : undefined;
  } catch {
    return undefined;
  }
}

// "2026-11-30 09:50Z" -> unix seconds
const utc = (t?: { utc?: string }) => (t?.utc ? Date.parse(t.utc.replace(" ", "T")) / 1000 : undefined);

/** Airport-local wall clock time as the API wants it: "2026-11-30T09:50". */
function localTime(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  return parts.replace(" ", "T");
}

/** Departures from `origin` between two moments (at most 12 hours apart). */
export async function departures(origin: string, timeZone: string, fromMs: number, toMs: number, key: string): Promise<{ legs: Leg[]; unitsRemaining?: number }> {
  const url =
    `https://${HOST}/flights/airports/iata/${origin}/${localTime(fromMs, timeZone)}/${localTime(toMs, timeZone)}` +
    `?withLeg=true&direction=Departure&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false&withLocation=false`;
  const res = await fetch(url, { headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": HOST }, signal: AbortSignal.timeout(30_000) });
  const remaining = Number(res.headers.get("x-ratelimit-api-units-remaining"));
  if (!res.ok) throw new Error(`AeroDataBox responded ${res.status}${res.status === 429 ? " (quota used up)" : res.status === 401 || res.status === 403 ? " (check the API key and plan)" : ""}`);
  const body = (await res.json()) as { departures?: any[] };

  const legs: Leg[] = [];
  for (const f of body.departures ?? []) {
    const depSched = utc(f.departure?.scheduledTime);
    const destination = f.arrival?.airport?.iata;
    if (!f.number || depSched === undefined || !destination) continue;
    legs.push({
      number: String(f.number).replace(/\s+/g, ""),
      status: String(f.status ?? "Unknown"),
      depSched,
      arrSched: utc(f.arrival?.scheduledTime),
      arrRevised: utc(f.arrival?.revisedTime),
      arrRunway: utc(f.arrival?.runwayTime),
      origin,
      destination,
      airline: f.airline?.name ?? "",
      operator: f.codeshareStatus === "IsOperator",
      cargo: !!f.isCargo,
    });
  }
  return { legs, unitsRemaining: Number.isFinite(remaining) ? remaining : undefined };
}

// ---------- decisions (pure functions, so they are easy to test) ----------

export type Decision = { kind: "resolve"; actual: number } | { kind: "cancel"; why: string } | { kind: "wait" };

const HOUR = 3600;
const GIVE_UP_AFTER = 6 * HOUR; // no usable data this long after departure/arrival: refund everyone

/**
 * What to do with an unresolved market, given what the airport listing says about its flight (or undefined
 * if the flight isn't in the listing). The arrival we report is the revised arrival time once the flight has
 * touched down, i.e. when its runway time exists. That is the gate arrival, which is how airlines measure it.
 */
export function decide(market: { depTs: number; arrTs: number }, leg: Leg | undefined, nowSec: number): Decision {
  if (leg) {
    if (leg.status === "Canceled") return { kind: "cancel", why: "flight cancelled" };
    if (leg.status === "Diverted") return { kind: "cancel", why: "flight diverted" };
    if (leg.arrRunway !== undefined) {
      let actual = leg.arrRevised ?? leg.arrRunway;
      if (actual <= market.depTs) actual = leg.arrRunway; // guard against odd data
      if (actual <= market.depTs || actual > nowSec - 5) return { kind: "wait" }; // not plausible yet
      return { kind: "resolve", actual };
    }
    if (nowSec > market.arrTs + GIVE_UP_AFTER) return { kind: "cancel", why: "no arrival data" };
    return { kind: "wait" };
  }
  if (nowSec > market.depTs + GIVE_UP_AFTER) return { kind: "cancel", why: "flight not found" };
  return { kind: "wait" };
}

const BOOKABLE = new Set(["Expected", "CheckIn", "Boarding", "GateClosed", "Delayed"]);

/** Pick flights worth creating markets for: real, operated, short enough to settle within hours, spread out. */
export function pickFlights(legs: Leg[], opts: { nowSec: number; want: number; knownAirport: (iata: string) => boolean; exclude: Set<string> }): Leg[] {
  const ok = legs
    .filter((l) => l.operator && !l.cargo && BOOKABLE.has(l.status) && l.arrSched !== undefined)
    .filter((l) => l.number.length <= 12 && opts.knownAirport(l.destination))
    .filter((l) => {
      const minutes = (l.arrSched! - l.depSched) / 60;
      return minutes >= 45 && minutes <= 240;
    })
    .filter((l) => l.depSched >= opts.nowSec + 40 * 60 && l.depSched <= opts.nowSec + 10 * HOUR)
    .filter((l) => !opts.exclude.has(`${l.number}@${l.depSched}`))
    .sort((a, b) => a.depSched - b.depSched);

  // Prefer a variety of destinations, and keep departures at least 30 minutes apart.
  const picked: Leg[] = [];
  const destinations = new Set<string>();
  for (const pass of [0, 1]) {
    for (const l of ok) {
      if (picked.length >= opts.want) break;
      if (picked.includes(l)) continue;
      if (pass === 0 && destinations.has(l.destination)) continue;
      if (picked.some((p) => Math.abs(p.depSched - l.depSched) < 30 * 60)) continue;
      picked.push(l);
      destinations.add(l.destination);
    }
  }
  return picked.sort((a, b) => a.depSched - b.depSched);
}

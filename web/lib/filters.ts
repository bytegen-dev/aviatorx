import type { LiveFlight } from "@/lib/types";

/**
 * Filter chips for live traffic. Each chip is a yes/no question about one aircraft.
 *
 * How they combine: chips in the SAME group are alternatives (Climbing OR Descending),
 * chips in DIFFERENT groups all have to hold (Climbing AND Eastbound AND Fast).
 *
 * This file is shared: the API route uses it to filter all ~3,500 aircraft on the server,
 * and the list uses it again on screen, so both always agree.
 */

export type FilterKey =
  | "climbing" | "cruising" | "descending"
  | "north" | "east" | "south" | "west"
  | "fast"
  | "short-hop" | "long-haul"
  | "americas" | "europe-africa" | "asia-pacific";

export const FILTER_GROUPS: { id: string; title: string; keys: FilterKey[] }[] = [
  { id: "doing", title: "What it’s doing", keys: ["climbing", "cruising", "descending"] },
  { id: "way", title: "Which way", keys: ["north", "east", "south", "west"] },
  { id: "speed", title: "How fast", keys: ["fast"] },
  { id: "trip", title: "Trip length", keys: ["short-hop", "long-haul"] },
  { id: "where", title: "Where", keys: ["americas", "europe-africa", "asia-pacific"] },
];

export const FILTER_LABELS: Record<FilterKey, string> = {
  climbing: "Climbing",
  cruising: "Level flight",
  descending: "Descending",
  north: "Northbound",
  east: "Eastbound",
  south: "Southbound",
  west: "Westbound",
  fast: "Fast · 900+ km/h",
  "short-hop": "Short hop · under 1,500 km",
  "long-haul": "Long-haul · 4,000+ km",
  americas: "Americas",
  "europe-africa": "Europe & Africa",
  "asia-pacific": "Asia & Pacific",
};

const ALL = new Set<string>(FILTER_GROUPS.flatMap((g) => g.keys));
export const isFilterKey = (k: string): k is FilterKey => ALL.has(k);

/** Trip length needs the route, which OpenSky doesn't give us, so only the browser can check these. */
export const TRIP_KEYS: FilterKey[] = ["short-hop", "long-haul"];
export const withoutTripKeys = (keys: readonly FilterKey[]) => keys.filter((k) => !TRIP_KEYS.includes(k));

const CLIMB_MS = 2.5; // about 500 ft/min

// Compass quarters: north = 315 to 45 degrees, and so on.
const heading = (f: LiveFlight, from: number, to: number) => {
  if (f.track == null) return false;
  const t = ((f.track % 360) + 360) % 360;
  return from <= to ? t >= from && t < to : t >= from || t < to;
};

const TESTS: Record<FilterKey, (f: LiveFlight, tripKm: number | null) => boolean> = {
  climbing: (f) => (f.vRateMs ?? 0) > CLIMB_MS,
  descending: (f) => (f.vRateMs ?? 0) < -CLIMB_MS,
  cruising: (f) => Math.abs(f.vRateMs ?? 0) <= CLIMB_MS,
  north: (f) => heading(f, 315, 45),
  east: (f) => heading(f, 45, 135),
  south: (f) => heading(f, 135, 225),
  west: (f) => heading(f, 225, 315),
  fast: (f) => (f.speedMs ?? 0) * 3.6 >= 900,
  "short-hop": (_, km) => km != null && km < 1500,
  "long-haul": (_, km) => km != null && km >= 4000,
  americas: (f) => f.lon < -30,
  "europe-africa": (f) => f.lon >= -30 && f.lon < 60,
  "asia-pacific": (f) => f.lon >= 60,
};

/** `tripKm` is the route length if known (null if not). */
export function matchesFilters(f: LiveFlight, selected: readonly FilterKey[], tripKm: number | null = null): boolean {
  for (const group of FILTER_GROUPS) {
    const picked = group.keys.filter((k) => selected.includes(k));
    if (picked.length > 0 && !picked.some((k) => TESTS[k](f, tripKm))) return false;
  }
  return true;
}

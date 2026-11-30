import type { LiveFlight } from "@/lib/types";

/** Where a live flight is coming from and going to (looked up from adsbdb). */
export type Place = { iata: string; city: string; country: string; name: string; lat: number; lon: number };
export type RouteInfo = { airline: string | null; origin: Place | null; destination: Place | null };

/** callsign -> route. `null` = looked up, nothing found. Missing key = not looked up yet. */
export type RouteMap = Record<string, RouteInfo | null>;

/** Great-circle distance in km. */
function km(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/**
 * adsbdb maps a callsign to its usual route, but airlines reuse callsigns for different legs.
 * So we only trust a route if the plane is plausibly on it: its distance to the origin plus its
 * distance to the destination can't be much longer than the route itself.
 */
export function usableRoute(route: RouteInfo | null | undefined, f: LiveFlight): RouteInfo | null {
  if (!route?.origin || !route.destination) return null;
  const { origin: o, destination: d } = route;
  const direct = km(o.lat, o.lon, d.lat, d.lon);
  const viaPlane = km(o.lat, o.lon, f.lat, f.lon) + km(f.lat, f.lon, d.lat, d.lon);
  return viaPlane <= direct * 1.25 + 200 ? route : null;
}

/** Length of a route in km, or null if either end is unknown. */
export function routeKm(route: RouteInfo | null | undefined): number | null {
  if (!route?.origin || !route.destination) return null;
  return km(route.origin.lat, route.origin.lon, route.destination.lat, route.destination.lon);
}

/** ["PHL", "CLT"] (origin, destination), or null when we don't have a trustworthy route. */
export function routeCodes(route: RouteInfo | null | undefined, f: LiveFlight): [string, string] | null {
  const r = usableRoute(route, f);
  return r ? [r.origin!.iata, r.destination!.iata] : null;
}

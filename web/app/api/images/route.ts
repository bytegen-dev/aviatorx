import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/images?kind=aircraft&hex=407a05                    a photo of an aircraft
 * GET /api/images?kind=airport&name=Heathrow%20Airport&iata=LHR   a photo of an airport
 *
 * Returns { image: { src, caption, credit, href } | null }. Never throws at the browser:
 * if nothing is found, image is null and the UI shows a placeholder.
 *
 * Where the pictures come from (all free):
 *  - Airport photos: Wikipedia's lead image for the airport's article.
 *  - Aircraft photos:
 *      1. adsbdb.com tells us the aircraft's manufacturer, type and registration (no key).
 *      2. If PLANESPOTTERS_CONTACT is set (see .env.example), we ask Planespotters for a photo of
 *         this exact airframe. Planespotters requires a contact URL or email in the request, which is
 *         YOURS to provide, so it is off by default.
 *      3. Otherwise we show Wikipedia's photo of that aircraft *type* (e.g. "Airbus A320"),
 *         marked as a representative photo, not this exact plane.
 */

export const dynamic = "force-dynamic";

type Image = { src: string; caption: string; credit: string; href: string };
type Cached = { at: number; image: Image | null };

const cache = new Map<string, Cached>();
const TTL_MS = 24 * 3600_000;
const UA = "AviatorX/0.1 (open-source demo)"; // generic on purpose: no personal details go to third parties

const json = (image: Image | null) => NextResponse.json({ image });

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...headers }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  return res.ok ? res.json() : null;
}

/** Lead image of the best-matching Wikipedia article. */
async function wikipediaImage(query: string): Promise<{ src: string; title: string; href: string } | null> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "3",
    prop: "pageimages|info",
    inprop: "url",
    piprop: "thumbnail",
    pithumbsize: "800",
    format: "json",
  });
  const body = await getJson(`https://en.wikipedia.org/w/api.php?${params}`);
  const pages = Object.values<any>(body?.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  const hit = pages.find((p) => p.thumbnail?.source);
  return hit ? { src: hit.thumbnail.source, title: hit.title, href: hit.fullurl } : null;
}

async function airportImage(name: string, iata: string): Promise<Image | null> {
  const hit = (await wikipediaImage(name)) ?? (iata ? await wikipediaImage(`${iata} airport`) : null);
  return hit ? { src: hit.src, caption: name, credit: "Wikipedia", href: hit.href } : null;
}

async function aircraftImage(hex: string): Promise<Image | null> {
  // 1. What kind of aircraft is it? (adsbdb, keyless)
  const info = (await getJson(`https://api.adsbdb.com/v0/aircraft/${hex}`))?.response?.aircraft;
  const type: string = info?.type ?? "";
  const maker: string = info?.manufacturer ?? "";
  const reg: string = info?.registration ?? "";
  const caption = [maker, type].filter(Boolean).join(" ") + (reg ? ` · ${reg}` : "");

  // 2. Optional: a photo of this exact airframe, if the project owner has opted in.
  const contact = process.env.PLANESPOTTERS_CONTACT;
  if (contact) {
    const ps = await getJson(`https://api.planespotters.net/pub/photos/hex/${hex}`, { "User-Agent": `AviatorX/0.1 (${contact})` });
    const photo = ps?.photos?.[0];
    if (photo?.thumbnail_large?.src) {
      return {
        src: photo.thumbnail_large.src,
        caption: caption || "Aircraft",
        credit: `Planespotters.net${photo.photographer ? ` · ${photo.photographer}` : ""}`,
        href: photo.link ?? "https://www.planespotters.net",
      };
    }
  }

  // 3. Fall back to a representative photo of the aircraft type.
  if (!maker || !type) return null;
  const query = typeSearchQuery(maker, type);
  const hit = await wikipediaImage(query);
  return hit ? { src: hit.src, caption: caption || query, credit: "Representative photo · Wikipedia", href: hit.href } : null;
}

/**
 * Turns an aircraft type into a Wikipedia search that lands on the right generation, so a 737 MAX
 * doesn't get a photo of a 1970s 737. Examples: "737-8 MAX" -> "Boeing 737 MAX",
 * "737NG 7H4/W" -> "Boeing 737 Next Generation", "A320-251N" -> "Airbus A320neo family", "A350-941" -> "Airbus A350".
 */
function typeSearchQuery(maker: string, type: string): string {
  const t = type.toUpperCase();
  const family = t.split(/[\s-]/)[0]; // "A320-251N" -> "A320", "737NG" -> "737NG"
  if (/MAX/.test(t)) return `${maker} ${family} MAX`;
  if (/^737NG|^737-?[6-9]00/.test(t)) return `${maker} 737 Next Generation`;
  if (/^A3(18|19|20|21)$/.test(family) && /\d{3}N/.test(t)) return `${maker} ${family}neo family`;
  return `${maker} ${family.replace(/NG$/, "")}`;
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const kind = p.get("kind");

  let key: string;
  let run: () => Promise<Image | null>;

  if (kind === "aircraft") {
    const hex = (p.get("hex") ?? "").toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) return NextResponse.json({ error: "invalid hex" }, { status: 400 });
    key = `aircraft:${hex}`;
    run = () => aircraftImage(hex);
  } else if (kind === "airport") {
    const name = (p.get("name") ?? "").trim().slice(0, 100);
    const iata = (p.get("iata") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    if (!name) return NextResponse.json({ error: "missing name" }, { status: 400 });
    key = `airport:${iata}:${name}`;
    run = () => airportImage(name, iata);
  } else {
    return NextResponse.json({ error: "kind must be aircraft or airport" }, { status: 400 });
  }

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return json(hit.image);

  try {
    const image = await run();
    cache.set(key, { at: Date.now(), image });
    return json(image);
  } catch {
    return json(null); // upstream hiccup: show the placeholder, and try again next time
  }
}

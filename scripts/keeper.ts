/**
 * Keeper: keeps the markets going. It creates markets, and it settles them when flights land.
 *
 * TWO MODES
 *   Real flights (the default when AERODATABOX_API_KEY is set): lists real upcoming flights from
 *     AeroDataBox and creates a market for each. After a flight lands it reports the real arrival time
 *     (the program then decides LATE or ON TIME), and if a flight is cancelled or diverted, or there
 *     is no data for hours, it cancels the market so everyone is refunded.
 *   Demo flights (no key, or --demo / --fast): fictional "AX" flights with a SIMULATED arrival (the
 *     scheduled time plus a fixed per-flight offset). Needs no external service.
 *
 * Usage (devnet or a local chain only):
 *
 *   ANCHOR_PROVIDER_URL=https://api.devnet.solana.com ANCHOR_WALLET=<keeper-keypair.json> \
 *     yarn keeper              one pass
 *     yarn keeper --watch      keep running, one pass a minute (real flights: one API call at most every 30 min)
 *     yarn keeper --dry-run    do the AeroDataBox lookup but send no transactions, just print what it would do
 *     yarn keeper --demo       demo flights only, even if a key is set
 *     yarn keeper --fast       demo flights, whole lifecycle in about 4 minutes
 *
 * The wallet becomes the *market authority*: it creates the markets and is the only one who can resolve
 * or cancel them. Use a throwaway devnet keypair, never a wallet that holds real funds. Point the web app
 * at it with NEXT_PUBLIC_MARKET_AUTHORITY=<that wallet's public key>.
 *
 * AeroDataBox's free plan is small (400 units a month, 2 per call), so real mode makes as few calls as
 * it can: one per pass at most, and none when there is nothing to settle and enough flights are open.
 * Settings: AERODATABOX_API_KEY (or web/.env.local), KEEPER_ORIGINS (default "LHR", airports to list
 * flights from, see TIMEZONES below).
 */
import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import * as fs from "fs";
import * as path from "path";
import { airport } from "../web/lib/airports";
import { apiKey, decide, departures, pickFlights, Leg } from "./aerodatabox";

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"; // refuse to run here

const FAST = process.argv.includes("--fast") || process.env.KEEPER_FAST === "1";
const WATCH = process.argv.includes("--watch");
const DRY = process.argv.includes("--dry-run");
const KEY = apiKey();
const REAL = !!KEY && !FAST && !process.argv.includes("--demo");

// ---- demo mode ----
const TARGET_OPEN = FAST ? 4 : 6; // keep at least this many demo flights open for betting
const FIRST_DEPARTURE_MIN = FAST ? 1 : 5; // earliest departure for a newly created demo flight
const GAP_MIN = FAST ? [1, 2] : [20, 40]; // spacing between demo departures (min, max minutes)
const DELAY_MIN = FAST ? [-1, 2] : [-25, 35]; // simulated arrival vs schedule (early .. late), minutes
const SAFETY_SEC = 5; // don't resolve until the arrival is this far in the past (clock skew)

// [origin, destination, flight time in minutes] for demo flights. Airports must exist in web/lib/airports.ts.
const ROUTES: [string, string, number][] = [
  ["JFK", "LHR", 420], ["DXB", "SIN", 460], ["LAX", "HND", 700], ["CDG", "JFK", 500], ["SYD", "LAX", 810],
  ["LOS", "LHR", 400], ["SFO", "FRA", 650], ["GRU", "JNB", 600], ["DEL", "DXB", 220], ["FRA", "JFK", 520],
];

// ---- real mode ----
const ORIGINS = (process.env.KEEPER_ORIGINS ?? "LHR").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
const TIMEZONES: Record<string, string> = {
  LHR: "Europe/London", LGW: "Europe/London", MAN: "Europe/London", EDI: "Europe/London", DUB: "Europe/Dublin",
  CDG: "Europe/Paris", AMS: "Europe/Amsterdam", FRA: "Europe/Berlin", MUC: "Europe/Berlin", ZRH: "Europe/Zurich",
  MAD: "Europe/Madrid", BCN: "Europe/Madrid", FCO: "Europe/Rome", BRU: "Europe/Brussels",
};
const TARGET_REAL = 4; // create real markets until this many have not yet departed
const MIN_OPEN_REAL = 2; // ...but only look for more when fewer than this are open
const RESERVE_UNITS = 30; // never spend the last units of the monthly AeroDataBox quota
const MIN_INTERVAL_MS = 30 * 60_000; // in --watch mode, at most one AeroDataBox call this often
let lastCallAt = 0;
let unitsRemaining: number | undefined;

const isDemo = (flight: string) => /^AX\d{3}$/.test(flight);
const between = ([lo, hi]: number[]) => lo + Math.floor(Math.random() * (hi - lo + 1));
const now = () => Math.floor(Date.now() / 1000);
const log = (msg: string) => console.log(`${new Date().toLocaleTimeString()}  ${msg}`);
const firstLine = (e: any) => String(e?.message ?? e).split("\n")[0];
type Row = { publicKey: anchor.web3.PublicKey; account: any };

/** Sends a transaction, or just says what it would send in --dry-run. */
async function send(what: string, tx: () => Promise<unknown>): Promise<boolean> {
  if (DRY) {
    log(`[dry run] would ${what}`);
    return true;
  }
  try {
    await tx();
    return true;
  } catch (e) {
    log(`could not ${what}: ${firstLine(e)}`);
    return false;
  }
}

// ---------- demo flights ----------

async function resolveDemo(program: any, authority: anchor.web3.PublicKey, markets: Row[]) {
  let resolved = 0;
  for (const { publicKey, account: m } of markets) {
    if (m.resolved || !isDemo(m.flight)) continue;
    const dep = m.depTs.toNumber();
    const arr = m.arrTs.toNumber();
    // Deterministic per market: the same flight always lands the same amount early or late.
    const range = DELAY_MIN[1] - DELAY_MIN[0] + 1;
    const delayMin = DELAY_MIN[0] + m.marketId.mod(new BN(range)).toNumber();
    const actual = Math.max(dep + 60, arr + delayMin * 60);
    if (now() < actual + SAFETY_SEC) continue;
    const ok = await send(`resolve ${m.flight} (simulated)`, () => program.methods.resolve(new BN(actual)).accounts({ market: publicKey, authority } as any).rpc());
    if (ok) {
      resolved++;
      log(`resolved ${m.flight} ${m.origin}-${m.destination}: simulated ${delayMin >= 0 ? `${delayMin}m late` : `${-delayMin}m early`}  ${delayMin > 0 ? "LATE" : "ON TIME"}`);
    }
  }
  return resolved;
}

async function createDemo(program: any, authority: anchor.web3.PublicKey, markets: Row[]) {
  const demo = markets.filter(({ account: m }) => isDemo(m.flight));
  const open = demo.filter(({ account: m }) => !m.resolved && m.depTs.toNumber() > now() + 30);
  const usedCodes = new Set(demo.filter(({ account: m }) => !m.resolved).map(({ account: m }) => m.flight as string));
  let cursor = Math.max(now() + FIRST_DEPARTURE_MIN * 60, ...open.map(({ account: m }) => m.depTs.toNumber() + between(GAP_MIN) * 60));
  let created = 0;
  while (open.length + created < TARGET_OPEN) {
    const n = demo.length + created; // 0, 1, 2, ... so codes and routes go in order
    const [from, to, minutes] = ROUTES[n % ROUTES.length];
    let code = "";
    for (let k = 0; k < 900 && !code; k++) {
      const candidate = `AX${100 + ((n + k) % 900)}`;
      if (!usedCodes.has(candidate)) code = candidate;
    }
    usedCodes.add(code);
    const dep = cursor;
    const arr = dep + (FAST ? between([3, 5]) : minutes) * 60;
    const ok = await send(`create ${code} ${from}-${to}`, () => program.methods.createMarket(new BN(Date.now() + n), code, from, to, new BN(dep), new BN(arr)).accounts({ authority } as any).rpc());
    if (!ok) break;
    created++;
    log(`${DRY ? "would create" : "created"} ${code} ${from}-${to} (demo), departs ${new Date(dep * 1000).toLocaleTimeString()}`);
    cursor += between(GAP_MIN) * 60;
  }
  return created;
}

// ---------- real flights ----------

async function realPass(program: any, authority: anchor.web3.PublicKey, markets: Row[]) {
  const counts = { resolved: 0, cancelled: 0, created: 0 };
  const nowS = now();
  const real = markets.filter(({ account: m }) => !isDemo(m.flight));
  const pending = real.filter(({ account: m }) => !m.resolved);
  const departedPending = pending.filter(({ account: m }) => m.depTs.toNumber() <= nowS);
  const upcoming = pending.filter(({ account: m }) => m.depTs.toNumber() > nowS + 30);
  const needRefill = upcoming.length < MIN_OPEN_REAL;

  if (departedPending.length === 0 && !needRefill) {
    log(`real flights: ${upcoming.length} open for betting, nothing to settle, no lookup needed`);
    return counts;
  }
  if (unitsRemaining !== undefined && unitsRemaining < RESERVE_UNITS) {
    log(`real flights: only ${unitsRemaining} AeroDataBox units left this month, skipping lookups to keep the reserve`);
    return counts;
  }
  if (Date.now() - lastCallAt < MIN_INTERVAL_MS) return counts;

  // One listing per origin airport we need: where pending flights left from, plus the airport we create from.
  const origins = new Set<string>(departedPending.map(({ account: m }) => m.origin as string));
  if (needRefill && ORIGINS[0]) origins.add(ORIGINS[0]);
  const listings = new Map<string, Leg[]>();
  for (const origin of origins) {
    const tz = TIMEZONES[origin];
    if (!tz) {
      log(`no time zone known for ${origin} (add it to TIMEZONES in scripts/keeper.ts), skipping it`);
      continue;
    }
    try {
      const { legs, unitsRemaining: left } = await departures(origin, tz, Date.now() - 6 * 3600_000, Date.now() + 5.9 * 3600_000, KEY!);
      listings.set(origin, legs);
      lastCallAt = Date.now();
      if (left !== undefined) unitsRemaining = left;
      log(`AeroDataBox: ${legs.length} departures from ${origin}${left !== undefined ? `, ${left} units left this month` : ""}`);
    } catch (e) {
      log(`AeroDataBox lookup for ${origin} failed: ${firstLine(e)}`);
    }
  }

  // Settle flights that have departed.
  for (const { publicKey, account: m } of departedPending) {
    const legs = listings.get(m.origin);
    if (!legs) continue; // lookup failed or no time zone: try again next pass
    const depTs = m.depTs.toNumber();
    const arrTs = m.arrTs.toNumber();
    const leg = legs.find((l) => l.number === m.flight && Math.abs(l.depSched - depTs) <= 300);
    const d = decide({ depTs, arrTs }, leg, nowS);
    if (d.kind === "resolve") {
      const mins = Math.round((d.actual - arrTs) / 60);
      const ok = await send(`resolve ${m.flight}`, () => program.methods.resolve(new BN(d.actual)).accounts({ market: publicKey, authority } as any).rpc());
      if (ok) {
        counts.resolved++;
        log(`resolved ${m.flight} ${m.origin}-${m.destination}: landed ${mins === 0 ? "on schedule" : mins > 0 ? `${mins}m late` : `${-mins}m early`}  ${d.actual > arrTs ? "LATE" : "ON TIME"}`);
      }
    } else if (d.kind === "cancel") {
      const ok = await send(`cancel ${m.flight} (${d.why})`, () => program.methods.cancelMarket().accounts({ market: publicKey, authority } as any).rpc());
      if (ok) {
        counts.cancelled++;
        log(`cancelled ${m.flight} ${m.origin}-${m.destination}: ${d.why}. Everyone can claim a refund.`);
      }
    }
  }

  // Create markets for real upcoming flights.
  const legs = needRefill ? listings.get(ORIGINS[0]) : undefined;
  if (legs) {
    const exclude = new Set(real.map(({ account: m }) => `${m.flight}@${m.depTs.toNumber()}`));
    const picks = pickFlights(legs, { nowSec: nowS, want: TARGET_REAL - upcoming.length, knownAirport: (c) => !!airport(c), exclude });
    if (picks.length === 0) log("no suitable upcoming flights found in the listing");
    for (const [i, l] of picks.entries()) {
      const ok = await send(`create ${l.number} ${l.origin}-${l.destination}`, () =>
        program.methods.createMarket(new BN(Date.now() + i), l.number, l.origin, l.destination, new BN(l.depSched), new BN(l.arrSched!)).accounts({ authority } as any).rpc());
      if (ok) {
        counts.created++;
        log(`${DRY ? "would create" : "created"} ${l.number} ${l.origin}-${l.destination} (${l.airline}), departs ${new Date(l.depSched * 1000).toLocaleTimeString()}`);
      }
    }
  }
  return counts;
}

// ---------- one pass ----------

async function pass(program: any, authority: anchor.web3.PublicKey) {
  // Only this keeper's own markets.
  const markets: Row[] = await (program.account as any).market.all([{ memcmp: { offset: 8, bytes: authority.toBase58() } }]);

  const demoResolved = await resolveDemo(program, authority, markets);
  const real = REAL ? await realPass(program, authority, markets) : { resolved: 0, cancelled: 0, created: 0 };
  const demoCreated = REAL ? 0 : await createDemo(program, authority, markets);

  const resolved = demoResolved + real.resolved;
  const created = demoCreated + real.created;
  log(`pass done: ${resolved} resolved, ${real.cancelled} cancelled, ${created} created, ${markets.length + created} markets in total`);
}

(async () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  // The IDL (the program's interface) is committed with the web app, so no `anchor build` is needed to run the keeper.
  const idl = JSON.parse(fs.readFileSync(path.join(__dirname, "../web/lib/aviatorx.json"), "utf8"));
  const program = new Program(idl, provider);
  const authority = provider.wallet.publicKey;

  // Safety: this is a demo tool. Never run it against mainnet.
  const genesis = await provider.connection.getGenesisHash();
  if (genesis === MAINNET_GENESIS) {
    console.error("Refusing to run on mainnet. The keeper is for devnet and local chains only.");
    process.exit(1);
  }

  const balance = await provider.connection.getBalance(authority);
  log(`keeper wallet ${authority.toBase58()}  balance ${(balance / 1e9).toFixed(3)} SOL  mode: ${REAL ? `real flights from ${ORIGINS.join(", ")}` : FAST ? "demo flights, fast" : "demo flights"}${DRY ? "  [dry run]" : ""}`);
  if (balance < 0.05e9) log("warning: balance is low, creating markets needs a little SOL for rent");

  await pass(program, authority);
  if (!WATCH) return;
  log("watching, one pass a minute (Ctrl+C to stop)");
  for (;;) {
    await new Promise((r) => setTimeout(r, 60_000));
    try {
      await pass(program, authority);
    } catch (e) {
      log(`pass failed, will retry: ${firstLine(e)}`);
    }
  }
})();

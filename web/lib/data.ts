"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnchorProvider, Program, type Idl } from "@coral-xyz/anchor";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { Keypair, PublicKey } from "@solana/web3.js";
import idl from "@/lib/aviatorx.json";
import { withoutTripKeys, type FilterKey } from "@/lib/filters";
import type { RouteMap } from "@/lib/route";
import type { LiveFlight, MarketRow, MarketView, PositionView } from "@/lib/types";

/** Optional: only show markets created by this wallet (the "market authority"). */
const AUTHORITY = process.env.NEXT_PUBLIC_MARKET_AUTHORITY;

// A throwaway wallet that can read but never sign. It lets anyone browse markets
// without connecting a wallet.
const readOnlyWallet = {
  publicKey: Keypair.generate().publicKey,
  signTransaction: async () => {
    throw new Error("Connect a wallet first");
  },
  signAllTransactions: async () => {
    throw new Error("Connect a wallet first");
  },
};

export function useProgram() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  const program = useMemo(() => {
    const provider = new AnchorProvider(connection, (wallet ?? readOnlyWallet) as any, { commitment: "confirmed" });
    return new Program(idl as Idl, provider);
  }, [connection, wallet]);
  return { program, wallet };
}

export const positionPda = (program: Program, market: PublicKey, user: PublicKey) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("position"), market.toBuffer(), user.toBuffer()],
    program.programId
  )[0];

/** Reads all markets from chain (no wallet needed) plus the connected user's positions. */
export function useMarkets() {
  const { program, wallet } = useProgram();
  const [rows, setRows] = useState<MarketRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const user = wallet?.publicKey ?? null;

  const reload = useCallback(async () => {
    try {
      const ac = program.account as any;
      const filters = AUTHORITY ? [{ memcmp: { offset: 8, bytes: AUTHORITY } }] : [];
      const all: { publicKey: PublicKey; account: any }[] = await ac.market.all(filters);
      const out: MarketRow[] = await Promise.all(
        all.map(async ({ publicKey, account: a }) => {
          const market: MarketView = {
            key: publicKey,
            authority: a.authority,
            flight: a.flight,
            origin: a.origin,
            destination: a.destination,
            depTs: a.depTs.toNumber(),
            arrTs: a.arrTs.toNumber(),
            latePool: a.latePool.toNumber(),
            ontimePool: a.ontimePool.toNumber(),
            resolved: a.resolved,
            outcomeLate: a.outcomeLate,
            actualArrTs: a.actualArrTs.toNumber(),
          };
          let position: PositionView | null = null;
          if (user) {
            const p = await ac.position.fetchNullable(positionPda(program, publicKey, user));
            if (p) position = { lateStake: p.lateStake.toNumber(), ontimeStake: p.ontimeStake.toNumber(), claimed: p.claimed };
          }
          return { market, position };
        })
      );
      out.sort((a, b) => a.market.depTs - b.market.depTs);
      setRows(out);
      setError(null);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setLoaded(true);
    }
  }, [program, user]);

  useEffect(() => {
    reload();
    const t = setInterval(reload, 20_000);
    return () => clearInterval(t);
  }, [reload]);

  return { program, wallet, rows, error, loaded, reload };
}

/** Real aircraft from /api/flights, refreshed every minute. */
export function useLiveFlights() {
  const [flights, setFlights] = useState<LiveFlight[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/flights");
        const body = await res.json();
        if (!alive) return;
        setFlights(body.flights ?? []);
        setError(res.ok ? null : body.error ?? "Could not load live flights");
      } catch (e: any) {
        if (alive) setError(String(e?.message ?? e));
      } finally {
        if (alive) setLoaded(true);
      }
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return { flights, error, loaded };
}

/**
 * Searches ALL aircraft currently in the air (not just the ones drawn on the globe).
 * The server does the searching; we wait a moment after typing stops before asking.
 */
export function useFlightSearch(query: string, filters: FilterKey[]) {
  const [results, setResults] = useState<LiveFlight[]>([]);
  const [searching, setSearching] = useState(false);
  // Trip-length chips need a route, so only the other chips are worth asking the server about.
  const serverFilters = withoutTripKeys(filters).join(",");

  useEffect(() => {
    const q = query.trim().length >= 2 ? query.trim() : "";
    if (!q && !serverFilters) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/flights?q=${encodeURIComponent(q)}&f=${serverFilters}`);
        const body = await res.json();
        if (alive) setResults(body.flights ?? []);
      } catch {
        if (alive) setResults([]);
      } finally {
        if (alive) setSearching(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, serverFilters]);

  return { results, searching };
}

/**
 * Looks up the route (origin and destination) for every live flight, in small batches,
 * and remembers the answers. Flights show up on the globe immediately; routes fill in a moment later.
 */
export function useRoutes(flights: LiveFlight[]) {
  const [routes, setRoutes] = useState<RouteMap>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    const todo = [...new Set(flights.map((f) => f.callsign))].filter((c) => !asked.current.has(c));
    if (todo.length === 0) return;
    todo.forEach((c) => asked.current.add(c));
    (async () => {
      for (let i = 0; i < todo.length; i += 30) {
        const chunk = todo.slice(i, i + 30);
        try {
          const res = await fetch(`/api/route-info?callsigns=${chunk.join(",")}`);
          const body = await res.json();
          setRoutes((prev) => ({ ...prev, ...(body.routes ?? {}) }));
        } catch {
          chunk.forEach((c) => asked.current.delete(c)); // try again on the next refresh
        }
      }
    })();
  }, [flights]);

  return routes;
}

/** A photo from /api/images, with where it came from. */
export type PhotoImage = { src: string; caption: string; credit: string; href: string };

// Photos don't change, so each lookup is remembered for the whole visit (going back and forth is instant).
const imageCache = new Map<string, PhotoImage | null>();

export const aircraftPhotoQuery = (hex: string) => `kind=aircraft&hex=${encodeURIComponent(hex)}`;
export const airportPhotoQuery = (name: string, iata: string) =>
  `kind=airport&name=${encodeURIComponent(name)}&iata=${encodeURIComponent(iata)}`;

/**
 * Loads one photo. Pass a query from aircraftPhotoQuery / airportPhotoQuery, or null to wait.
 * Returns undefined while loading, null if there's no photo, or the photo.
 */
export function useImage(query: string | null): PhotoImage | null | undefined {
  const [, rerender] = useState(0);

  useEffect(() => {
    if (!query || imageCache.has(query)) return;
    let alive = true;
    fetch(`/api/images?${query}`)
      .then((r) => r.json())
      .then((b) => imageCache.set(query, b.image ?? null))
      .catch(() => imageCache.set(query, null))
      .finally(() => alive && rerender((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [query]);

  return query && imageCache.has(query) ? imageCache.get(query) : undefined;
}

/** Seconds since epoch, ticking once a second. */
export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

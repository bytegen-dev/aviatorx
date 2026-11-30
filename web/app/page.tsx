"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useState } from "react";
import { BN } from "@coral-xyz/anchor";
import { LuChevronUp } from "react-icons/lu";
import { positionPda, useFlightSearch, useLiveFlights, useMarkets, useNow, useRoutes } from "@/lib/data";
import { useDock } from "@/lib/useDock";
import { clock, feet, kmh, relative, sol } from "@/lib/format";
import type { FilterKey } from "@/lib/filters";
import { usableRoute } from "@/lib/route";
import { phaseOf, preferReal, type LiveFlight, type MarketRow } from "@/lib/types";
import WalletButton from "@/components/WalletButton";
import Disclaimer from "@/components/Disclaimer";
import FlightList from "@/components/FlightList";
import HoverCard, { type HoverInfo } from "@/components/HoverCard";
import LiveDetail from "@/components/LiveDetail";
import Logo from "@/components/Logo";
import MarketDetail from "@/components/MarketDetail";
import RouteCodes from "@/components/RouteCodes";
import { Skeleton } from "@/components/Skeleton";
import SocialLinks from "@/components/SocialLinks";
import Stars from "@/components/Stars";

// The globe uses WebGL, so it only renders in the browser.
const Globe = dynamic(() => import("@/components/Globe"), {
  ssr: false,
  loading: () => <div className="globe-skeleton skeleton" aria-label="Loading globe" role="status" />,
});

const LAMPORTS = 1_000_000_000;

export default function Home() {
  const now = useNow();
  const dock = useDock(); // sidebar resizing: drag the left edge (desktop) or the top edge (mobile)
  const { program, wallet, rows, error: chainError, loaded: chainLoaded, reload } = useMarkets();
  const { flights: sample, error: liveError, loaded: liveLoaded } = useLiveFlights();

  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<FilterKey[]>([]);
  const search = useFlightSearch(query, filters);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState<LiveFlight | null>(null); // keeps a selected plane around after the search is cleared
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  // Everything we draw and list: the globe sample, plus search results, plus the selected plane.
  const flights = useMemo(() => {
    const byId = new Map<string, LiveFlight>();
    for (const f of [...sample, ...search.results, ...(pinned ? [pinned] : [])]) if (!byId.has(f.id)) byId.set(f.id, f);
    return [...byId.values()];
  }, [sample, search.results, pinned]);
  const routes = useRoutes(flights);

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      setPinned(id?.startsWith("live:") ? flights.find((f) => `live:${f.id}` === id) ?? null : null);
    },
    [flights]
  );

  const markets = useMemo(() => preferReal(rows.map((r) => r.market)), [rows]); // the globe shows real flights when there are any
  const rowById = useCallback((id: string) => rows.find((r) => `market:${r.market.key.toBase58()}` === id), [rows]);
  const liveById = useCallback((id: string) => flights.find((f) => `live:${f.id}` === id), [flights]);

  const selectedRow = selectedId?.startsWith("market:") ? rowById(selectedId) : undefined;
  const selectedLive = selectedId?.startsWith("live:") ? liveById(selectedId) : undefined;

  // What the hover card shows for whichever plane the mouse is over.
  const hoverInfo = useMemo<HoverInfo | null>(() => {
    if (!hoveredId) return null;
    const r = hoveredId.startsWith("market:") ? rowById(hoveredId) : undefined;
    if (r) {
      const m = r.market;
      const phase = phaseOf(m, now);
      return {
        title: m.flight,
        tag: phase === "open" ? "Betting open" : phase === "cancelled" ? "Cancelled" : phase === "resolved" ? "Landed" : "Bets closed",
        lines: [
          ["Route", <RouteCodes key="route" from={m.origin} to={m.destination} />],
          ["Departs", `${clock(m.depTs)} · ${relative(m.depTs, now)}`],
          ["Scheduled arrival", clock(m.arrTs)],
          ["Pool", `${sol(m.latePool + m.ontimePool)} SOL`],
        ],
        hint: phase === "open" ? "Click to bet" : "Click for details",
      };
    }
    const f = hoveredId.startsWith("live:") ? liveById(hoveredId) : undefined;
    if (f) {
      const known = routes[f.callsign];
      const route = usableRoute(known, f);
      const lines: HoverInfo["lines"] = route
        ? [
            ["From", `${route.origin!.city} (${route.origin!.iata})`],
            ["To", `${route.destination!.city} (${route.destination!.iata})`],
          ]
        : [["Destination", known === undefined ? <Skeleton key="dest" w={90} h={12} /> : "Unknown"]];
      lines.push(["Altitude", feet(f.altitudeM)], ["Speed", kmh(f.speedMs)]);
      return {
        title: f.callsign,
        tag: "In the air",
        lines,
        hint: "Click for details · view only",
      };
    }
    return null;
  }, [hoveredId, now, rowById, liveById, routes]);

  // ---------- on-chain actions ----------
  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(`${label}…`);
    try {
      const sig = await fn();
      setMsg(`${label}: done. tx ${sig}`);
      await reload();
    } catch (e: any) {
      setMsg(`${label} failed: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  const placeBet = (r: MarketRow, late: boolean, amountSol: number) =>
    run(late ? "Bet LATE" : "Bet ON TIME", () =>
      program.methods
        .placeBet(late, new BN(Math.round(amountSol * LAMPORTS)))
        .accounts({ market: r.market.key, user: wallet!.publicKey })
        .rpc()
    );

  const resolve = (r: MarketRow, actualArrival: number) =>
    run("Report arrival", () =>
      program.methods.resolve(new BN(actualArrival)).accounts({ market: r.market.key, authority: wallet!.publicKey }).rpc()
    );

  const claim = (r: MarketRow) =>
    run("Claim", () =>
      program.methods
        .claim()
        .accounts({ market: r.market.key, position: positionPda(program, r.market.key, wallet!.publicKey), user: wallet!.publicKey })
        .rpc()
    );

  return (
    <main className={`app${dock.dragging ? " dragging" : ""}${dock.smooth ? " smooth" : ""}`} style={dock.style}>
      <Logo />

      <div className="stage">
        <Stars />
        <Globe
          live={flights}
          markets={markets}
          nowSec={now}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onHover={setHoveredId}
          onSelect={select}
        />
      </div>

      {/* Always visible: top of the sidebar on desktop, a bar across the top on mobile. */}
      <header className="topbar">
        <div>
          <div className="brand">AVIATORX</div>
          <div className="dim small tagline">Will it land late? · Solana devnet</div>
        </div>
        <WalletButton />
      </header>

      <div className="dock">
        {/* Drag handle: the sidebar's left edge on desktop, its top edge on mobile. */}
        <div
          className="grip"
          role="separator"
          aria-orientation={dock.mobile ? "horizontal" : "vertical"}
          aria-label="Resize sidebar (drag, or use the arrow keys)"
          tabIndex={0}
          {...dock.gripProps}
        >
          {/* mobile only: tap to open the sheet fully or bring it back down */}
          <button type="button" className={`sheet-toggle${dock.expanded ? " open" : ""}`} aria-label={dock.expanded ? "Collapse panel" : "Expand panel"} tabIndex={-1}>
            <LuChevronUp size={18} aria-hidden />
          </button>
        </div>

      <aside className="panel">

        {selectedRow ? (
          <MarketDetail
            row={selectedRow}
            now={now}
            connected={!!wallet}
            isAuthority={!!wallet && wallet.publicKey.equals(selectedRow.market.authority)}
            busy={busy}
            onBack={() => select(null)}
            onBet={(late, amt) => placeBet(selectedRow, late, amt)}
            onResolve={(ts) => resolve(selectedRow, ts)}
            onClaim={() => claim(selectedRow)}
          />
        ) : selectedLive ? (
          <LiveDetail flight={selectedLive} route={routes[selectedLive.callsign]} onBack={() => select(null)} />
        ) : (
          <FlightList
            rows={rows}
            connected={!!wallet}
            live={flights}
            routes={routes}
            now={now}
            selectedId={selectedId}
            onSelect={select}
            query={query}
            onQuery={setQuery}
            filters={filters}
            onFilters={setFilters}
            searching={search.searching}
            chainLoaded={chainLoaded}
            chainError={chainError}
            liveLoaded={liveLoaded}
            liveError={liveError}
          />
        )}

        {msg && <p className="msg">{msg}</p>}
        <div className="footnote">
          <Disclaimer />
        </div>
      </aside>
      </div>

      <SocialLinks />

      {hoverInfo && <HoverCard key={hoveredId} info={hoverInfo} />}
    </main>
  );
}

"use client";

import { useMemo, useState } from "react";
import { LuExternalLink, LuLock, LuPlane, LuSearch, LuSlidersHorizontal, LuX } from "react-icons/lu";
import { FILTER_LABELS, matchesFilters, type FilterKey } from "@/lib/filters";
import { clock, feet, relative, sol } from "@/lib/format";
import { routeCodes, routeKm, usableRoute, type RouteMap } from "@/lib/route";
import { isDemoFlight, phaseOf, preferReal, resultFor, type LiveFlight, type MarketRow } from "@/lib/types";
import BetHistory from "./BetHistory";
import FlightFilters, { FILTER_ICONS } from "./FlightFilters";
import { liveId, marketId } from "./Globe";
import RouteCodes from "./RouteCodes";
import { ListSkeleton, Skeleton } from "./Skeleton";

type Props = {
  rows: MarketRow[];
  connected: boolean;
  live: LiveFlight[];
  routes: RouteMap;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  query: string;
  onQuery: (q: string) => void;
  filters: FilterKey[];
  onFilters: (f: FilterKey[]) => void;
  searching: boolean;
  chainLoaded: boolean;
  chainError: string | null;
  liveLoaded: boolean;
  liveError: string | null;
};

const LIVE_LIST_LIMIT = 40;

/**
 * The sidebar's default view. Always visible, wallet or not:
 *  1. markets still open for betting
 *  2. markets that already departed (locked)
 *  3. real aircraft in the air right now (view only, searchable and filterable)
 */
export default function FlightList({
  rows, connected, live, routes, now, selectedId, onSelect, query, onQuery, filters, onFilters, searching,
  chainLoaded, chainError, liveLoaded, liveError,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Real flights take over the lists; leftover demo flights are hidden (your own bets on them stay in "Your bets").
  const shown = preferReal(rows.map((r) => ({ ...r, flight: r.market.flight })));
  const open = shown.filter((r) => phaseOf(r.market, now) === "open");
  const closed = shown.filter((r) => phaseOf(r.market, now) !== "open").sort((a, b) => b.market.depTs - a.market.depTs);

  const q = query.trim().toLowerCase();
  const narrowed = q.length > 0 || filters.length > 0;

  // `live` already contains what the server found (every aircraft in the air matching the text and
  // the chips). Here we also match on what we know about the route (airline, and the airport code,
  // city and country at both ends), and apply the trip-length chips, which need a route.
  const matches = useMemo(() => {
    if (!narrowed) return live;
    return live.filter((f) => {
      const r = usableRoute(routes[f.callsign], f);
      if (!matchesFilters(f, filters, routeKm(r))) return false;
      if (!q) return true;
      const haystack = [
        f.callsign, f.country, f.registration, f.aircraftType, r?.airline,
        r?.origin?.iata, r?.origin?.city, r?.origin?.country,
        r?.destination?.iata, r?.destination?.city, r?.destination?.country,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return q.split(/\s+/).every((word) => haystack.includes(word));
    });
  }, [live, routes, q, filters, narrowed]);

  const marketItem = (r: MarketRow) => {
    const m = r.market;
    const phase = phaseOf(m, now);
    const id = marketId(m);
    const lost = resultFor(m, r.position) === "lost";
    const status =
      phase === "open"
        ? `Departs ${clock(m.depTs)} · ${relative(m.depTs, now)}`
        : phase === "cancelled"
        ? "Cancelled · refunds open"
        : phase === "resolved"
        ? `Landed ${m.outcomeLate ? "LATE" : "ON TIME"}${lost ? " · you lost" : ""}`
        : now < m.arrTs
        ? `In the air · lands ${clock(m.arrTs)}`
        : "Awaiting result";
    return (
      <button key={id} className={`item${selectedId === id ? " selected" : ""}${lost ? " lost" : ""}`} onClick={() => onSelect(id)}>
        <div className="row between">
          <span className="row" style={{ gap: 8 }}>
            <span className="flight">{m.flight}</span>
            {isDemoFlight(m.flight) && <span className="demo-tag">Demo</span>}
          </span>
          <span className="route">
            <RouteCodes from={m.origin} to={m.destination} />
          </span>
        </div>
        <div className="row between dim small">
          <span className={`row${lost ? " loss-text" : ""}`} style={{ gap: 6 }}>
            {phase === "open" ? <span className="dot-open" /> : <LuLock size={13} className="lockico" />}
            {status}
          </span>
          <span>
            {sol(m.latePool)} late · {sol(m.ontimePool)} on time
          </span>
        </div>
      </button>
    );
  };

  return (
    <>
      <BetHistory rows={rows} now={now} connected={connected} selectedId={selectedId} onSelect={onSelect} />

      <section>
        <h2>Open for bets</h2>
        <p className="help">
          Bet on whether a flight lands <b>after</b> its scheduled arrival. Betting closes when the flight departs.
        </p>
        {!chainLoaded && <ListSkeleton rows={3} />}
        {chainLoaded && chainError && <p className="dim small">Couldn’t read markets from Solana ({chainError.slice(0, 80)}).</p>}
        {chainLoaded && !chainError && open.length === 0 && (
          <p className="dim small">No flights are open for betting right now. Run the seed script to create demo markets (see README).</p>
        )}
        {open.map(marketItem)}
      </section>

      {closed.length > 0 && (
        <section>
          <h2>Departed · betting closed</h2>
          {closed.map(marketItem)}
        </section>
      )}

      <section>
        <h2>Live traffic · view only</h2>
        <p className="help">
          Real aircraft in the air right now. They’re already airborne, so they can’t be bet on.{" "}
          <a className="extlink" href="https://opensky-network.org" target="_blank" rel="noopener noreferrer">
            View source <LuExternalLink size={12} aria-hidden />
          </a>
        </p>

        {/* search bar with a filter button inside it */}
        <div className="searchbox">
          <LuSearch size={15} aria-hidden />
          <input
            className="search"
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search flight, airline, country or airport"
            aria-label="Search live flights"
          />
          <button
            type="button"
            className={`filterbtn${filtersOpen || filters.length > 0 ? " on" : ""}`}
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            aria-label="Filters"
            title="Filters"
          >
            <LuSlidersHorizontal size={16} aria-hidden />
            {filters.length > 0 && <span className="badge">{filters.length}</span>}
          </button>
        </div>

        {filtersOpen && <FlightFilters filters={filters} onChange={onFilters} />}

        {/* the chips you picked, still visible (and removable) when the panel is closed */}
        {!filtersOpen && filters.length > 0 && (
          <div className="chips active">
            {filters.map((k) => (
              <button key={k} type="button" className="chip on" onClick={() => onFilters(filters.filter((x) => x !== k))} title="Remove filter">
                <span className="ico">{FILTER_ICONS[k]}</span>
                {FILTER_LABELS[k]}
                <LuX size={12} aria-hidden />
              </button>
            ))}
            <button type="button" className="linkbtn" onClick={() => onFilters([])}>
              Clear
            </button>
          </div>
        )}

        {!liveLoaded && <ListSkeleton rows={5} />}
        {liveLoaded && liveError && <p className="dim small">Live flight data is unavailable right now ({liveError.slice(0, 80)}).</p>}
        {searching && <ListSkeleton rows={3} />}
        {liveLoaded && !liveError && !searching && matches.length === 0 && (
          <p className="dim small">
            {q
              ? `No aircraft in the air match “${query.trim()}”${filters.length ? " with those filters" : ""} right now. Search by callsign, airline, airport or country (country means where the plane is registered, or where its route starts or ends). Coverage is volunteer-run and thin in some regions, such as West Africa.`
              : "Nothing in the air matches those filters right now. Try removing one."}
          </p>
        )}
        {liveLoaded && !searching && matches.length > 0 && (
          <p className="dim small count">
            {narrowed ? `${matches.length} match${matches.length === 1 ? "" : "es"}` : `${live.length} flights`}
            {matches.length > LIVE_LIST_LIMIT && ` · showing the first ${LIVE_LIST_LIMIT}, narrow it down to see the rest`}
          </p>
        )}

        {!searching &&
          matches.slice(0, LIVE_LIST_LIMIT).map((f) => {
            const id = liveId(f);
            const known = routes[f.callsign];
            const codes = routeCodes(known, f);
            return (
              <button key={id} className={`item${selectedId === id ? " selected" : ""}`} onClick={() => onSelect(id)}>
                <div className="row between">
                  <span className="flight small-flight">{f.callsign}</span>
                  {codes ? (
                    <span className="route">
                      <RouteCodes from={codes[0]} to={codes[1]} />
                    </span>
                  ) : known === undefined ? (
                    <Skeleton w={60} h={14} />
                  ) : (
                    <span className="dim small">{f.country || f.aircraftType || ""}</span>
                  )}
                </div>
                <div className="row between dim small">
                  <span className="row" style={{ gap: 6 }}>
                    <LuPlane size={13} className="planeico" /> In the air
                  </span>
                  <span>{feet(f.altitudeM)}</span>
                </div>
              </button>
            );
          })}
      </section>
    </>
  );
}

"use client";

import { aircraftPhotoQuery, airportPhotoQuery, useImage } from "@/lib/data";
import { deg, feet, kmh } from "@/lib/format";
import { usableRoute, type RouteInfo } from "@/lib/route";
import type { LiveFlight } from "@/lib/types";
import { LuChevronLeft, LuLock } from "react-icons/lu";
import Photo from "./Photo";
import { Skeleton } from "./Skeleton";

type Props = {
  flight: LiveFlight;
  /** undefined = still looking it up, null = looked up but nothing found */
  route: RouteInfo | null | undefined;
  onBack: () => void;
};

/** Sidebar detail for a real aircraft that is already in the air (view only). */
export default function LiveDetail({ flight, route, onBack }: Props) {
  const trusted = usableRoute(route, flight);

  // Three pictures: the aircraft, and the two airports (once we trust the route).
  const aircraftPhoto = useImage(aircraftPhotoQuery(flight.id));
  const depPhoto = useImage(trusted ? airportPhotoQuery(trusted.origin!.name, trusted.origin!.iata) : null);
  const arrPhoto = useImage(trusted ? airportPhotoQuery(trusted.destination!.name, trusted.destination!.iata) : null);

  return (
    <section>
      <button className="back" onClick={onBack}>
        <LuChevronLeft size={16} aria-hidden /> All flights
      </button>

      <div className="row between" style={{ marginTop: 14 }}>
        <span className="flight big">{flight.callsign}</span>
        <span className="pill">In the air</span>
      </div>

      <div style={{ marginTop: 12 }}>
        <Photo image={aircraftPhoto} tag="Aircraft" />
      </div>

      {route === undefined && (
        <div style={{ marginTop: 12 }} role="status" aria-label="Looking up route">
          <Skeleton h={26} />
          <div style={{ marginTop: 8 }}>
            <Skeleton w="55%" h={12} />
          </div>
        </div>
      )}
      {trusted && (
        <>
          <div className="routeline">
            <span>{trusted.origin!.iata}</span>
            <span className="routebar" />
            <span>{trusted.destination!.iata}</span>
          </div>
          <div className="dim small between row">
            <span>{trusted.origin!.city}</span>
            <span>{trusted.destination!.city}</span>
          </div>
          {trusted.airline && <div className="dim small" style={{ marginTop: 6 }}>{trusted.airline}</div>}
        </>
      )}
      {(route === undefined || trusted) && (
        <div className="photos2">
          <Photo image={depPhoto} tag={trusted ? `Departure · ${trusted.origin!.iata}` : "Departure"} aspect="4 / 3" />
          <Photo image={arrPhoto} tag={trusted ? `Arrival · ${trusted.destination!.iata}` : "Arrival"} aspect="4 / 3" />
        </div>
      )}
      {route === null && <div className="dim small">Route unknown for this callsign.</div>}
      {route && !trusted && (
        <div className="dim small">Route unconfirmed: the callsign’s usual route doesn’t match where this plane is, so it isn’t shown.</div>
      )}

      <dl className="timeline">
        {flight.country && <div className="kv"><dt>Registered in</dt><dd>{flight.country}</dd></div>}
        {(flight.aircraftType || flight.registration) && (
          <div className="kv"><dt>Aircraft</dt><dd>{[flight.aircraftType, flight.registration].filter(Boolean).join(" · ")}</dd></div>
        )}
        <div className="kv"><dt>Altitude</dt><dd>{feet(flight.altitudeM)}</dd></div>
        <div className="kv"><dt>Ground speed</dt><dd>{kmh(flight.speedMs)}</dd></div>
        <div className="kv"><dt>Heading</dt><dd>{deg(flight.track)}</dd></div>
        <div className="kv">
          <dt>Climb rate</dt>
          <dd>{flight.vRateMs == null ? "n/a" : `${flight.vRateMs > 0 ? "+" : ""}${Math.round(flight.vRateMs * 196.85)} ft/min`}</dd>
        </div>
        <div className="kv"><dt>Position</dt><dd>{flight.lat.toFixed(2)}, {flight.lon.toFixed(2)}</dd></div>
      </dl>

      <div className="betbox">
        <div className="locked">
          <LuLock size={22} />
          <div>
            <b>View only</b>
            <div className="dim small">This is a real aircraft that has already taken off, so there is no market for it. Only flights that haven’t departed can be bet on.</div>
          </div>
        </div>
      </div>
    </section>
  );
}

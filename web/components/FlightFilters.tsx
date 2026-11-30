"use client";

import type { CSSProperties, ReactNode } from "react";
import { LuGlobe, LuMinus, LuNavigation, LuPlaneTakeoff, LuRoute, LuTrendingDown, LuTrendingUp, LuZap } from "react-icons/lu";
import { FILTER_GROUPS, FILTER_LABELS, type FilterKey } from "@/lib/filters";

// The Lucide "navigation" icon points up-right, so each compass chip turns it to its own direction.
const compass = (deg: number): CSSProperties => ({ transform: `rotate(${deg - 45}deg)` });

export const FILTER_ICONS: Record<FilterKey, ReactNode> = {
  climbing: <LuTrendingUp size={14} />,
  cruising: <LuMinus size={14} />,
  descending: <LuTrendingDown size={14} />,
  north: <LuNavigation size={14} style={compass(0)} />,
  east: <LuNavigation size={14} style={compass(90)} />,
  south: <LuNavigation size={14} style={compass(180)} />,
  west: <LuNavigation size={14} style={compass(270)} />,
  fast: <LuZap size={14} />,
  "short-hop": <LuPlaneTakeoff size={14} />,
  "long-haul": <LuRoute size={14} />,
  americas: <LuGlobe size={14} />,
  "europe-africa": <LuGlobe size={14} />,
  "asia-pacific": <LuGlobe size={14} />,
};

/** The panel of filter chips that opens under the search bar. */
export default function FlightFilters({ filters, onChange }: { filters: FilterKey[]; onChange: (f: FilterKey[]) => void }) {
  const toggle = (k: FilterKey) => onChange(filters.includes(k) ? filters.filter((x) => x !== k) : [...filters, k]);

  return (
    <div className="filters" role="group" aria-label="Filter live flights">
      {FILTER_GROUPS.map((g) => (
        <div key={g.id} className="filtergroup">
          <div className="filtertitle">{g.title}</div>
          <div className="chips">
            {g.keys.map((k) => {
              const on = filters.includes(k);
              return (
                <button key={k} type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(k)}>
                  <span className="ico">{FILTER_ICONS[k]}</span>
                  {FILTER_LABELS[k]}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="filterhint">Chips in the same row are alternatives. Chips in different rows all have to match.</div>
      {filters.length > 0 && (
        <button type="button" className="linkbtn" onClick={() => onChange([])}>
          Clear filters
        </button>
      )}
    </div>
  );
}

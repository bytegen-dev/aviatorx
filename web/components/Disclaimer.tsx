"use client";

import { useEffect, useRef, useState } from "react";
import { LuInfo } from "react-icons/lu";

/**
 * "About this demo": a small button that shows the disclaimer in a tooltip.
 * Opens on hover and keyboard focus, and on tap/click for touch screens (Esc or tapping elsewhere closes it).
 */
export default function Disclaimer() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="tipwrap" ref={ref}>
      <button type="button" className="infobtn" aria-expanded={open} aria-describedby="demo-disclaimer" onClick={() => setOpen((o) => !o)}>
        <LuInfo size={14} aria-hidden /> About this demo
      </button>

      <div id="demo-disclaimer" role="tooltip" className={`tip${open ? " open" : ""}`}>
        <div className="tip-title">Just a demo</div>
        <p>
          AviatorX is experimental and runs on Solana devnet with test SOL, which has no real value. It isn’t real betting, financial advice, or an airline service.
        </p>
        <p>
          The flights you can bet on use real schedules and arrival times (from AeroDataBox). A flight tagged Demo is fictional. If a flight is cancelled or diverted, bets are refunded. The planes on the globe are real, from{" "}
          <a href="https://adsb.lol" target="_blank" rel="noopener noreferrer">adsb.lol</a>, but positions can lag and
          routes, from <a href="https://www.adsbdb.com" target="_blank" rel="noopener noreferrer">adsbdb</a>, are sometimes wrong.
        </p>
      </div>
    </div>
  );
}

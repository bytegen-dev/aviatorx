"use client";

import { useEffect, useRef, type ReactNode } from "react";

export type HoverInfo = {
  title: string;
  tag: string;
  lines: [string, ReactNode][]; // label, value
  hint?: string;
};

// Remember where the mouse is, so a card that appears mid-hover can be placed immediately.
let lastPointer = { x: -999, y: -999 };
if (typeof window !== "undefined") {
  window.addEventListener("pointermove", (e) => (lastPointer = { x: e.clientX, y: e.clientY }), { passive: true });
}

/** Small card that follows the mouse while hovering a plane on the globe. */
export default function HoverCard({ info }: { info: HoverInfo }) {
  const ref = useRef<HTMLDivElement>(null);

  // Follow the pointer directly in the DOM so we don't re-render React on every mouse move.
  useEffect(() => {
    const place = (p: { x: number; y: number }) => {
      const el = ref.current;
      if (!el) return;
      const x = Math.min(p.x + 16, window.innerWidth - el.offsetWidth - 8);
      const y = Math.min(p.y + 16, window.innerHeight - el.offsetHeight - 8);
      el.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
    };
    place(lastPointer);
    const onMove = (e: PointerEvent) => place({ x: e.clientX, y: e.clientY });
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  return (
    <div ref={ref} className="hovercard" style={{ transform: "translate(-999px, -999px)" }}>
      <div className="row between">
        <span className="hc-title">{info.title}</span>
        <span className="pill">{info.tag}</span>
      </div>
      <dl>
        {info.lines.map(([k, v]) => (
          <div key={k} className="kv">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {info.hint && <div className="hc-hint">{info.hint}</div>}
    </div>
  );
}

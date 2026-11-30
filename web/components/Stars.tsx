"use client";

import { useEffect, useState } from "react";

/**
 * A handful of tiny stars that twinkle behind the globe (pure CSS animation, see .star in globals.css).
 * Positions come from a fixed formula, so they're the same every visit and nothing needs Math.random().
 */
const COUNT = 46;

const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const STARS = Array.from({ length: COUNT }, (_, i) => ({
  left: `${(rand(i, 1) * 100).toFixed(2)}%`,
  top: `${(rand(i, 2) * 100).toFixed(2)}%`,
  size: Number((1 + rand(i, 3) * 1.4).toFixed(2)),
  duration: `${(2.4 + rand(i, 4) * 4).toFixed(2)}s`,
  delay: `${(-rand(i, 5) * 6).toFixed(2)}s`,
  glow: rand(i, 6) > 0.86,
}));

export default function Stars() {
  // Drawn after mount so the server and browser never disagree about them.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  return (
    <div className="stars" aria-hidden>
      {STARS.map((s, i) => (
        <span
          key={i}
          className={`star${s.glow ? " glow" : ""}`}
          style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDuration: s.duration, animationDelay: s.delay }}
        />
      ))}
    </div>
  );
}

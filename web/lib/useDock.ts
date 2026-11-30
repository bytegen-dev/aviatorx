"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

/**
 * Resizing for the sidebar ("dock").
 *  - Desktop: drag its left edge to change the width (between MIN_W and a max).
 *  - Mobile:  it's a bottom sheet. Drag its top edge, or tap the chevron button, to change the height.
 * Sizes are remembered in localStorage.
 */

export const DEFAULT_W = 440;
const MIN_W = 340;
const MAX_W_PX = 760;
const MAX_W_FRACTION = 0.62; // never take more than ~60% of the screen

const MIN_H = 120; // collapsed: just the handle and a peek of the list
const TOPBAR_H = 56; // the mobile header bar
const GLOBE_PEEK = 96; // always leave a little globe visible above the sheet
const DEFAULT_H_FRACTION = 0.55;

const KEY_W = "aviatorx.panelWidth";
const KEY_H = "aviatorx.sheetHeight";
const STEP = 24; // keyboard resize step, in px

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const maxW = () => Math.min(MAX_W_PX, Math.round(window.innerWidth * MAX_W_FRACTION));
const maxH = () => Math.max(MIN_H + 40, window.innerHeight - TOPBAR_H - GLOBE_PEEK);
const defaultH = () => Math.round(window.innerHeight * DEFAULT_H_FRACTION);
const isMobile = () => window.matchMedia("(max-width: 899px)").matches;

// localStorage can throw (private windows, blocked storage), so the app must work without it.
const read = (key: string) => {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: number) => {
  try {
    localStorage.setItem(key, String(Math.round(value)));
  } catch {
    /* ignore */
  }
};

export function useDock() {
  const [panelW, setPanelW] = useState(DEFAULT_W);
  const [sheetH, setSheetH] = useState<number | null>(null); // null = default height (55% of the screen)
  const [mobile, setMobile] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [smooth, setSmooth] = useState(false); // animate size changes from the button, but not while dragging
  const [expanded, setExpanded] = useState(false);
  const latest = useRef({ w: DEFAULT_W, h: null as number | null });
  const drag = useRef<{ mobile: boolean; start: number; size: number; moved: boolean; onToggle: boolean } | null>(null);

  const setW = useCallback((w: number) => {
    const next = clamp(w, MIN_W, maxW());
    latest.current.w = next;
    setPanelW(next);
  }, []);
  const setH = useCallback((h: number | null) => {
    const next = h == null ? null : clamp(h, MIN_H, maxH());
    latest.current.h = next;
    setSheetH(next);
  }, []);

  // Restore saved sizes, and keep them inside the limits when the window changes.
  useEffect(() => {
    const w = read(KEY_W);
    if (w) setW(w);
    const h = read(KEY_H);
    if (h) setH(h);
    setMobile(isMobile());
    const onResize = () => {
      setMobile(isMobile());
      setW(latest.current.w);
      setH(latest.current.h);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [setW, setH]);

  useEffect(() => {
    setExpanded(sheetH != null && sheetH >= maxH() - 24);
  }, [sheetH]);

  const currentH = () => latest.current.h ?? defaultH();

  const animate = (fn: () => void) => {
    setSmooth(true);
    fn();
    window.setTimeout(() => setSmooth(false), 350);
  };

  // Chevron button: open the sheet fully, or bring it back to its default height.
  const toggle = useCallback(() => {
    animate(() => {
      const open = currentH() >= maxH() - 24;
      setH(open ? defaultH() : maxH());
    });
    write(KEY_H, latest.current.h ?? defaultH());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setH]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = isMobile();
    drag.current = {
      mobile: m,
      start: m ? e.clientY : e.clientX,
      size: m ? currentH() : latest.current.w,
      moved: false,
      onToggle: !!(e.target as Element).closest(".sheet-toggle"),
    };
    setDragging(true);
    setSmooth(false);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = d.start - (d.mobile ? e.clientY : e.clientX); // dragging left / up makes it bigger
    if (Math.abs(delta) > 3) d.moved = true;
    if (!d.moved) return;
    if (d.mobile) setH(d.size + delta);
    else setW(d.size + delta);
  };

  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    if (d.moved) write(d.mobile ? KEY_H : KEY_W, d.mobile ? currentH() : latest.current.w);
    else if (d.onToggle) toggle(); // a tap on the chevron, not a drag
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const m = isMobile();
    const grow = m ? "ArrowUp" : "ArrowLeft";
    const shrink = m ? "ArrowDown" : "ArrowRight";
    if (e.key !== grow && e.key !== shrink && e.key !== "Enter") return;
    e.preventDefault();
    if (e.key === "Enter") return m ? toggle() : undefined;
    const dir = e.key === grow ? 1 : -1;
    if (m) {
      setH(currentH() + dir * STEP);
      write(KEY_H, latest.current.h ?? defaultH());
    } else {
      setW(latest.current.w + dir * STEP);
      write(KEY_W, latest.current.w);
    }
  };

  // Double-click the handle to go back to the default size (and forget the saved one).
  const onDoubleClick = () => {
    const m = isMobile();
    animate(() => (m ? setH(null) : setW(DEFAULT_W)));
    try {
      localStorage.removeItem(m ? KEY_H : KEY_W);
    } catch {
      /* ignore */
    }
  };

  const style = {
    "--panel-w": `${panelW}px`,
    "--sheet-h": sheetH == null ? `${DEFAULT_H_FRACTION * 100}vh` : `${sheetH}px`,
  } as CSSProperties;

  return {
    style,
    dragging,
    smooth,
    expanded,
    mobile,
    toggle,
    gripProps: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onKeyDown, onDoubleClick },
  };
}

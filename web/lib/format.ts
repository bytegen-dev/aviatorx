const pad = (n: number) => String(n).padStart(2, "0");

export const sol = (lamports: number) => (lamports / 1e9).toFixed(2);

/** "14:35" in the viewer's local time. */
export const clock = (unixSec: number) => {
  const d = new Date(unixSec * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "in 12m", "in 2h 05m", "3m ago". */
export const relative = (unixSec: number, nowSec: number) => {
  const diff = unixSec - nowSec;
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  const text = h > 0 ? `${h}h ${pad(m)}m` : m > 0 ? `${m}m` : `${s}s`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
};

export const feet = (m: number | null) => (m == null ? "n/a" : `${Math.round(m * 3.28084).toLocaleString()} ft`);
export const kmh = (ms: number | null) => (ms == null ? "n/a" : `${Math.round(ms * 3.6)} km/h`);
export const deg = (d: number | null) => (d == null ? "n/a" : `${Math.round(d)}°`);

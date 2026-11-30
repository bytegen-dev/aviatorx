/** A shimmering placeholder shown while data is loading. Styles: .skeleton in app/globals.css. */
export function Skeleton({ w = "100%", h = 14, r }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skeleton" style={{ width: w, height: h, borderRadius: r }} aria-hidden />;
}

/** Looks like one row of the flight list. */
export function ItemSkeleton() {
  return (
    <div className="skeleton-item" aria-hidden>
      <div className="row between">
        <Skeleton w={92} h={20} />
        <Skeleton w={72} h={16} />
      </div>
      <div className="row between" style={{ marginTop: 10 }}>
        <Skeleton w={130} h={12} />
        <Skeleton w={64} h={12} />
      </div>
    </div>
  );
}

export function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <ItemSkeleton key={i} />
      ))}
    </div>
  );
}

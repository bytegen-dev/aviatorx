"use client";

import { useEffect, useState } from "react";
import { LuExternalLink, LuImageOff } from "react-icons/lu";
import type { PhotoImage } from "@/lib/data";

type Props = {
  /** undefined = still loading, null = no photo found */
  image: PhotoImage | null | undefined;
  tag: string; // small label in the corner, e.g. "Aircraft" or "Departure · BOM"
  title?: string; // overrides the caption from the API
  aspect?: string; // CSS aspect-ratio, e.g. "16 / 9"
};

/**
 * One photo tile: skeleton while loading, a fade-in when ready, a placeholder when there's no
 * photo, and always a credit link back to where the picture came from.
 * Photos are black and white until you hover them (see .photo in app/globals.css).
 */
export default function Photo({ image, tag, title, aspect = "16 / 9" }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = image?.src;

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [src]);

  const style = { aspectRatio: aspect };

  if (image === undefined) {
    return (
      <div className="photo" style={style} role="status" aria-label={`Loading ${tag} photo`}>
        <span className="skeleton fill" />
        <span className="photo-tag">{tag}</span>
      </div>
    );
  }

  if (image === null || failed) {
    return (
      <div className="photo empty" style={style}>
        <LuImageOff size={20} aria-hidden />
        <span>No photo available</span>
        <span className="photo-tag">{tag}</span>
      </div>
    );
  }

  const caption = title ?? image.caption;
  return (
    <figure className="photo" style={style}>
      {!loaded && <span className="skeleton fill" aria-hidden />}
      <img
        src={image.src}
        alt={`${tag}: ${caption}`}
        className={loaded ? "in" : ""}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      <span className="photo-tag">{tag}</span>
      <figcaption>
        <span className="cap">{caption}</span>
        <a href={image.href} target="_blank" rel="noopener noreferrer">
          {image.credit} <LuExternalLink size={10} aria-hidden />
        </a>
      </figcaption>
    </figure>
  );
}

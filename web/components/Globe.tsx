"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { feature } from "topojson-client";
import land from "world-atlas/land-110m.json";
import { airport } from "@/lib/airports";
import { isCancelled, phaseOf, type LiveFlight, type MarketView } from "@/lib/types";

/**
 * The 3D globe. Everything on it is a flight:
 *  - LIVE planes: real aircraft from the adsb.lol network, moved along their heading between updates.
 *  - MARKET planes: flights that have a betting market. Their position follows the
 *    schedule (parked at the origin before departure, flying the great-circle route
 *    until the scheduled arrival, then parked at the destination).
 *    While betting is still open they get a pulsing ring.
 *
 * Want a real photo/art globe? Put an equirectangular black & white image in
 * web/public and set NEXT_PUBLIC_GLOBE_TEXTURE=/your-file.jpg (see README).
 */
const CUSTOM_TEXTURE = process.env.NEXT_PUBLIC_GLOBE_TEXTURE;
const RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_000;
const CRUISE_HEIGHT = 1.012; // planes hover just above the surface (globe radius = 1)

export const liveId = (f: LiveFlight) => `live:${f.id}`;
export const marketId = (m: MarketView) => `market:${m.key.toBase58()}`;

// ---------- geometry helpers ----------

/** lat/lon in degrees -> point on a sphere. Matches three.js SphereGeometry UVs. */
function toVec(lat: number, lon: number, r = 1) {
  const phi = (90 - lat) * RAD;
  const theta = (lon + 180) * RAD;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

function slerp(a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3) {
  const ang = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
  const s = Math.sin(ang);
  if (s < 1e-5) return out.copy(a);
  return out.copy(a).multiplyScalar(Math.sin((1 - t) * ang) / s).addScaledVector(b, Math.sin(t * ang) / s);
}

type Pose = { pos: THREE.Vector3; dir: THREE.Vector3 };

/** Where a real plane is now: last known position pushed forward along its heading. */
function livePose(f: LiveFlight, nowMs: number, out: Pose) {
  const dist = ((f.speedMs ?? 0) * ((nowMs - f.fetchedAt) / 1000)) / EARTH_RADIUS_M; // radians travelled
  const h = (f.track ?? 0) * RAD;
  const lat1 = f.lat * RAD;
  const lon1 = f.lon * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dist) + Math.cos(lat1) * Math.sin(dist) * Math.cos(h));
  const lon2 = lon1 + Math.atan2(Math.sin(h) * Math.sin(dist) * Math.cos(lat1), Math.cos(dist) - Math.sin(lat1) * Math.sin(lat2));
  const lat = lat2 / RAD;
  const lon = lon2 / RAD;
  const here = toVec(lat, lon, 1);
  out.pos.copy(here).multiplyScalar(CRUISE_HEIGHT);
  const east = toVec(lat, lon + 0.05, 1).sub(here).normalize();
  const north = toVec(lat + 0.05, lon, 1).sub(here).normalize();
  out.dir.copy(north).multiplyScalar(Math.cos(h)).addScaledVector(east, Math.sin(h));
}

/** Point on a market flight's route, lifted into an arc. t = 0 at origin, 1 at destination. */
function routePoint(v0: THREE.Vector3, v1: THREE.Vector3, t: number, out: THREE.Vector3) {
  const ang = Math.acos(THREE.MathUtils.clamp(v0.dot(v1), -1, 1));
  const lift = CRUISE_HEIGHT + 0.07 * Math.sin(Math.PI * t) * Math.min(1, ang / 1.5);
  return slerp(v0, v1, t, out).multiplyScalar(lift);
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

function marketPose(m: MarketView, nowSec: number, out: Pose): boolean {
  const a = airport(m.origin);
  const b = airport(m.destination);
  if (!a || !b) return false;
  const v0 = toVec(a.lat, a.lon, 1);
  const v1 = toVec(b.lat, b.lon, 1);
  const t = isCancelled(m) ? 0 : THREE.MathUtils.clamp((nowSec - m.depTs) / (m.arrTs - m.depTs), 0, 1);
  routePoint(v0, v1, t, out.pos);
  const t0 = Math.max(0, t - 0.02);
  const t1 = Math.min(1, t0 + 0.04);
  routePoint(v0, v1, t1, tmpB);
  routePoint(v0, v1, t0, tmpA);
  out.dir.copy(tmpB).sub(tmpA);
  return true;
}

// ---------- land texture (generated, black & white) ----------

/** Draws the world's land masses onto a canvas, used as the globe's skin. */
function makeLandTexture() {
  const W = 4096;
  const H = 2048;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const x = (lon: number) => ((lon + 180) / 360) * W;
  const y = (lat: number) => ((90 - lat) / 180) * H;

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);

  // faint latitude/longitude grid
  ctx.strokeStyle = "#161616";
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 15) {
    ctx.beginPath();
    ctx.moveTo(x(lon), 0);
    ctx.lineTo(x(lon), H);
    ctx.stroke();
  }
  for (let lat = -90; lat <= 90; lat += 15) {
    ctx.beginPath();
    ctx.moveTo(0, y(lat));
    ctx.lineTo(W, y(lat));
    ctx.stroke();
  }

  // land: dark fill with a light outline
  const geo = feature(land as any, (land as any).objects.land) as any;
  const polygons: number[][][][] =
    geo.type === "FeatureCollection"
      ? geo.features.flatMap((f: any) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates))
      : geo.geometry.type === "Polygon"
      ? [geo.geometry.coordinates]
      : geo.geometry.coordinates;
  ctx.fillStyle = "#1c1c1c";
  ctx.strokeStyle = "#9a9a9a";
  ctx.lineWidth = 2;
  for (const rings of polygons) {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(x(lon), y(lat)) : ctx.lineTo(x(lon), y(lat))));
      ctx.closePath();
    }
    ctx.fill("evenodd");
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function Earth({ onClear }: { onClear: () => void }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    const generated = makeLandTexture();
    setTexture(generated);
    if (!CUSTOM_TEXTURE) return;
    // Optional: swap in your own black & white globe image.
    new THREE.TextureLoader().load(CUSTOM_TEXTURE, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      setTexture(t);
    });
  }, []);

  // Handlers here stop the pointer from "seeing through" the globe to planes on the far side.
  const block = (e: any) => e.stopPropagation();
  return (
    <>
      <mesh onPointerOver={block} onPointerMove={block} onClick={(e) => (e.stopPropagation(), onClear())}>
        <sphereGeometry args={[1, 96, 64]} />
        <meshBasicMaterial map={texture ?? undefined} color={texture ? "#ffffff" : "#000000"} />
      </mesh>
      {/* faint rim so the globe's edge is visible against the black background */}
      <mesh>
        <sphereGeometry args={[1.015, 64, 48]} />
        <meshBasicMaterial color="#ffffff" side={THREE.BackSide} transparent opacity={0.16} />
      </mesh>
    </>
  );
}

// ---------- planes ----------

/** A flat plane silhouette lying on the surface, nose along +Y. */
const planeShape = (() => {
  const half: [number, number][] = [[0, 1], [0.14, 0.35], [1, -0.1], [1, -0.32], [0.16, -0.12], [0.1, -0.62], [0.42, -0.84], [0.42, -0.98], [0, -0.84]];
  const s = new THREE.Shape();
  half.forEach(([px, py], i) => (i === 0 ? s.moveTo(px, py) : s.lineTo(px, py)));
  [...half].reverse().forEach(([px, py]) => s.lineTo(-px, py));
  return new THREE.ShapeGeometry(s);
})();

const poseTmp: Pose = { pos: new THREE.Vector3(), dir: new THREE.Vector3() };
const bx = new THREE.Vector3();
const by = new THREE.Vector3();
const bz = new THREE.Vector3();
const basis = new THREE.Matrix4();

type PlaneProps = {
  id: string;
  /** Fills `out` with the plane's current position and heading. Return false to hide it. */
  getPose: (out: Pose) => boolean | void;
  bettable?: boolean; // betting still open -> pulsing ring
  selected: boolean;
  hovered: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
};

function Plane({ id, getPose, bettable, selected, hovered, onHover, onSelect }: PlaneProps) {
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const poseFn = useRef(getPose);
  poseFn.current = getPose;

  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    if (poseFn.current(poseTmp) === false) {
      g.visible = false;
      return;
    }
    g.visible = true;
    g.position.copy(poseTmp.pos);
    // Orient: z = up (away from globe), y = heading, x = right wing.
    bz.copy(poseTmp.pos).normalize();
    by.copy(poseTmp.dir).addScaledVector(bz, -poseTmp.dir.dot(bz)).normalize();
    bx.crossVectors(by, bz);
    g.quaternion.setFromRotationMatrix(basis.makeBasis(bx, by, bz));
    const s = selected ? 0.048 : hovered ? 0.042 : 0.03;
    g.scale.setScalar(s / 0.03);
    if (ring.current) ring.current.scale.setScalar(1 + 0.25 * Math.sin(clock.elapsedTime * 3));
  });

  const showRing = bettable || selected;
  return (
    <group
      ref={group}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = "pointer";
        onHover(id);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        onHover(id);
      }}
      onPointerOut={() => {
        document.body.style.cursor = "";
        onHover(null);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
    >
      <mesh geometry={planeShape} scale={0.03}>
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={bettable || selected || hovered ? 1 : 0.7} />
      </mesh>
      {showRing && (
        <mesh ref={ring}>
          <ringGeometry args={[0.052, 0.058, 40]} />
          <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={selected ? 1 : 0.6} />
        </mesh>
      )}
      {/* invisible, larger hit area so small planes are easy to hover */}
      <mesh>
        <circleGeometry args={[0.055, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** The route line of a market flight (shown for open markets and the selected flight). */
function RouteLine({ market, bright }: { market: MarketView; bright: boolean }) {
  const line = useMemo(() => {
    const a = airport(market.origin);
    const b = airport(market.destination);
    if (!a || !b) return null;
    const v0 = toVec(a.lat, a.lon, 1);
    const v1 = toVec(b.lat, b.lon, 1);
    const pts = Array.from({ length: 64 }, (_, i) => routePoint(v0, v1, i / 63, new THREE.Vector3()));
    const mat = new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: bright ? 0.9 : 0.25 });
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
  }, [market.origin, market.destination, bright]);
  return line ? <primitive object={line} /> : null;
}

// ---------- scene ----------

/** Keeps the whole globe in view whatever shape the container is. */
function FitCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / size.height;
    const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const d = 1.45 / (half * Math.min(1, aspect)); // globe fills ~70% of the short side
    cam.position.set(0, d * 0.2, d);
    cam.lookAt(0, 0, 0);
  }, [camera, size]);
  return null;
}

type GlobeProps = {
  live: LiveFlight[];
  markets: MarketView[];
  nowSec: number;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
};

export default function Globe({ live, markets, nowSec, selectedId, hoveredId, onHover, onSelect }: GlobeProps) {
  const nowRef = useRef(nowSec);
  nowRef.current = nowSec;

  return (
    <Canvas camera={{ position: [0, 0.5, 2.5], fov: 45 }} onPointerMissed={() => onSelect(null)}>
      <FitCamera />
      <Earth onClear={() => onSelect(null)} />

      {markets.map((m) => {
        const id = marketId(m);
        const isOpen = phaseOf(m, nowSec) === "open";
        return isOpen || id === selectedId ? <RouteLine key={`line-${id}`} market={m} bright={id === selectedId} /> : null;
      })}

      {live.map((f) => {
        const id = liveId(f);
        return (
          <Plane
            key={id}
            id={id}
            getPose={(out) => livePose(f, Date.now(), out)}
            selected={selectedId === id}
            hovered={hoveredId === id}
            onHover={onHover}
            onSelect={onSelect}
          />
        );
      })}

      {markets.map((m) => {
        const id = marketId(m);
        return (
          <Plane
            key={id}
            id={id}
            getPose={(out) => marketPose(m, Date.now() / 1000, out)}
            bettable={phaseOf(m, nowSec) === "open"}
            selected={selectedId === id}
            hovered={hoveredId === id}
            onHover={onHover}
            onSelect={onSelect}
          />
        );
      })}

      <OrbitControls enableZoom={false} enablePan={false} enableDamping autoRotate={!hoveredId && !selectedId} autoRotateSpeed={0.5} />
    </Canvas>
  );
}

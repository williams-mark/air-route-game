// Title screen art: a slowly turning globe drawn on a canvas from the map's bundled coastlines, with a few long-haul routes and
// toy planes flying them. Orthographic projection; points on the far side are pushed onto the rim, so land that crosses the
// horizon hugs it instead of cutting across. No map library: the title opens before the 3D map has loaded.
import { useEffect, useRef } from "react";
import { airports } from "@arg/data";
import landRaw from "../map/land.json";

type Ring = [number, number][];
const RAD = Math.PI / 180;

let rings: Ring[] | null = null;
/** Land rings in radians, thinned to about one point per 0.7 degrees; islands under 1.2 degrees across are left out. */
function landRings(): Ring[] {
  if (rings) return rings;
  const out: Ring[] = [];
  const fc = landRaw as unknown as { features: { geometry: { type: string; coordinates: unknown } }[] };
  for (const f of fc.features) {
    const g = f.geometry;
    const polys = g.type === "Polygon" ? [g.coordinates as number[][][]] : g.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : [];
    for (const poly of polys) {
      const ring = poly[0];
      if (!ring) continue;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of ring) { minX = Math.min(minX, p[0]!); maxX = Math.max(maxX, p[0]!); minY = Math.min(minY, p[1]!); maxY = Math.max(maxY, p[1]!); }
      if (Math.max(maxX - minX, maxY - minY) < 1.2 || maxY < -60) continue;
      const r: Ring = [];
      let last: number[] | null = null;
      for (const p of ring) {
        if (last && Math.abs(p[0]! - last[0]!) < 0.7 && Math.abs(p[1]! - last[1]!) < 0.7) continue;
        r.push([p[0]! * RAD, p[1]! * RAD]);
        last = p;
      }
      if (r.length > 2) out.push(r);
    }
  }
  rings = out;
  return out;
}

/** Long-haul showcase routes between real airports in the data (skipped if an id is missing). */
const SHOW = [["LAX", "HND"], ["JFK", "LHR"], ["LHR", "DXB"], ["DXB", "SIN"], ["SIN", "SYD"], ["LAX", "JFK"], ["GRU", "JFK"], ["HND", "SIN"], ["FRA", "JNB"], ["LAX", "HNL"], ["ORD", "FRA"], ["MEX", "LAX"]] as const;

interface Arc { pts: [number, number, number][]; phase: number; speed: number }

function unit(lon: number, lat: number): [number, number, number] {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)];
}

/** Great-circle points from a to b as unit vectors, lifted a little at mid-leg so the arc reads above the land. */
function arcPoints(a: [number, number, number], b: [number, number, number], n = 48): [number, number, number][] {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const w = Math.acos(dot);
  const out: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w), s2 = Math.sin(t * w) / Math.sin(w);
    const lift = 1 + 0.06 * Math.sin(Math.PI * t) * Math.min(1, w);
    out.push([(a[0] * s1 + b[0] * s2) * lift, (a[1] * s1 + b[1] * s2) * lift, (a[2] * s1 + b[2] * s2) * lift]);
  }
  return out;
}

function arcs(): Arc[] {
  const byId = new Map(airports.map((a) => [a.id, a]));
  return SHOW.flatMap(([o, d], i) => {
    const a = byId.get(o), b = byId.get(d);
    return a && b ? [{ pts: arcPoints(unit(a.lon, a.lat), unit(b.lon, b.lat)), phase: (i * 0.37) % 1, speed: 1 / (14 + (i % 4) * 3) }] : [];
  });
}

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function TitleGlobe({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const land = landRings();
    const routes = arcs();
    const col = {
      sea: cssVar("--map-water", "#8FD0EC"), land: cssVar("--map-land-focus", "#A8D99A"),
      edge: cssVar("--edge", cssVar("--text", "#1F2D3D")), route: cssVar("--coral", cssVar("--accent", "#FF6F59")), dot: cssVar("--airport-fill", "#FFFFFF"),
      beach: cssVar("--map-coast-glow", "#F3E2B3"),
    };
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const tilt = -22 * RAD; // centre latitude about 22 N: most of the world's airports face the viewer
    let raf = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const R = Math.min(w, h) / 2 - 10, cx = w / 2, cy = h / 2 - 4;
      const secs = still ? 0 : Math.max(0, now - t0) / 1000; // a frame's timestamp can predate t0
      const lam0 = (-118 - secs * 3.2) * RAD; // starts over Los Angeles and turns as the Earth does, 3.2 degrees a second
      const sl = Math.sin(tilt), cl = Math.cos(tilt);
      // Rotate a unit vector into view space: z toward the viewer.
      const view = (x: number, y: number, z: number): [number, number, number] => {
        const c = Math.cos(-lam0), s = Math.sin(-lam0);
        const x1 = x * c - y * s, y1 = x * s + y * c; // longitude
        return [y1, z * cl + x1 * sl, x1 * cl - z * sl]; // screen x, screen y (up), depth
      };
      const toScreen = (v: [number, number, number], clampRim: boolean): [number, number] | null => {
        let [x, y] = v;
        if (v[2] < 0) {
          if (!clampRim) return null;
          const n = Math.hypot(x, y) || 1;
          x /= n; y /= n;
        }
        return [cx + x * R, cy - y * R];
      };

      // The solid lip under the globe (the model look's toy edge), then the sea.
      ctx.beginPath(); ctx.arc(cx, cy + 7, R, 0, Math.PI * 2); ctx.fillStyle = col.edge; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = col.sea; ctx.fill();

      // Graticule: faint parallels and meridians for depth.
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath(); let pen = false;
        for (let lon = -180; lon <= 180; lon += 4) {
          const p = toScreen(view(...unit(lon, lat)), false);
          if (!p) { pen = false; continue; }
          if (pen) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); pen = true; }
        }
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath(); let pen = false;
        for (let lat = -80; lat <= 80; lat += 4) {
          const p = toScreen(view(...unit(lon, lat)), false);
          if (!p) { pen = false; continue; }
          if (pen) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); pen = true; }
        }
        ctx.stroke();
      }

      // Land: a beach rim drawn wider underneath, then the land.
      ctx.beginPath();
      for (const ring of land) {
        const vs = ring.map(([lon, lat]) => { const c = Math.cos(lat); return view(c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)); });
        if (!vs.some((v) => v[2] >= 0)) continue; // wholly on the far side
        vs.forEach((v, i) => { const p = toScreen(v, true)!; if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
        ctx.closePath();
      }
      ctx.lineJoin = "round";
      ctx.strokeStyle = col.beach; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = col.land; ctx.fill(); // the fill covers the inner half of every border, so only coasts keep a beach

      // Routes and the toy planes on them.
      ctx.lineCap = "round";
      for (const a of routes) {
        const sp = a.pts.map((p) => view(p[0], p[1], p[2]));
        ctx.beginPath(); let pen = false;
        for (const v of sp) {
          if (v[2] < 0) { pen = false; continue; }
          const p = [cx + v[0] * R, cy - v[1] * R] as const;
          if (pen) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); pen = true; }
        }
        ctx.strokeStyle = col.edge; ctx.lineWidth = 4.5; ctx.stroke();
        ctx.strokeStyle = col.route; ctx.lineWidth = 2.5; ctx.stroke();
        for (const end of [sp[0]!, sp[sp.length - 1]!]) {
          if (end[2] < 0) continue;
          ctx.beginPath(); ctx.arc(cx + end[0] * R, cy - end[1] * R, 4, 0, Math.PI * 2);
          ctx.fillStyle = col.dot; ctx.fill(); ctx.strokeStyle = col.edge; ctx.lineWidth = 2; ctx.stroke();
        }
        const t = (a.phase + secs * a.speed) % 1; // secs >= 0, so t is in [0, 1)
        const i = Math.min(sp.length - 2, Math.floor(t * (sp.length - 1)));
        const v = sp[i]!, n = sp[i + 1]!;
        if (v[2] > 0.05) plane(ctx, cx + v[0] * R, cy - v[1] * R, Math.atan2(-(n[1] - v[1]), n[0] - v[0]), col);
      }
      ctx.restore();

      // Shading: light from the top left, a darker rim, then the ink outline.
      const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
      g.addColorStop(0, "rgba(255,255,255,.28)"); g.addColorStop(0.6, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(31,45,61,.18)");
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = col.edge; ctx.stroke();

      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** A toy airliner: white with an ink outline, nose along `heading` (radians, screen space). */
function plane(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, col: { edge: string; dot: string }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.beginPath();
  // Nose to the right; about 22 px long.
  ctx.moveTo(11, 0); ctx.lineTo(8, -1.6); ctx.lineTo(2, -1.6); ctx.lineTo(-3, -9); ctx.lineTo(-6, -9); ctx.lineTo(-3, -1.6);
  ctx.lineTo(-8, -1.6); ctx.lineTo(-10, -4.5); ctx.lineTo(-12, -4.5); ctx.lineTo(-11, 0); ctx.lineTo(-12, 4.5); ctx.lineTo(-10, 4.5);
  ctx.lineTo(-8, 1.6); ctx.lineTo(-3, 1.6); ctx.lineTo(-6, 9); ctx.lineTo(-3, 9); ctx.lineTo(2, 1.6); ctx.lineTo(8, 1.6); ctx.closePath();
  ctx.fillStyle = "rgba(31,45,61,.25)"; ctx.translate(1.5, 2.5); ctx.fill(); ctx.translate(-1.5, -2.5);
  ctx.fillStyle = col.dot; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = col.edge; ctx.lineJoin = "round"; ctx.stroke();
  ctx.restore();
}

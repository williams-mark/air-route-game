// Pure geometry for the start screen's home-airport map: an equirectangular world (land from the map's bundled GeoJSON) and
// the view box of each continent's candidate airports. Lightweight on purpose: the start screen opens before the 3D map.
import type { Airport } from "@arg/contracts";
import landRaw from "../map/land.json";
import { splitAtAntimeridian } from "../map/antimeridian";
import { CONTINENT_ORDER, continentOf, type Continent } from "../routes/geoNames";

/** Latitude band shown (Antarctica and the Arctic ocean are left out). */
export const MAP_NORTH = 84;
export const MAP_SOUTH = -57;
export const WORLD_BOX = { x: 0, y: 0, w: 360, h: MAP_NORTH - MAP_SOUTH };

/** Map coordinates of a point: x = degrees east of 180W, y = degrees south of MAP_NORTH. */
export const project = (lon: number, lat: number): [number, number] => [lon + 180, MAP_NORTH - lat];

type Ring = number[][];
type Geom = { type: string; coordinates: unknown };

let cached: string | null = null;

/**
 * SVG path of the world's land, simplified for a small map: rings under `minSpanDeg` across are dropped, and points closer
 * than `stepDeg` to the last kept one are skipped. Built once.
 */
export function landPath(stepDeg = 0.35, minSpanDeg = 0.6): string {
  if (cached !== null) return cached;
  const land = splitAtAntimeridian(landRaw as never) as unknown as { features: { geometry: Geom }[] };
  const parts: string[] = [];
  for (const f of land.features) {
    const g = f.geometry;
    const polys = g.type === "Polygon" ? [g.coordinates as Ring[]] : g.type === "MultiPolygon" ? (g.coordinates as Ring[][]) : [];
    for (const poly of polys) for (const ring of poly) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of ring) { minX = Math.min(minX, p[0]!); maxX = Math.max(maxX, p[0]!); minY = Math.min(minY, p[1]!); maxY = Math.max(maxY, p[1]!); }
      if (Math.max(maxX - minX, maxY - minY) < minSpanDeg || maxY < MAP_SOUTH) continue;
      let d = "";
      let last: number[] | null = null;
      for (const p of ring) {
        if (last && Math.abs(p[0]! - last[0]!) < stepDeg && Math.abs(p[1]! - last[1]!) < stepDeg) continue;
        const [x, y] = project(Math.max(-180, Math.min(180, p[0]!)), p[1]!);
        d += `${d ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
        last = p;
      }
      if (d) parts.push(`${d}Z`);
    }
  }
  cached = parts.join("");
  return cached;
}

export interface Box { x: number; y: number; w: number; h: number }

/** View box around a set of airports with a margin, no smaller than `minW` by `minW / 2`, inside the world box. */
export function boxAround(airports: readonly Pick<Airport, "lat" | "lon">[], margin = 6, minW = 40): Box {
  if (airports.length === 0) return WORLD_BOX;
  const xs = airports.map((a) => project(a.lon, a.lat)[0]);
  const ys = airports.map((a) => project(a.lon, a.lat)[1]);
  let x0 = Math.min(...xs) - margin, x1 = Math.max(...xs) + margin, y0 = Math.min(...ys) - margin, y1 = Math.max(...ys) + margin;
  const grow = (a: number, b: number, min: number): [number, number] => (b - a >= min ? [a, b] : [(a + b) / 2 - min / 2, (a + b) / 2 + min / 2]);
  [x0, x1] = grow(x0, x1, minW);
  [y0, y1] = grow(y0, y1, minW / 2);
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(WORLD_BOX.w, x1); y1 = Math.min(WORLD_BOX.h, y1);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** View box of each continent's candidates (continents without candidates are absent). */
export function continentBoxes(hubs: readonly Airport[]): Map<Continent, Box> {
  const by = new Map<Continent, Airport[]>();
  for (const h of hubs) {
    const c = continentOf(h.country);
    if (c === "Other") continue;
    by.set(c, [...(by.get(c) ?? []), h]);
  }
  return new Map(CONTINENT_ORDER.filter((c) => by.has(c)).map((c) => [c, boxAround(by.get(c)!)]));
}

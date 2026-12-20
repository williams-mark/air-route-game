// Start screen: pick the home airport on a world map. Click a dot; the continent chips zoom in where dots crowd (Europe).
// The list below the map stays for keyboard and screen-reader use.
import { useMemo, useState, type MouseEvent } from "react";
import type { Airport } from "@arg/contracts";
import { countryName, type Continent } from "../routes/geoNames";
import { continentBoxes, landPath, project, WORLD_BOX, type Box } from "./startMap";

/** Rendered width the dot sizes are tuned for (the start card is about 30rem wide). */
const MAP_PX = 470;

export const hubLabel = (h: Airport): string => `${h.id} · ${h.city}, ${h.country === "US" ? h.region : countryName(h.country)}`;

export function StartHubMap({ hubs, value, onChange }: { hubs: readonly Airport[]; value: string; onChange: (id: string) => void }) {
  const land = useMemo(() => landPath(), []);
  const boxes = useMemo(() => continentBoxes(hubs as Airport[]), [hubs]);
  const [zoom, setZoom] = useState<Continent | "World">("World");
  const [hover, setHover] = useState<string | null>(null);
  const box: Box = zoom === "World" ? WORLD_BOX : boxes.get(zoom) ?? WORLD_BOX;
  // Sizes in screen pixels, converted to map units for the current zoom.
  const u = Math.max(box.w / MAP_PX, box.h / (MAP_PX * (WORLD_BOX.h / WORLD_BOX.w)));
  const selected = hubs.find((h) => h.id === value);
  const hovered = hubs.find((h) => h.id === hover);
  // Largest airports draw last (on top) and a little bigger; the chosen one goes on top of everything.
  const order = [...hubs.keys()].reverse();
  // Hit areas overlap where airports crowd (London, New York): pick the nearest dot to the pointer, not the topmost circle.
  const nearest = (e: MouseEvent<SVGSVGElement>): string | null => {
    const m = e.currentTarget.getScreenCTM();
    if (!m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let best: string | null = null;
    let bestD = (10 * u) ** 2;
    for (const h of hubs) {
      const [x, y] = project(h.lon, h.lat);
      const d = (x - pt.x) ** 2 + (y - pt.y) ** 2;
      if (d < bestD) { bestD = d; best = h.id; }
    }
    return best;
  };
  // Zooming to a continent is a choice of region: if the home airport is off that map, move it to the region's largest hub
  // (hubs arrive largest first), so the map and the Home airport list never disagree.
  const pickInside = (c: Continent | "World") => {
    if (c === "World") return;
    const bx = boxes.get(c);
    if (!bx) return;
    const inside = (h: Airport) => { const [x, y] = project(h.lon, h.lat); return x >= bx.x && x <= bx.x + bx.w && y >= bx.y && y <= bx.y + bx.h; };
    if (selected && inside(selected)) return;
    const top = hubs.find(inside);
    if (top) onChange(top.id);
  };
  return (
    <div className="start-map">
      <div className="start-map-zoom" role="group" aria-label="Zoom the map">
        {(["World", ...boxes.keys()] as const).map((c) => (
          <button key={c} type="button" aria-pressed={zoom === c} onClick={() => { setZoom(c); pickInside(c); }}>{c}</button>
        ))}
      </div>
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label={`World map of home airports${selected ? `; ${hubLabel(selected)} chosen` : ""}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const id = nearest(e); if (id !== hover) setHover(id); }}
        onClick={(e) => { const id = nearest(e); if (id) onChange(id); }}>
        <rect x={0} y={0} width={WORLD_BOX.w} height={WORLD_BOX.h} className="sea" />
        <path d={land} className="land" strokeWidth={0.6 * u} />
        {order.map((i) => {
          const h = hubs[i]!;
          if (h.id === value) return null;
          const [x, y] = project(h.lon, h.lat);
          const r = (i < 25 ? 3.4 : i < 75 ? 2.7 : 2.1) * u;
          return (
            <g key={h.id} data-id={h.id} className={`hub${h.id === hover ? " hover" : ""}`}>
              <circle cx={x} cy={y} r={8 * u} className="hit" />
              <circle cx={x} cy={y} r={r} strokeWidth={0.9 * u} />
            </g>
          );
        })}
        {selected && (() => {
          const [x, y] = project(selected.lon, selected.lat);
          return (
            <g className="hub on" aria-hidden="true">
              <circle cx={x} cy={y} r={9 * u} className="ring" strokeWidth={1.6 * u} />
              <circle cx={x} cy={y} r={4.6 * u} strokeWidth={1.2 * u} />
            </g>
          );
        })()}
      </svg>
      <p className="start-map-pick" aria-hidden="true">{hovered ? <><b>{hovered.id}</b> {hubLabel(hovered).slice(hovered.id.length + 3)}</> : "Click a city to make it your home airport."}</p>
    </div>
  );
}

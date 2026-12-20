import type { Map as MLMap, StyleSpecification } from "maplibre-gl";
import landRaw from "./land.json";
import { splitAtAntimeridian } from "./antimeridian";
import type { MapColors } from "./colors";

/** Land with the polygons that cross the 180th meridian split there (else the globe shades a ring of ocean in the north). */
const land = splitAtAntimeridian(landRaw as never as { features: never[] });

/** Fully offline style: background + bundled GeoJSON land. No tiles, no glyphs, no sprites. Every land polygon is drawn in the playable style. */
export function buildStyle(c: MapColors): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sources: { land: { type: "geojson", data: land as never } },
    layers: [
      { id: "water", type: "background", paint: { "background-color": c.water } },
      // Diorama only: the land tile's edge, the same shapes pushed down the screen so each coast stands on a visible side.
      { id: "land-side", type: "fill", source: "land", layout: { visibility: c.diorama ? "visible" : "none" },
        paint: { "fill-color": c.landSide, "fill-translate": [0, 6], "fill-translate-anchor": "viewport" } },
      { id: "land-glow", type: "line", source: "land", paint: { "line-color": c.coastGlow, ...glow(c.diorama) } },
      { id: "land-focus", type: "fill", source: "land", paint: { "fill-color": c.landFocus } },
      { id: "land-border", type: "line", source: "land",
        paint: { "line-color": c.landBorder, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 8, 1.4] } },
    ],
  };
}

/** The coast line: a soft glow in the flat looks, a crisp beach in the diorama. */
function glow(diorama: boolean) {
  return diorama
    ? { "line-width": 6, "line-blur": 0, "line-opacity": 1 }
    : { "line-width": 7, "line-blur": 8, "line-opacity": 0.55 };
}

/**
 * A 96 px sea tile (drawn at twice that for sharp screens) with two small wave marks, staggered so the repeat does not read as
 * rows. MapLibre paints a pattern instead of the colour, so the tile carries the water colour too.
 */
function waveTile(water: string, wave: string): ImageData | null {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 192;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = water;
  g.fillRect(0, 0, 192, 192);
  g.strokeStyle = wave;
  g.lineWidth = 3.4;
  g.lineCap = "round";
  for (const [x, y] of [[26, 52], [122, 148]] as const) {
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 7, y - 7, x + 14, y);
    g.quadraticCurveTo(x + 21, y + 7, x + 28, y);
    g.stroke();
  }
  return g.getImageData(0, 0, 192, 192);
}

/** Wave marks on the water in the model look; plain colour otherwise. */
function applyWaves(map: MLMap, c: MapColors): void {
  const tile = c.wave ? waveTile(c.water, c.wave) : null;
  if (!tile) { map.setPaintProperty("water", "background-pattern", undefined); return; }
  if (map.hasImage("waves")) map.updateImage("waves", tile);
  else map.addImage("waves", tile, { pixelRatio: 2 });
  map.setPaintProperty("water", "background-pattern", "waves");
}

export function applyStyleColors(map: MLMap, c: MapColors): void {
  if (!map.getLayer("water")) return;
  map.setPaintProperty("water", "background-color", c.water);
  applyWaves(map, c);
  map.setLayoutProperty("land-side", "visibility", c.diorama ? "visible" : "none");
  map.setPaintProperty("land-side", "fill-color", c.landSide);
  map.setPaintProperty("land-glow", "line-color", c.coastGlow);
  for (const [k, v] of Object.entries(glow(c.diorama))) map.setPaintProperty("land-glow", k, v);
  map.setPaintProperty("land-focus", "fill-color", c.landFocus);
  map.setPaintProperty("land-border", "line-color", c.landBorder);
}

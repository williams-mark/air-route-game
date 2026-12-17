import { IconLayer, PathLayer, PolygonLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer, type TextLayerProps } from "@deck.gl/layers";
import type { Layer } from "@deck.gl/core";
import type { Airport } from "@arg/contracts";
import type { MapColors } from "./colors";
import { aircraftAt, type AircraftPos, type MapModel, type RouteGeo } from "./model";
import { routePath } from "./geo";
import type { ProfitTier, Rgba } from "./types";

export type ZoomBand = "far" | "mid" | "near";
export const MID_ZOOM = 4.7;
export const NEAR_ZOOM = 7.6;
export const bandOf = (z: number): ZoomBand => (z < MID_ZOOM ? "far" : z < NEAR_ZOOM ? "mid" : "near");

const SPRITE = (() => {
  const plane = `<path fill="#fff" d="M32 4c2.4 0 4.2 2.4 4.2 5.4v15.6l22.6 13.8v5.9L36.2 38v12.4l6.2 4.6v4.3L32 56l-10.4 3.3V55l6.2-4.6V38L5.2 44.7v-5.9L27.8 25V9.4C27.8 6.4 29.6 4 32 4z"/>`;
  const glyph = `<g transform="translate(64 0)" fill="none" stroke="#fff" stroke-linecap="round"><circle cx="32" cy="32" r="23" stroke-width="6"/><path stroke-width="5" d="M32 14v36M16.4 23l31.2 18M16.4 41l31.2-18"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="64" viewBox="0 0 128 64">${plane}${glyph}</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
})();
const ICONS = {
  plane: { x: 0, y: 0, width: 64, height: 64, mask: true },
  glyph: { x: 64, y: 0, width: 64, height: 64, mask: true },
};

/** The live camera, for pieces drawn a set number of pixels from a map point (the model look's toy planes and pin heads). */
export interface ScreenFrame {
  project: (lon: number, lat: number) => { x: number; y: number };
  unproject: (x: number, y: number) => [number, number];
}

const wrapLon = (d: number) => ((d + 540) % 360) - 180;
/** True when the map point lands within 1.5 px of screen point (x, y). Off the globe's edge, unproject returns the horizon instead. */
const lands = (f: ScreenFrame, p: [number, number], x: number, y: number) => { const q = f.project(p[0], p[1]); return Math.abs(q.x - x) < 1.5 && Math.abs(q.y - y) < 1.5; };

/**
 * Map point at a pixel offset from (lon, lat). Four unprojections, 12 px out on each side, give the local screen-to-map scale, and
 * every offset uses it: a toy plane is about 22 px across, small enough for the straight-line estimate, and it costs a few camera
 * calls per plane rather than a few per point. Null near the globe's edge (any probe falls off it), where the surface turns away
 * too fast for the estimate. The result stays on the globe surface (path, polygon and disc layers draw there; icon layers do not).
 */
export function offsetFrom(f: ScreenFrame, lon: number, lat: number): ((dx: number, dy: number) => [number, number]) | null {
  const s = f.project(lon, lat), r = 12;
  const probes = ([[r, 0], [-r, 0], [0, r], [0, -r]] as const).map(([dx, dy]) => f.unproject(s.x + dx, s.y + dy));
  if (!probes.every((p, i) => lands(f, p, s.x + (i === 0 ? r : i === 1 ? -r : 0), s.y + (i === 2 ? r : i === 3 ? -r : 0)))) return null;
  const [e, w, so, n] = probes as [[number, number], [number, number], [number, number], [number, number]];
  const lx = wrapLon(e[0] - w[0]) / (2 * r), ax = (e[1] - w[1]) / (2 * r), ly = wrapLon(so[0] - n[0]) / (2 * r), ay = (so[1] - n[1]) / (2 * r);
  return (dx, dy) => [lon + lx * dx + ly * dy, lat + ax * dx + ay * dy];
}

/** How far a model-look airport pin's head stands above its point, in pixels: the largest head radius in the band plus a stem
 *  about 6 px long. */
export const pinLift = (band: ZoomBand) => (band === "far" ? 13 : band === "mid" ? 12 : 15);

/**
 * Model look: where each airport pin's head goes, straight above its point on screen. An airport left out (its head would fall
 * off the globe's edge) keeps its head on the point. `AirMap` works these out with the labels, so a label always sits by its head.
 */
export function pinHeads(airports: Airport[], band: ZoomBand, f: ScreenFrame): Map<string, [number, number]> {
  const lift = pinLift(band), out = new Map<string, [number, number]>();
  for (const a of airports) {
    const s = f.project(a.lon, a.lat), h = f.unproject(s.x, s.y - lift);
    if (lands(f, h, s.x, s.y - lift)) out.set(a.id, [a.lon + wrapLon(h[0] - a.lon), h[1]]);
  }
  return out;
}

const tierColor = (c: MapColors, t: ProfitTier): Rgba => c[t];
const withA = (c: Rgba, a: number): Rgba => [c[0], c[1], c[2], a];

export interface LayerInput {
  model: MapModel;
  colors: MapColors;
  band: ZoomBand;
  selectedRoute: string | null;
  selectedAirport: string | null;
  /** Draw only the routes touching this airport (absent or null = every route). */
  focusAirport?: string | null;
  /** Airport ids whose label survived screen-space decluttering (null = show all). */
  labelIds: Set<string> | null;
  /** Airport ids that survived level-of-detail selection (null = apply the simple hub rule). */
  markerIds?: Set<string> | null;
  /** True when the caller draws airport labels itself (HTML over the map); the text layer is then left out. */
  domLabels?: boolean;
  /** False for a point behind the globe; such markers are left out (absent = everything is visible). */
  visible?: (lon: number, lat: number) => boolean;
  /** Show every airport even in the far band (route creation: all airports are clickable). */
  allAirports?: boolean;
  /** Model look (`colors.diorama`): pin heads from `pinHeads`. With them, airports are drawn as pins standing on their point. */
  pinHeads?: Map<string, [number, number]> | null;
}

/**
 * Globe rendering. Everything deck.gl draws skips the depth test: geometry on the surface fights the globe for depth, and a
 * screen-facing marker would be cut by the sphere. What lies behind the globe is removed from the data instead: points by the
 * caller (`AirMap`, `transform.isLocationOccluded`), lines by `clipPaths`, which keeps only the runs of points in view.
 */
const ON_TOP = { depthCompare: "always" } as const;

/**
 * Route line width in pixels by weekly frequency: a third of the earlier width (owner, 23 Nov 2026), the same at every zoom. Every
 * route is always drawn as itself; the far-zoom hub "corridors" that used to replace a big network are gone.
 */
/** Pixel width by weekly frequency. The 1.5 px floor keeps a thin own route above the thickest rival line (1 px; deep dive #26) and keeps its colour readable inside the halo on the light map (review D #3). */
export const routeWidth = (freq: number) => Math.max(1.5, Math.min(2.4, (1 + Math.sqrt(freq) * 0.75) / 3));

/** Layers that only change with zoom band, data, colours or selection (not with simTime). */
export function buildStaticLayers(inp: LayerInput): Layer[] {
  const { model, colors: c, band, selectedRoute, selectedAirport, focusAirport, labelIds, allAirports, markerIds } = inp;
  const layers: Layer[] = [];
  const alpha = 225;
  const far = band === "far";
  // With a city in focus only the routes touching it are drawn (owner, 23 Nov 2026).
  const drawn = focusAirport ? model.routes.filter((g) => g.o.id === focusAirport || g.d.id === focusAirport) : model.routes;
  const routes = clipPaths(drawn, inp.visible);
  // Losing routes are dashed as well as red, so the state does not rest on colour alone (deep dive #27). The dash pieces keep their
  // route, so hover and click on the "routes" layer still find it.
  const lines = routes.flatMap((g) => (g.route.tier === "loss" ? dashPath(g.path, 3, 2).map((path) => ({ ...g, path })) : [g]));
  const sel = selectedRoute ? routes.filter((g) => g.route.id === selectedRoute) : [];
  layers.push(
    new PathLayer<RouteGeo>({
      id: "route-casing", parameters: ON_TOP, data: routes, getPath: (d) => d.path, getColor: c.casing,
      // A wider casing than before haloes the player's own network against the faded rival lines (deep dive #26).
      getWidth: (d) => routeWidth(d.route.weeklyFrequency) + 1.4, widthUnits: "pixels", capRounded: true, jointRounded: true,
      // Pickable so the gaps of a dashed (losing) route still hover and click: the casing runs unbroken under the dashes.
      pickable: true, updateTriggers: { getColor: [c] },
    }),
    new PathLayer<RouteGeo>({
      id: "selected-route", parameters: ON_TOP, data: sel, getPath: (d) => d.path, getColor: withA(c.select, 255),
      getWidth: (d) => routeWidth(d.route.weeklyFrequency) + 3, widthUnits: "pixels", capRounded: true, jointRounded: true,
      pickable: false, updateTriggers: { getColor: [c] },
    }),
    new PathLayer<RouteGeo>({
      id: "routes", parameters: ON_TOP, data: lines, getPath: (d) => d.path,
      getColor: (d) => withA(tierColor(c, d.route.tier), d.route.tier === "planned" ? alpha - 40 : alpha),
      getWidth: (d) => routeWidth(d.route.weeklyFrequency), widthUnits: "pixels", capRounded: true, jointRounded: true,
      pickable: true, autoHighlight: true, highlightColor: [255, 255, 255, 80], updateTriggers: { getColor: [c] },
    }),
  );

  const shown: Airport[] = markerIds ? model.airports.filter((a) => markerIds.has(a.id)) : far && !allAirports ? model.airports.filter((a) => model.hubs.has(a.id)) : model.airports;
  const selAp0 = selectedAirport ? model.byId.get(selectedAirport) : undefined;
  const selAp = selAp0 && (!inp.visible || inp.visible(selAp0.lon, selAp0.lat)) ? selAp0 : undefined;
  // Icon and text layers do not draw on the globe (deck.gl interleaved in MapLibre 5), so airports are always discs here and
  // `AirMap` draws the labels as HTML (`domLabels`).
  const showGlyph = false as boolean;
  const near = band === "near";
  const isHub = (a: Airport) => model.hubs.has(a.id);
  // Model look: each airport is a map pin, its head lifted above the point on a stem, a shadow where the stem meets the table.
  // Routes still end at the point, like string between pins on a board. Heads move with the camera (rebuilt with the markers).
  const heads = c.diorama ? inp.pinHeads : null;
  const headOf = (a: Airport): [number, number] => heads?.get(a.id) ?? [a.lon, a.lat];
  if (heads) {
    layers.push(
      new ScatterplotLayer<Airport>({
        id: "airport-pin-foot", parameters: ON_TOP, billboard: true, data: shown, getPosition: (a) => [a.lon, a.lat],
        getRadius: 2.6, radiusUnits: "pixels", getFillColor: withA(c.airportStroke, 80), pickable: false, updateTriggers: { getFillColor: [c] },
      }),
      new PathLayer<Airport>({
        id: "airport-pin-stem", parameters: ON_TOP, data: shown, getPath: (a) => [[a.lon, a.lat], headOf(a)], getColor: c.airportStroke,
        getWidth: 2, widthUnits: "pixels", capRounded: true, pickable: false, updateTriggers: { getColor: [c], getPath: [heads] },
      }),
    );
  }

  layers.push(
    new ScatterplotLayer<Airport>({
      id: "airport-select", parameters: ON_TOP, billboard: true, data: selAp ? [selAp] : [], getPosition: headOf,
      getRadius: near ? 16 : 12, radiusUnits: "pixels", filled: false, stroked: true, getLineColor: c.airportHub,
      getLineWidth: 2.5, lineWidthUnits: "pixels", updateTriggers: { getLineColor: [c], getRadius: [band], getPosition: [heads] },
    }),
  );
  if (showGlyph) {
    layers.push(
      new IconLayer<Airport>({
        id: "airport-glyph", parameters: ON_TOP, billboard: false, data: shown, iconAtlas: SPRITE, iconMapping: ICONS, getIcon: () => "glyph",
        getPosition: (a) => [a.lon, a.lat], getSize: (a) => (isHub(a) ? 26 : 22), sizeUnits: "pixels",
        getColor: (a) => (isHub(a) ? c.airportHub : c.airportFill), pickable: true, autoHighlight: true,
        highlightColor: [255, 255, 255, 120], updateTriggers: { getColor: [c] },
      }),
    );
  } else {
    layers.push(
      new ScatterplotLayer<Airport>({
        id: "airports", parameters: ON_TOP, billboard: true, data: shown, getPosition: headOf,
        getRadius: (a) => (far && !allAirports ? 7 : far ? (isHub(a) ? 7 : 5) : near ? (isHub(a) ? 9 : 7) : isHub(a) ? 6 : 4.2), radiusUnits: "pixels",
        getFillColor: (a) => (isHub(a) ? c.airportHub : c.airportFill), getLineColor: c.airportStroke,
        getLineWidth: 1.6, lineWidthUnits: "pixels", stroked: true, pickable: true, autoHighlight: true,
        highlightColor: [255, 255, 255, 120], updateTriggers: { getRadius: [band, allAirports], getFillColor: [c], getLineColor: [c], getPosition: [heads] },
      }),
    );
  }

  layers.push(
    new TextLayer<Airport>({
      id: "airport-labels", parameters: ON_TOP, data: labelIds ? shown.filter((a) => labelIds.has(a.id)) : shown, getPosition: (a) => [a.lon, a.lat],
      getText: (a) => labelText(a, band),
      getSize: (a) => (isHub(a) ? 14 : 12), sizeUnits: "pixels", getColor: c.label,
      getPixelOffset: showGlyph ? [20, 0] : [far ? 12 : 9, 0], getTextAnchor: "start", getAlignmentBaseline: "center",
      fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif", fontWeight: 600,
      fontSettings: { sdf: true, buffer: 8, radius: 8 }, outlineWidth: 3.2, outlineColor: c.labelHalo,
      characterSet: "auto", billboard: false, pickable: false,
      updateTriggers: { getColor: [c], getText: [band], getPixelOffset: [band], getSize: [band] },
    } as TextLayerProps<Airport>),
  );
  return inp.domLabels ? layers.filter((l) => l.id !== "airport-labels") : layers;
}

export function buildAircraftLayer(model: MapModel, c: MapColors, band: ZoomBand, simTime: number, visible?: (lon: number, lat: number) => boolean, focusAirport?: string | null, frame?: ScreenFrame): Layer[] {
  const geos = focusAirport ? model.routes.filter((g) => g.o.id === focusAirport || g.d.id === focusAirport) : model.routes;
  const all = aircraftAt(geos, simTime, band === "far" && !focusAirport);
  const data = visible ? all.filter((d) => visible(d.position[0], d.position[1])) : all;
  if (c.diorama && frame) return toyPlaneLayers(data, c, band, frame);
  // A disc, not the plane icon: icon layers do not draw on the globe (see buildStaticLayers).
  return [new ScatterplotLayer<{ position: [number, number] }>({
    id: "aircraft", parameters: ON_TOP, billboard: true, data, getPosition: (d) => d.position,
    getRadius: band === "far" ? 3.2 : 4.2, radiusUnits: "pixels", getFillColor: c.aircraft, getLineColor: c.casing,
    getLineWidth: 1.2, lineWidthUnits: "pixels", stroked: true, pickable: false,
    updateTriggers: { getFillColor: [c], getLineColor: [c] },
  })];
}

/** The airliner from the sprite above as a polygon: nose up, centred, in sprite units (64 to the icon), x right, y down. */
const PLANE: [number, number][] = ([
  [32, 4], [34.6, 4.6], [35.8, 6.6], [36.2, 9.4], [36.2, 25], [58.8, 38.8], [58.8, 44.7], [36.2, 38], [36.2, 50.4], [42.4, 55],
  [42.4, 59.3], [32, 56], [21.6, 59.3], [21.6, 55], [27.8, 50.4], [27.8, 38], [5.2, 44.7], [5.2, 38.8], [27.8, 25], [27.8, 9.4],
  [28.2, 6.6], [29.4, 4.6],
] as [number, number][]).map(([x, y]) => [x - 32, y - 32]);

/**
 * Model look: each aircraft is a toy plane, the airliner silhouette in white with an ink outline and a drop shadow, nose toward
 * its next path point on screen. A polygon rather than an icon: icon layers do not draw on the globe. Rebuilt with the camera,
 * so it keeps the same size in pixels at every zoom.
 */
function toyPlaneLayers(data: AircraftPos[], c: MapColors, band: ZoomBand, frame: ScreenFrame): Layer[] {
  const k = (band === "far" ? 18 : 22) / 53.6; // wingspan in pixels over the sprite's span
  const body: [number, number][][] = [], shadow: [number, number][][] = [];
  for (const d of data) {
    const s = frame.project(d.position[0], d.position[1]), t = frame.project(d.toward[0], d.toward[1]);
    let fx = t.x - s.x, fy = t.y - s.y;
    const len = Math.hypot(fx, fy);
    if (len > 0.01) { fx /= len; fy /= len; } else { const a = (-d.angle * Math.PI) / 180; fx = Math.sin(a); fy = -Math.cos(a); }
    const at = offsetFrom(frame, d.position[0], d.position[1]);
    if (!at) continue; // on the globe's edge
    // Sprite x runs along the right wing (-fy, fx), sprite -y along the nose (fx, fy).
    const px = (x: number, y: number, dy: number) => at((x * -fy - y * fx) * k, (x * fx - y * fy) * k + dy);
    body.push(PLANE.map(([x, y]) => px(x, y, 0)));
    shadow.push(PLANE.map(([x, y]) => px(x, y, 3.5)));
  }
  return [
    new SolidPolygonLayer<[number, number][]>({
      id: "aircraft-shadow", parameters: ON_TOP, data: shadow, getPolygon: (d) => d, getFillColor: withA(c.airportStroke, 70),
      pickable: false, updateTriggers: { getFillColor: [c] },
    }),
    new PolygonLayer<[number, number][]>({
      id: "aircraft", parameters: ON_TOP, data: body, getPolygon: (d) => d, filled: true, stroked: true,
      getFillColor: c.aircraft, getLineColor: c.airportStroke, getLineWidth: 1.6, lineWidthUnits: "pixels", lineJointRounded: true,
      pickable: false, updateTriggers: { getFillColor: [c], getLineColor: [c] },
    }),
  ];
}

export const labelText = (a: Airport, band: ZoomBand) => (band === "near" ? `${a.id}  ${a.name}` : a.id);

/** Greedy screen-space label declutter: higher-priority airports claim space first. */
export function declutterLabels(
  airports: Airport[], rank: ReadonlyMap<string, number>, band: ZoomBand,
  project: (lon: number, lat: number) => { x: number; y: number }, width: number, height: number,
): Set<string> {
  const order = [...airports].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || b.slotsPerHour - a.slotsPerHour);
  const boxes: [number, number, number, number][] = [];
  const keep = new Set<string>();
  const offX = band === "near" ? 20 : band === "far" ? 12 : 9;
  for (const a of order) {
    const p = project(a.lon, a.lat);
    if (p.x < -50 || p.y < -20 || p.x > width + 50 || p.y > height + 20) continue;
    const w = labelText(a, band).length * 7.6 + 6;
    const box: [number, number, number, number] = [p.x - 10, p.y - 10, p.x + offX + w, p.y + 10];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    keep.add(a.id);
  }
  return keep;
}

/** Route-creation preview: dashed great-circle arc plus rings on the chosen ends. Ends may be missing while editing. */
export interface Ghost { a: Airport | null; b: Airport | null }

/** Split a path into dash segments (every other chunk of `on` points, gap `off`). */
export function dashPath(path: [number, number][], on = 3, off = 2): [number, number][][] {
  const out: [number, number][][] = [];
  for (let i = 0; i + 1 < path.length; i += on + off) out.push(path.slice(i, Math.min(path.length, i + on + 1)));
  return out;
}

export function buildGhostLayers(ghost: Ghost, c: MapColors, visible?: (lon: number, lat: number) => boolean): Layer[] {
  const layers: Layer[] = [];
  const ends = [ghost.a, ghost.b].filter((x): x is Airport => !!x && (!visible || visible(x.lon, x.lat)));
  if (ghost.a && ghost.b) {
    const path = routePath(ghost.a.lon, ghost.a.lat, ghost.b.lon, ghost.b.lat, 48);
    const dashes = dashPath(path).filter((d) => !visible || d.every((p) => visible(p[0], p[1])));
    layers.push(
      new PathLayer<[number, number][]>({
        id: "ghost-casing", parameters: ON_TOP, data: dashes, getPath: (d) => d, getColor: c.casing, getWidth: 7, widthUnits: "pixels", capRounded: true, pickable: false,
        updateTriggers: { getColor: [c] },
      }),
      new PathLayer<[number, number][]>({
        id: "ghost-arc", parameters: ON_TOP, data: dashes, getPath: (d) => d, getColor: withA(c.airportHub, 255), getWidth: 3.6, widthUnits: "pixels", capRounded: true, pickable: false,
        updateTriggers: { getColor: [c] },
      }),
    );
  }
  if (ends.length) {
    layers.push(
      new ScatterplotLayer<Airport>({
        id: "ghost-ends", parameters: ON_TOP, billboard: true, data: ends, getPosition: (a) => [a.lon, a.lat], getRadius: 15, radiusUnits: "pixels", filled: true, stroked: true,
        getFillColor: withA(c.airportHub, 70), getLineColor: withA(c.airportHub, 255), getLineWidth: 3, lineWidthUnits: "pixels", pickable: false,
        updateTriggers: { getFillColor: [c], getLineColor: [c] },
      }),
    );
  }
  return layers;
}

/** A rival-served market drawn on the map (fog of war: carriers and seats only). */
export interface RivalMapEdge { a: Airport; b: Airport; path: [number, number][]; carriers: string[]; seats: number }

export function buildRivalEdges(markets: Array<{ origin: string; destination: string; carriers: Array<{ name: string; weeklySeats: number }>; totalWeeklySeats: number }>, airports: Map<string, Airport>): RivalMapEdge[] {
  const out: RivalMapEdge[] = [];
  for (const m of markets) {
    const a = airports.get(m.origin), b = airports.get(m.destination);
    if (!a || !b) continue;
    out.push({ a, b, path: routePath(a.lon, a.lat, b.lon, b.lat, 32), carriers: m.carriers.map((c) => c.name), seats: m.totalWeeklySeats });
  }
  return out;
}

export function buildRivalLayer(edges: RivalMapEdge[], c: MapColors, visible?: Visible): Layer {
  return new PathLayer<RivalMapEdge>({
    id: "rival-routes", parameters: ON_TOP, data: clipPaths(edges, visible), getPath: (d) => d.path, getColor: c.rival,
    getWidth: (d) => Math.max(0.5, Math.min(1.0, (0.8 + Math.sqrt(d.seats / 400)) / 3)), widthUnits: "pixels", capRounded: true, jointRounded: true,
    pickable: true, autoHighlight: true, highlightColor: [255, 255, 255, 60], updateTriggers: { getColor: [c] },
  });
}

type Visible = (lon: number, lat: number) => boolean;

/**
 * Keep only the parts of each line that are in view on the globe: an item wholly in view is returned as is, one that crosses the
 * horizon becomes one copy per visible run of points (so hover and click still find the route), one behind the globe is dropped.
 */
export function clipPaths<T extends { path: [number, number][] }>(items: readonly T[], visible?: Visible): T[] {
  if (!visible) return items as T[];
  const out: T[] = [];
  for (const it of items) {
    const vis = it.path.map((p) => visible(p[0], p[1]));
    if (vis.every(Boolean)) { out.push(it); continue; }
    let start = -1;
    for (let i = 0; i <= vis.length; i++) {
      if (i < vis.length && vis[i]) { if (start < 0) start = i; continue; }
      if (start >= 0 && i - start >= 2) out.push({ ...it, path: it.path.slice(start, i) });
      start = -1;
    }
  }
  return out;
}

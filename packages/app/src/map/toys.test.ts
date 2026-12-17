import { describe, expect, it } from "vitest";
import { airports } from "@arg/data";
import { buildModel, type MapModel } from "./model";
import { buildAircraftLayer, buildStaticLayers, offsetFrom, pinHeads, pinLift, type ScreenFrame } from "./layers";
import type { MapColors } from "./colors";

// Model look pieces (16 Dec 2026): pins, toy planes. A flat test camera: 100 px per degree, north up.
const flat: ScreenFrame = { project: (lon, lat) => ({ x: lon * 100, y: -lat * 100 }), unproject: (x, y) => [x / 100, -y / 100] };
// The same camera with a horizon at 60° N: unproject past it returns the horizon, as the globe does past its edge.
const edged: ScreenFrame = { ...flat, unproject: (x, y) => [x / 100, Math.min(60, -y / 100)] };
const colorsOf = (diorama: boolean) => new Proxy({ diorama } as Partial<MapColors>, { get: (t, k) => (k in t ? t[k as keyof MapColors] : [0, 0, 0, 255]) }) as MapColors;

describe("screen offsets on the map", () => {
  it("turns a pixel offset into a map point with the local scale", () => {
    const at = offsetFrom(flat, 10, 20)!;
    expect(at(5, -3)[0]).toBeCloseTo(10.05);
    expect(at(5, -3)[1]).toBeCloseTo(20.03);
  });
  it("gives up at the globe's edge instead of guessing", () => {
    expect(offsetFrom(edged, 10, 59.95)).toBeNull();
    expect(offsetFrom(edged, 10, 40)).not.toBeNull();
  });
});

describe("airport pins (model look)", () => {
  const lax = airports.find((a) => a.id === "LAX")!;
  it("stands each head straight above its point by the band's lift", () => {
    const h = pinHeads([lax], "mid", flat).get("LAX")!;
    expect(h[0]).toBeCloseTo(lax.lon);
    expect((h[1] - lax.lat) * 100).toBeCloseTo(pinLift("mid"));
  });
  it("keeps a head on its point when the lift would leave the globe", () => {
    const north = { ...lax, id: "NTH", lat: 59.95 };
    expect([...pinHeads([lax, north], "far", edged).keys()]).toEqual(["LAX"]);
  });
  it("draws stems and lifted heads only in the model look", () => {
    const model = buildModel(airports, [{ id: "r0", origin: "LAX", destination: "SFO", weeklyFrequency: 14, tier: "profit" }] as never);
    const shown = model.airports.filter((a) => a.id === "LAX" || a.id === "SFO");
    const heads = pinHeads(shown, "mid", flat);
    const build = (diorama: boolean) => buildStaticLayers({
      model, colors: colorsOf(diorama), band: "mid", selectedRoute: null, selectedAirport: null, labelIds: null,
      markerIds: new Set(["LAX", "SFO"]), domLabels: true, pinHeads: heads,
    });
    const toy = build(true), plain = build(false);
    expect(toy.map((l) => l.id)).toContain("airport-pin-stem");
    expect(plain.map((l) => l.id)).not.toContain("airport-pin-stem");
    const pos = (ls: typeof toy) => { const l = ls.find((x) => x.id === "airports")!; return (l.props as unknown as { getPosition: (a: unknown) => [number, number] }).getPosition(shown[0]); };
    expect(pos(toy)).toEqual(heads.get(shown[0]!.id));
    expect(pos(plain)).toEqual([shown[0]!.lon, shown[0]!.lat]);
  });
});

describe("toy planes (model look)", () => {
  // One aircraft flying east along the equator, a third of the way through its leg.
  const model = { routes: [{ route: { id: "r0" }, o: { id: "A" }, d: { id: "B" }, path: [[0, 0], [10, 0]], aircraft: 1, seed: 0, cycleMin: 300, flightMin: 290, hubToHub: true }] } as unknown as MapModel;
  it("points the nose along the direction of travel, the same size in pixels at any zoom", () => {
    const layers = buildAircraftLayer(model, colorsOf(true), "mid", 100, undefined, null, flat);
    expect(layers.map((l) => l.id)).toEqual(["aircraft-shadow", "aircraft"]);
    const plane = (layers[1]!.props.data as [number, number][][])[0]!;
    const centre = 10 * (100 / 290);
    const nose = plane[0]!; // the sprite's nose, 28 sprite units ahead of its centre
    expect((nose[0] - centre) * 100).toBeCloseTo((28 * 22) / 53.6);
    expect(nose[1]).toBeCloseTo(0);
  });
  it("stays a plain disc in the other looks", () => {
    const layers = buildAircraftLayer(model, colorsOf(false), "mid", 100, undefined, null, flat);
    expect(layers.map((l) => l.id)).toEqual(["aircraft"]);
    expect(layers[0]!.constructor.name).toBe("ScatterplotLayer");
  });
});

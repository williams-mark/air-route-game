import { describe, expect, it } from "vitest";
import { airports } from "@arg/data";
import { hubCandidates } from "@arg/sim";
import { boxAround, continentBoxes, landPath, project, WORLD_BOX } from "./startMap";
import { START_HUB_COUNT } from "./startHubs";

describe("start screen map", () => {
  it("draws land as one compact path", () => {
    const d = landPath();
    expect(d.startsWith("M")).toBe(true);
    expect(d.length).toBeGreaterThan(20_000);
    expect(d.length).toBeLessThan(600_000); // small enough to render on the start screen
    expect(landPath()).toBe(d); // built once
  });

  it("projects into the world box", () => {
    expect(project(-180, 84)).toEqual([0, 0]);
    expect(project(180, -57)).toEqual([360, WORLD_BOX.h]);
  });

  it("every candidate hub sits inside its continent's zoom box", () => {
    const hubs = hubCandidates(airports, START_HUB_COUNT);
    const boxes = continentBoxes(hubs);
    expect([...boxes.keys()]).toContain("Europe");
    expect([...boxes.keys()]).toContain("Africa");
    for (const b of boxes.values()) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(WORLD_BOX.w + 1e-9);
      expect(b.w).toBeGreaterThanOrEqual(40 - 1e-9);
    }
    expect(boxAround([])).toEqual(WORLD_BOX);
  });
});

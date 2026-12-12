import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, startingScenario } from "../index";
import { categoryCovering, categoryOfAircraft, sizeClassName } from "./categories";

const byId = new Map(aircraftTypes.map((t) => [t.id, t]));

describe("starting categories", () => {
  it("are off by default, so the engine's starting state is unchanged", () => {
    expect(startingScenario(airports, aircraftTypes, 2015).planner?.categories).toBeUndefined();
  });

  it("put every starting aircraft in a size-class category, and leave the starting routes on their own type", () => {
    const s = startingScenario(airports, aircraftTypes, 2015, { categories: true });
    const cats = Object.values(s.planner!.categories!);
    expect(cats.length).toBeGreaterThan(0);
    const of = categoryOfAircraft(s.planner, s.world.fleet);
    for (const ac of s.world.fleet) {
      const c = s.planner!.categories![of.get(ac.id)!]!;
      expect(c.name).toBe(sizeClassName(byId.get(ac.typeId)!));
    }
    expect(s.planner!.routeCategory ?? {}).toEqual({});
    // Ids continue from the seeded ones.
    const r = applyCommand(s, { kind: "createCategory", name: "Freighters" });
    expect(r.result).toMatchObject({ ok: true, categoryId: `cat-${cats.length + 1}` });
  });

  it("cover a chosen starting fleet too, and categoryCovering finds them", () => {
    const s = startingScenario(airports, aircraftTypes, 7, { categories: true, startFleet: [["A320", 2], ["B787-9", 1]] });
    expect(categoryCovering(s.planner, "A320")?.name).toBe("Narrowbody");
    expect(categoryCovering(s.planner, "B787-9")?.name).toBe("Widebody");
    expect(categoryCovering(s.planner, "E175")).toBeUndefined();
  });
});

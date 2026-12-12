// Playtest acceptance case (deep dive on 8d01b88): Open Skies, ORD 1979, a new ORD-BOS in the Narrowbody category at 12/wk.
// The planner advertised the whole Trident as free on day zero, then the scheduler quietly cut all three starting routes.
import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { categoryBlockHours, previewNewRoute, protectedFrequency, startingScenario, typeBlockHours } from "../index";

describe("Chicago: plan on commitments and show what a new route displaces", () => {
  const s = startingScenario(airports, aircraftTypes, 1979, { categories: true, hub: "ORD", startYear: 1979, presentYear: 2026, campaignYears: 12, difficulty: "medium", rivalField: "world" });
  const cat = Object.values(s.planner?.categories ?? {})[0]!;
  const typeId = s.world.fleet[0]!.typeId;
  const draft = (f: number) => ({ origin: "ORD", destination: "BOS", weeklyFrequency: f, fares: { Y: 150 }, typeId });
  const name = (id: string) => { const r = s.world.routes.find((x) => x.id === id)!; return r.destination; };

  it("day zero: the category pool counts the starting routes its aircraft fly, like the type pool", () => {
    const pool = categoryBlockHours(s, cat.id, "ORD"), type = typeBlockHours(s, typeId, "ORD");
    expect(type.used).toBeGreaterThan(20);
    expect(pool.used).toBeCloseTo(type.used, 6);
    expect(pool.free).toBeCloseTo(type.free, 6);
  });

  it("12/wk to Boston is capped and lists the cuts to Atlanta, Detroit and Philadelphia", () => {
    const p = previewNewRoute(s, draft(12), s.world.day, cat.id)!;
    expect(p.capped).toBe(true);
    expect(p.displaced.map((d) => `${name(d.routeId)} ${d.before}>${d.after}`)).toEqual(["ATL 3>0", "DTW 3>1", "PHL 3>2"]);
  });

  it("protecting existing flights finds the frequency that cuts nothing, the same as the hours cap", () => {
    const f = protectedFrequency(s, draft(12), { categoryId: cat.id });
    expect(f).toBeGreaterThan(0);
    expect(f).toBe(previewNewRoute(s, draft(12), s.world.day, cat.id)!.achievableFrequency);
    expect(previewNewRoute(s, draft(f), s.world.day, cat.id)!.displaced).toEqual([]);
    expect(previewNewRoute(s, draft(f + 1), s.world.day, cat.id)!.displaced.length).toBeGreaterThan(0);
  });
});

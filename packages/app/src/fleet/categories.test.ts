import { describe, expect, it } from "vitest";
import { byName, categoryCounts, inCategory, seatSplit } from "./categories";
import { buildTypeRows } from "./typeTable";

describe("fleet categories helpers", () => {
  it("seat split is F/J/W/Y", () => {
    expect(seatSplit({ sections: [{ cls: "J", rows: 3, seatsAcross: 4, pitchIn: 38 }, { cls: "Y", rows: 25, seatsAcross: 6, pitchIn: 30 }] })).toBe("0/12/0/150");
    expect(seatSplit(undefined)).toBe("–");
  });
  it("category filter: all, none, one category", () => {
    const cats = new Map([["a1", "cat-1"]]);
    expect(inCategory("a1", "all", cats)).toBe(true);
    expect(inCategory("a1", "cat-1", cats)).toBe(true);
    expect(inCategory("a2", "none", cats)).toBe(true);
    expect(inCategory("a1", "none", cats)).toBe(false);
  });
  it("type rows and names sort A-Z with numbers in natural order", () => {
    expect(["A321ceo", "A320neo", "B737-800", "A320ceo", "A220-100"].sort(byName)).toEqual(["A220-100", "A320ceo", "A320neo", "A321ceo", "B737-800"]);
    const item = (id: string, typeId: string, typeName: string) => ({ id, typeId, typeName, status: "active" }) as never;
    const rows = buildTypeRows([item("1", "A320", "A320ceo"), item("2", "B738", "B737-800"), item("3", "A320N", "A320neo")], "all", () => ({ available: 0, used: 0, free: 0 }));
    expect(rows.map((r) => r.typeName)).toEqual(["A320ceo", "A320neo", "B737-800"]);
  });
  it("aircraft per category follow the hub filter (no hub set = home hub)", () => {
    const fleet = [{ id: "a", hub: "IAH" }, { id: "b", hub: "IAH" }, { id: "c", hub: "DEN" }, { id: "d" }, { id: "e", hub: "IAH" }];
    const cats = new Map([["a", "nb"], ["b", "nb"], ["c", "nb"], ["d", "nb"], ["e", "wb"]]);
    expect([...categoryCounts(fleet, cats, "all", "ORD")]).toEqual([["nb", 4], ["wb", 1]]);
    expect([...categoryCounts(fleet, cats, "IAH", "ORD")]).toEqual([["nb", 2], ["wb", 1]]);
    expect([...categoryCounts(fleet, cats, "ORD", "ORD")]).toEqual([["nb", 1]]);
  });
});

describe("category defaults (orders and routes go into a category)", async () => {
  const { aircraftTypes, airports } = await import("@arg/data");
  const { applyCommand, startingScenario } = await import("@arg/sim");
  const { adoptTypeCommand, defaultCategoryFor, suggestCategoryName } = await import("./categories");
  const t = (id: string) => aircraftTypes.find((x) => x.id === id)!;
  const start = startingScenario(airports, aircraftTypes, 7, { categories: true, startFleet: [["A320", 2]] });

  it("defaults a type to the category its aircraft are in, else one named after its size class", () => {
    expect(defaultCategoryFor(start, t("A320"))?.name).toBe("Narrowbody");
    expect(defaultCategoryFor(start, t("A321"))?.name).toBe("Narrowbody"); // same class, not yet listed
    expect(defaultCategoryFor(start, t("B787-9"))).toBeUndefined();
    expect(defaultCategoryFor(null, t("A320"))).toBeUndefined();
  });

  it("suggests a free name", () => {
    expect(suggestCategoryName(start, t("B787-9"), "787-9")).toBe("Widebody");
    expect(suggestCategoryName(start, t("A321"), "A321")).toBe("Narrowbody A321");
  });

  it("an existing category adopts a type nobody claims, and leaves a claimed one alone", () => {
    const cat = Object.values(start.planner!.categories!)[0]!;
    expect(adoptTypeCommand(start, cat.id, "A320")).toBeNull();
    const cmd = adoptTypeCommand(start, cat.id, "A321");
    expect(cmd).toEqual({ kind: "updateCategory", categoryId: cat.id, autoTypeIds: ["A320", "A321"] });
    const next = applyCommand(start, cmd!).state;
    expect(adoptTypeCommand(next, cat.id, "A321")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { runDays, startingScenario } from "../index";

// Deep dive on 8d01b88: three years into Open skies (1979, ORD, medium) 43 of 50 world-field airlines had never flown. Two causes:
// the rival step counted weeks from 2015, so before 2015 every `week > 0` guard failed and no airline ever decided anything; and
// rivals sized entries on undated (2015) demand, so in 1979 they planned their maximum frequency, flew at 38% load and found
// nothing that paid.
describe("world field in a pre-2015 start", () => {
  const start = startingScenario(airports, aircraftTypes, 1979, { categories: true, hub: "ORD", startYear: 1979, presentYear: 2026, campaignYears: 12, difficulty: "medium", rivalField: "world" });
  const flying = (s: typeof start) => s.rivals!.airlines.filter((a) => a.status === "active" && a.routes.length > 0).length;
  const routes = (s: typeof start) => s.rivals!.airlines.reduce((n, a) => n + (a.status === "active" ? a.routes.length : 0), 0);

  it("most airlines find a starting network that pays", () => {
    expect(flying(start)).toBeGreaterThanOrEqual(25);
  });

  it("rivals make decisions before 2015: the field grows and makes news in its first year", () => {
    const later = runDays(start, 364);
    expect(later.rivals!.news.length).toBeGreaterThan(0);
    expect(routes(later)).toBeGreaterThan(routes(start) * 1.2);
    expect(flying(later)).toBeGreaterThanOrEqual(40);
  }, 120_000);
});

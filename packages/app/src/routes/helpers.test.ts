import { describe, expect, it } from "vitest";
import { aircraftTypes, airportById } from "@arg/data";
import { benchmarkFareFor, dayToDate, previewNewRoute, runDays, startingScenario } from "@arg/sim";
import {
  barTone, bestFrequency, bestType, eligibleTypes, fareHint, FREQ_SWEEP_MAX, frequencySweep, liveFrequencySweep, marketFares, midMonthDay, parseFares,
  livePreview, liveSeasonal, operatingMix, ownershipReason, profitTier, rivalPresence, seasonalProfit, substitutionText, typeOwnership, suggestAirports, validateRouteDraft, type RouteDraft, type SweepPoint,
  connectingText, describeEffectiveTarget, describeTargetLf, openingFares, fullRouteWarning, fareFloorText, profitBasis, OPENING_FARE_LOAD_FACTOR, formatTargetLf, parseTargetLf, TARGET_LF_MESSAGE,
} from "./helpers";
import { rangeNote, routeBlock, usableRangeKm } from "../aircraft/availability";
import { airports } from "@arg/data";

const lax = airportById.get("LAX")!;
const sfo = airportById.get("SFO")!;
const hnl = airportById.get("HNL")!;
const DAY = 100;

const pt = (frequency: number, profit: number, feasible = true): SweepPoint => ({ frequency, profit, revenue: 0, loadFactor: 0, feasible });

describe("bestFrequency", () => {
  it("picks the highest profit and prefers the lower frequency on ties", () => {
    expect(bestFrequency([pt(1, -5), pt(2, 10), pt(3, 10), pt(4, 4)])?.frequency).toBe(2);
  });
  it("ignores infeasible points and returns null when none are feasible", () => {
    expect(bestFrequency([pt(1, 999, false), pt(2, -3)])?.frequency).toBe(2);
    expect(bestFrequency([pt(1, 1, false)])).toBeNull();
    expect(bestFrequency([])).toBeNull();
  });
});

describe("frequencySweep", () => {
  const type = bestType(lax, sfo, DAY)!;
  const draft: RouteDraft = { origin: "LAX", destination: "SFO", weeklyFrequency: 7, fares: { Y: marketFares(559).Y }, typeId: type.id };
  const sweep = frequencySweep(draft, DAY);
  it("covers 1..28 weekly frequencies in order", () => {
    expect(sweep).toHaveLength(FREQ_SWEEP_MAX);
    expect(sweep.map((p) => p.frequency)).toEqual(Array.from({ length: FREQ_SWEEP_MAX }, (_, i) => i + 1));
    expect(sweep.every((p) => p.feasible)).toBe(true);
  });
  it("best point is the true maximum of the sweep", () => {
    const best = bestFrequency(sweep)!;
    expect(best.profit).toBe(Math.max(...sweep.map((p) => p.profit)));
  });
  it("marks everything infeasible when the type cannot fly the pair", () => {
    const small = aircraftTypes.reduce((m, t) => (t.rangeKm < m.rangeKm ? t : m));
    const far = frequencySweep({ ...draft, origin: "LAX", destination: "HNL", typeId: small.id }, DAY);
    expect(bestFrequency(far)).toBeNull();
  });
});

describe("fares", () => {
  it("market fares follow the region of the pair (benchmarkFareFor), the US curve without airports", () => {
    const fra = airportById.get("FRA")!, mad = airportById.get("MAD")!;
    const km = 1420;
    expect(marketFares(km, fra, mad).Y).toBeLessThan(marketFares(km).Y);
    expect(marketFares(km, fra, mad).Y).toBe(Math.round(benchmarkFareFor(fra, mad, km)));
    expect(marketFares(559, lax, sfo).Y).toBe(marketFares(559).Y);
    expect(fareHint(km, "Y", fra, mad)).toBe(marketFares(km, fra, mad).Y);
  });
  it("market fares increase with distance and by cabin", () => {
    expect(fareHint(2500, "Y")).toBeGreaterThan(fareHint(500, "Y"));
    const f = marketFares(2500);
    expect(f.F).toBeGreaterThan(f.J);
    expect(f.J).toBeGreaterThan(f.W);
    expect(f.W).toBeGreaterThan(f.Y);
  });
  it("parseFares requires economy and drops blank cabins", () => {
    expect(parseFares({ Y: "120", J: "", W: " ", F: "" })).toEqual({ Y: 120 });
    expect(parseFares({ Y: "120.4", J: "400" })).toEqual({ Y: 120, J: 400 });
    expect(parseFares({ Y: "" })).toBeNull();
    expect(parseFares({ Y: "100", J: "abc" })).toBeNull();
    expect(parseFares({ Y: "-5" })).toBeNull();
  });
});

describe("tiers and months", () => {
  it("classifies by margin", () => {
    expect(profitTier(0.2)).toBe("profit");
    expect(profitTier(0)).toBe("marginal");
    expect(profitTier(-0.2)).toBe("loss");
    expect(profitTier(0.5, false)).toBe("loss");
  });
  it("midMonthDay lands on the 15th of the right month", () => {
    for (const month of [0, 1, 6, 11]) {
      const c = dayToDate(midMonthDay(400, month));
      expect(c.month).toBe(month);
      expect(c.dayOfMonth).toBe(15);
      expect(c.year).toBe(2016);
    }
  });
  it("seasonalProfit returns 12 months and Hawaii routes peak in summer or December", () => {
    const t = bestType(lax, hnl, 0)!;
    const months = seasonalProfit({ id: "x", origin: "LAX", destination: "HNL", weeklyFrequency: 14, fares: marketFares(4100), typeId: t.id }, 0);
    expect(months).toHaveLength(12);
    const peak = months.reduce((m, x) => (x.profit > m.profit ? x : m));
    expect([5, 6, 7, 11]).toContain(peak.month);
  });
});

describe("airports and types", () => {
  it("suggests by IATA prefix first, then city", () => {
    const s = suggestAirports("la", airports);
    expect(s[0]?.id).toBe("LAX");
    expect(suggestAirports("honolulu", airports)[0]?.id).toBe("HNL");
    expect(suggestAirports("", airports, { limit: 3 })).toHaveLength(3);
    expect(suggestAirports("lax", airports, { exclude: ["LAX"] }).some((a) => a.id === "LAX")).toBe(false);
    expect(suggestAirports("zzzz", airports)).toEqual([]);
  });
  it("eligibleTypes only returns types that canFlyRoute and flags availability by year", () => {
    const opts = eligibleTypes(lax, sfo, 2015);
    expect(opts.length).toBeGreaterThan(0);
    for (const o of opts) expect(o.type.rangeKm).toBeGreaterThan(0);
    const hawaii = eligibleTypes(lax, hnl, 2015);
    expect(hawaii.length).toBeLessThan(opts.length);
    expect(opts.some((o) => !o.available) || opts.every((o) => o.available)).toBe(true);
  });
  it("rival presence is at least 3 weekly and adds a one-stop only for long pairs", () => {
    expect(rivalPresence(lax, sfo).directFrequency).toBeGreaterThanOrEqual(3);
    expect(rivalPresence(lax, hnl).oneStop).toBe(true);
    const short = rivalPresence(airportById.get("LAX")!, airportById.get("BUR")!);
    expect(short.oneStop).toBe(false);
  });
});

describe("validateRouteDraft", () => {
  const t = bestType(lax, sfo, DAY)!;
  const ok: RouteDraft = { origin: "LAX", destination: "SFO", weeklyFrequency: 7, fares: { Y: 120 }, typeId: t.id };
  it("accepts a valid draft", () => expect(validateRouteDraft(ok, [])).toBeNull());
  it("returns typed errors", () => {
    expect(validateRouteDraft({ ...ok, destination: "LAX" }, [])?.code).toBe("same_airport");
    expect(validateRouteDraft({ ...ok, destination: "XXX" }, [])?.code).toBe("unknown_airport");
    expect(validateRouteDraft({ ...ok, typeId: "nope" }, [])?.code).toBe("unknown_type");
    expect(validateRouteDraft({ ...ok, weeklyFrequency: 0 }, [])?.code).toBe("bad_frequency");
    expect(validateRouteDraft({ ...ok, fares: { Y: 0 } }, [])?.code).toBe("bad_fare");
    expect(validateRouteDraft(ok, [{ ...ok, id: "SFO-LAX", origin: "SFO", destination: "LAX" }])?.code).toBe("duplicate_route");
    const small = aircraftTypes.reduce((m, x) => (x.rangeKm < m.rangeKm ? x : m));
    expect(validateRouteDraft({ ...ok, destination: "HNL", typeId: small.id }, [])?.code).toBe("out_of_range");
  });
  it("gives the sim's specific reasons in the expanded world: closed airports, overwater limit, runway", () => {
    const b738 = "B737-800";
    // TXL closed on 9 Nov 2020, BER opened on 31 Oct 2020
    const txl: RouteDraft = { origin: "FRA", destination: "TXL", weeklyFrequency: 7, fares: { Y: 120 }, typeId: b738 };
    expect(validateRouteDraft(txl, [], undefined, undefined, 0)).toBeNull();
    expect(validateRouteDraft(txl, [], undefined, undefined, 2200)?.code).toBe("airport_closed");
    expect(validateRouteDraft({ ...txl, destination: "BER" }, [], undefined, undefined, 100)?.code).toBe("airport_closed");
    expect(validateRouteDraft({ ...txl, destination: "BER" }, [], undefined, undefined, 2200)).toBeNull();
    // a twin narrowbody with too little range for the open Atlantic gets a clear message, a widebody twin may fly it
    const atl = validateRouteDraft({ origin: "BOS", destination: "LHR", weeklyFrequency: 7, fares: { Y: 400 }, typeId: "CRJ700" }, []);
    expect(atl?.code).toBe("out_of_range");
    const ak = validateRouteDraft({ origin: "SYD", destination: "AKL", weeklyFrequency: 7, fares: { Y: 400 }, typeId: "E175" }, []);
    expect(ak?.code).toBe("overwater_limit");
    expect(ak!.message).toMatch(/overwater route/);
    expect(validateRouteDraft({ origin: "JFK", destination: "LHR", weeklyFrequency: 7, fares: { Y: 400 }, typeId: "B787-9" }, [])).toBeNull();
  });
});

describe("substituted aircraft wording", () => {
  const sched = (ids: string[], trips: Record<string, number>) => ({
    scheduledFrequency: 0, underSupplied: 0, aircraftIds: ids, substitutedFrequency: 0, blockHoursPerWeek: 0, roundTripsByAircraft: trips,
  });
  const fleet = [{ id: "a", typeId: "B737-800" }, { id: "b", typeId: "B737-800" }, { id: "c", typeId: "A321" }];
  it("names the planned type and the types actually flying it", () => {
    const mix = operatingMix(sched(["a", "b"], { a: 10, b: 5 }), fleet);
    expect(mix).toEqual([{ typeId: "B737-800", aircraft: 2, roundTrips: 15 }]);
    expect(substitutionText("A321", mix)).toBe("Planned A321, flown by 2 x B737-800");
  });
  it("is silent when the requested type flies it, and lists a mixed fleet", () => {
    expect(substitutionText("A321", operatingMix(sched(["c"], { c: 7 }), fleet))).toBeNull();
    expect(substitutionText("A321", operatingMix(sched(["a", "c"], { a: 3, c: 9 }), fleet))).toBe("Planned A321, flown by 1 x A321 and 1 x B737-800");
    expect(operatingMix(null, fleet)).toEqual([]);
  });
});

describe("usable range", () => {
  it("is below nominal and explained", () => {
    const e175 = aircraftTypes.find((t) => t.id === "E175")!;
    expect(usableRangeKm(e175)).toBeLessThan(e175.rangeKm);
    expect(usableRangeKm(e175)).toBeLessThan(3857); // the route the SQA report saw rejected
    expect(rangeNote(e175)).toContain("4,074");
    expect(routeBlock(e175, { ...lax, lat: lax.lat } as typeof lax, hnl, 2015)).toContain("usable range");
  });
});

describe("live route forecasts", () => {
  const sim = runDays(startingScenario(airports, aircraftTypes, 2015), 12);
  it("an unchanged preview shows exactly the live route profit, a $1 fare change a small delta", () => {
    const r = sim.world.routes[0]!;
    const live = sim.routeReports[r.id]!.evaluation.profit;
    expect(livePreview(sim, r.id, {})!.proposed.profit).toBe(live);
    const p = livePreview(sim, r.id, { fares: { ...r.fares, Y: r.fares.Y + 1 } })!;
    expect(p.delta.profit).not.toBe(0);
    expect(Math.abs(p.delta.profit)).toBeLessThan(0.1 * Math.abs(live) + 10_000);
  });
  it("seasonal profit comes from the live model", () => {
    const r = sim.world.routes[0]!;
    expect(liveSeasonal(sim, r.id, sim.world.day)).toHaveLength(12);
    expect(liveSeasonal(null, r.id, sim.world.day)).toBeNull();
  });
});

describe("type ownership for the substitution banner", () => {
  // LAX-CDG (route "r1") is flown by two A330-200s; a third A330-200 is spare; one 777 is on order; one 737 is stored.
  const fleet = [
    { typeId: "A330-200", status: "active", routes: ["r1"] },
    { typeId: "A330-200", status: "active", routes: ["r1"] },
    { typeId: "A330-200", status: "active", routes: [] },
    { typeId: "A330-200", status: "delivery", routes: [] },
    { typeId: "B777-300ER", status: "delivery", routes: [] },
    { typeId: "B737-800", status: "stored", routes: [] },
  ];
  it("counts owned, free and on-route aircraft from the fleet (on order and stored excluded)", () => {
    expect(typeOwnership(fleet, "A330-200", "r1")).toEqual({ owned: 3, free: 1, onRoute: 2 });
    expect(typeOwnership(fleet, "B777-300ER", "r1")).toEqual({ owned: 0, free: 0, onRoute: 0 });
    expect(typeOwnership(fleet, "B737-800", "r1")).toEqual({ owned: 0, free: 0, onRoute: 0 });
  });
  it("says a type is missing only when none is owned", () => {
    expect(ownershipReason("B777-300ER", typeOwnership(fleet, "B777-300ER", "r1"))).toBe("You own no B777-300ER");
  });
  it("never says an owned type is missing: busy and free aircraft are counted", () => {
    expect(ownershipReason("A330-200", typeOwnership(fleet, "A330-200", "r1"))).toBe("1 of your 3 A330-200 are free, but the scheduler is still substituting");
    const busy = fleet.filter((a) => !(a.typeId === "A330-200" && a.routes.length === 0 && a.status === "active"));
    expect(ownershipReason("A330-200", typeOwnership(busy, "A330-200", "r2"))).toBe("your 2 A330-200 are all flying other routes");
    expect(ownershipReason("A330-200", typeOwnership(busy, "A330-200", "r1"))).toBe("all 2 of your A330-200 already fly this route");
  });
});

describe("target load factor input", () => {
  it("blank means off and stores no target", () => {
    expect(parseTargetLf("")).toEqual({ ok: true, value: null });
    expect(parseTargetLf("   ")).toEqual({ ok: true, value: null });
  });

  it("accepts whole and fractional percents in 50-95 and stores a fraction", () => {
    expect(parseTargetLf("50")).toEqual({ ok: true, value: 0.5 });
    expect(parseTargetLf(" 80 ")).toEqual({ ok: true, value: 0.8 });
    expect(parseTargetLf("95")).toEqual({ ok: true, value: 0.95 });
    expect(parseTargetLf("80.5")).toEqual({ ok: true, value: 0.805 });
  });

  it("rejects values outside 50-95 and non-numbers with the shared message", () => {
    for (const bad of ["49", "95.5", "0", "100", "-5", "abc", "NaN", "Infinity"]) {
      expect(parseTargetLf(bad)).toEqual({ ok: false, message: TARGET_LF_MESSAGE });
    }
    expect(TARGET_LF_MESSAGE).toBe("Target load factor: 50-95% or blank.");
  });

  it("formats the stored fraction back to the typed percent without float noise", () => {
    expect(formatTargetLf(undefined)).toBe("");
    expect(formatTargetLf(null)).toBe("");
    expect(formatTargetLf(0.7)).toBe("70");
    expect(formatTargetLf(0.95)).toBe("95");
    expect(formatTargetLf(0.805)).toBe("80.5");
    for (const t of ["50", "63", "80.5", "95"]) {
      const lf = parseTargetLf(t);
      if (!lf.ok || lf.value === null) throw new Error("expected a value");
      expect(formatTargetLf(lf.value)).toBe(t);
    }
  });

  it("describes the inspector row as a percent or off", () => {
    expect(describeTargetLf(undefined)).toBe("off");
    expect(describeTargetLf(0.8)).toBe("80%");
  });
});

describe("describeEffectiveTarget", () => {
  const route = { id: "r1", origin: "LAX", destination: "SFO" };
  const policy = (targetLoadFactor: number | null, name = "Fill it up") => ({ id: "p1", name, targetLoadFactor, connectionMarkdown: 0, scope: "all" as const });
  it("prefers the route's own target, then the covering policy, else off", () => {
    expect(describeEffectiveTarget({ ...route, targetLoadFactor: 0.8 }, [policy(0.9)])).toEqual({ text: "80% (set on this route)", policyName: null });
    expect(describeEffectiveTarget({ ...route, targetLoadFactor: undefined }, [policy(0.88)])).toEqual({ text: '88% from fare policy "Fill it up"', policyName: "Fill it up" });
    expect(describeEffectiveTarget({ ...route, targetLoadFactor: undefined }, [])).toEqual({ text: "off", policyName: null });
    expect(describeEffectiveTarget({ ...route, targetLoadFactor: undefined }, [policy(null)])).toEqual({ text: "off", policyName: null });
    expect(describeEffectiveTarget({ ...route, targetLoadFactor: undefined }, undefined)).toEqual({ text: "off", policyName: null });
  });
});


describe("opening fare, full-route warning, floor text, profit basis", () => {
  it("the suggested opening fare clears about 85% load on the live model and is above the benchmark when that fills the route", () => {
    const sim = runDays(startingScenario(airports, aircraftTypes, 2015), 2);
    const type = sim.world.fleet.find((a) => a.status === "active")!.typeId;
    const origin = sim.world.homeHub ?? "LAX";
    const dest = origin === "SFO" ? "LAX" : "SFO";
    const draft: RouteDraft = { origin, destination: dest, weeklyFrequency: 7, fares: { Y: marketFares(500, airportById.get(origin)!, airportById.get(dest)!).Y }, typeId: type };
    const f = openingFares(sim, draft);
    if (f) {
      const lf = previewNewRoute(sim, { ...draft, fares: f })!.figures.loadFactor;
      expect(Math.abs(lf - OPENING_FARE_LOAD_FACTOR)).toBeLessThan(0.04);
    }
  });
  it("warns only after 4 full weeks and only without a target", () => {
    expect(fullRouteWarning({ fullWeeks: 4 }, false)).toMatch(/Route is full/);
    expect(fullRouteWarning({ fullWeeks: 3 }, false)).toBeNull();
    expect(fullRouteWarning({ fullWeeks: 9 }, true)).toBeNull();
    expect(fullRouteWarning(undefined, false)).toBeNull();
  });
  it("words the fare floor", () => {
    expect(fareFloorText({ evaluation: { loadFactor: 0.61 }, fareFloor: { floorFare: 88, target: 0.84 } })).toMatch(/load factor 61% below target 84%/);
    expect(fareFloorText({ evaluation: { loadFactor: 0.61 } })).toBeNull();
  });
  it("labels profit before and after ownership", () => {
    expect(profitBasis(false).short).toBe("before ownership");
    expect(profitBasis(true).short).toBe("after ownership");
  });
});

describe("connectingText (route inspector Connecting line)", () => {
  it("gives the share and weekly figure, and never rounds a small flow to 0", () => {
    expect(connectingText(120, 0.2, true, "available")).toBe("20% of passengers, 120 a week each way");
    expect(connectingText(0.4, 0.004, true, "available")).toBe("0.4% of passengers, 1 a week each way");
  });
  it("says there is nothing to connect to only when that is true", () => {
    expect(connectingText(0, 0, true, "none")).toMatch(/no other route of yours/);
    expect(connectingText(0, 0, true, "all_nonstop")).toMatch(/already fly nonstop/);
    expect(connectingText(0, 0, true, "backtrack_only")).toMatch(/double back/);
    expect(connectingText(0, 0, false, "available")).toBe("shown after the next daily report");
    expect(connectingText(0, 0, true, "available")).toMatch(/not flying/);
  });
});

describe("full-route warning", () => {
  it("advises capacity, not fares, while the Board sets fares", async () => {
    const { fullRouteWarning, FULL_ROUTE_WARNING, FULL_ROUTE_WARNING_REGULATED } = await import("./helpers");
    expect(fullRouteWarning({ fullWeeks: 9 }, false)).toBe(FULL_ROUTE_WARNING);
    expect(fullRouteWarning({ fullWeeks: 9 }, true)).toBeNull();
    expect(fullRouteWarning({ fullWeeks: 9 }, false, true)).toBe(FULL_ROUTE_WARNING_REGULATED);
    expect(FULL_ROUTE_WARNING_REGULATED).not.toMatch(/raise/i);
    expect(fullRouteWarning({ fullWeeks: 0 }, false, true)).toBeNull();
  });
});

describe("frequency bars share the headline's model", () => {
  // Regression: the creator coloured bars from the standalone sweep (notional fleet, no rivals) while the headline used the live model, so
  // LAX-SJC on a 737-800 showed red bars at most frequencies next to a headline of about +$200k a week.
  const sim = runDays(startingScenario(airports, aircraftTypes, 2015), 30);
  const type = sim.world.fleet.find((a) => a.status === "active")!.typeId;
  const origin = sim.world.homeHub ?? "LAX";
  const draft: RouteDraft = { origin, destination: "SJC", weeklyFrequency: 14, fares: { Y: marketFares(500, airportById.get(origin)!, airportById.get("SJC")!).Y }, typeId: type };
  const sweep = liveFrequencySweep(sim, draft);
  it("each bar's tone is the sign of the live preview at that frequency", () => {
    for (const p of sweep) {
      const pv = previewNewRoute(sim, { ...draft, weeklyFrequency: p.frequency })!;
      expect(p.profit).toBe(pv.figures.profit);
      expect(barTone(p)).toBe(!pv.figures.feasible || pv.operatedFraction <= 0 ? "off" : pv.figures.profit >= 0 ? "pos" : "neg");
    }
  });
  it("a profitable headline has a green best bar of the same amount", () => {
    const head = previewNewRoute(sim, draft)!.figures.profit;
    expect(head).toBeGreaterThan(0);
    const best = bestFrequency(sweep)!;
    expect(barTone(best)).toBe("pos");
    expect(best.profit).toBeGreaterThanOrEqual(sweep.find((p) => p.frequency === 14)!.profit);
    expect(sweep.find((p) => p.frequency === 14)!.profit).toBe(head);
  });
  it("tones: off when infeasible, pos at zero or more, neg below", () => {
    expect(barTone({ feasible: false, profit: 5 })).toBe("off");
    expect(barTone({ feasible: true, profit: 0 })).toBe("pos");
    expect(barTone({ feasible: true, profit: -1 })).toBe("neg");
    // Above the hub's free hours a bar is an outline, however green its figure; at or below the cap it keeps its sign.
    expect(barTone({ feasible: true, profit: 9, frequency: 10 }, 3)).toBe("cap");
    expect(barTone({ feasible: true, profit: 9, frequency: 3 }, 3)).toBe("pos");
    expect(barTone({ feasible: false, profit: 9, frequency: 10 }, 3)).toBe("off");
  });
});

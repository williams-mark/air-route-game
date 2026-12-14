import { describe, expect, it } from "vitest";
import { valueFromParts, VALUATION_PARAMS, type ValuationPoint } from "@arg/sim";
import { bridgeSteps, valueTerms } from "./FinanceView";

function point(day: number, p: { earningsUsd: number; fuelAdjustmentUsd: number; fleetValueUsd: number; depositsUsd: number; cashUsd: number }): ValuationPoint {
  const v = valueFromParts(p);
  return { day, windowDays: 365, ownedLeaseEquivalentUsd: 0, multiple: VALUATION_PARAMS.multiple, bookEquityUsd: 0, ...p, ...v };
}
// Operations (tile 2) already includes the earnings times the multiple; add the aircraft and the cash (or take away the overdraft).
const sum = (v: ValuationPoint) => { const t = valueTerms(v); return t[1]!.usd + t[2]!.usd + (t[3]!.op === "−" ? -t[3]!.usd : t[3]!.usd); };

describe("company value: the formula tiles and the bridge add up to the headline", () => {
  it("earnings x multiple + aircraft + cash = value, with an overdraft shown as debt", () => {
    const a = point(400, { earningsUsd: 30e6, fuelAdjustmentUsd: -2e6, fleetValueUsd: 80e6, depositsUsd: 5e6, cashUsd: 40e6 });
    expect(sum(a)).toBeCloseTo(a.equityUsd, 0);
    expect(valueTerms(a).at(-1)!.usd).toBe(a.equityUsd);
    const b = point(430, { earningsUsd: 10e6, fuelAdjustmentUsd: 0, fleetValueUsd: 50e6, depositsUsd: 0, cashUsd: -15e6 });
    expect(valueTerms(b).find((t) => t.op === "−")?.label).toMatch(/Overdraft/);
    expect(sum(b)).toBeCloseTo(b.equityUsd, 0);
  });

  it("the bridge shows every non-zero part, so a small fuel move is never hidden", () => {
    const a = point(400, { earningsUsd: 30e6, fuelAdjustmentUsd: -2e6, fleetValueUsd: 80e6, depositsUsd: 0, cashUsd: 40e6 });
    const b = point(430, { earningsUsd: 31e6, fuelAdjustmentUsd: -2.02e6, fleetValueUsd: 80e6, depositsUsd: 0, cashUsd: 43e6 });
    const steps = bridgeSteps(a, b);
    expect(steps.map((s) => s.label).some((l) => l.startsWith("Fuel price ×"))).toBe(true);
    const moves = steps.slice(1, -1).reduce((s, x) => s + (x.to - x.from), 0);
    expect(a.equityUsd + moves).toBeCloseTo(b.equityUsd, 0);
  });

  it("a merger's closing cash gets its own line and the bridge still ends at the new value", () => {
    const a = point(400, { earningsUsd: 30e6, fuelAdjustmentUsd: 0, fleetValueUsd: 80e6, depositsUsd: 0, cashUsd: 40e6 });
    const b = point(430, { earningsUsd: 45e6, fuelAdjustmentUsd: 0, fleetValueUsd: 130e6, depositsUsd: 0, cashUsd: 10e6 });
    const steps = bridgeSteps(a, b, { name: "Bay Air", cashUsd: -35e6 });
    const deal = steps.find((s) => s.label === "Merger with Bay Air");
    expect(deal && deal.to - deal.from).toBeCloseTo(-35e6, 0);
    const cash = steps.find((s) => s.label === "Cash");
    expect(cash && cash.to - cash.from).toBeCloseTo(5e6, 0);
    expect(steps.at(-1)!.to).toBeCloseTo(b.equityUsd, 0);
  });
});

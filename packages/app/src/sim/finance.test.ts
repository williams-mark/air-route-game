import { describe, expect, it } from "vitest";
import { dayRecord } from "./finance";

describe("dayRecord", () => {
  it("books the world field's indirect cost under sales, not as fleet cost", () => {
    const snap = { day: 1, cash: 0, revenue: 1000, costs: 600, profit: 400 };
    const r = dayRecord(snap, {}, 10, 20, 155);
    expect(r.by.sales).toBe(155);
    expect(r.by.fleet).toBe(600 - 10 - 20 - 155);
    expect(Object.values(r.by).reduce((t, x) => t + x, 0)).toBeCloseTo(600);
  });
  it("books service and loyalty costs on their own line, out of the fleet residual", () => {
    const snap = { day: 1, cash: 0, revenue: 1000, costs: 600, profit: 400 };
    const r = dayRecord(snap, {}, 0, 0, 100, 70);
    expect(r.by.service).toBe(70);
    expect(r.by.fleet).toBe(600 - 100 - 70);
    expect(Object.values(r.by).reduce((t, x) => t + x, 0)).toBeCloseTo(600);
  });
});

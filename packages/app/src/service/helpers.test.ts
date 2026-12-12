import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, runDays, startingScenario, type SimState } from "@arg/sim";
import { cardRows, eraChoices, loungeRows } from "./helpers";

const game = (): SimState => runDays(startingScenario(airports, aircraftTypes, 3, { startYear: 2015 }), 7);
const apply = (s: SimState, cmd: Parameters<typeof applyCommand>[1]) => {
  const r = applyCommand(s, cmd);
  expect(r.result.ok).toBe(true);
  return r.state;
};

describe("service page helpers", () => {
  it("lock options by era and say from when", () => {
    const e = eraChoices(1985);
    expect(e.ife.find((c) => c.value === "seatback")?.locked).toBe("From 1988");
    expect(e.wifi.find((c) => c.value === "paid")?.locked).toBe("From 2008");
    expect(e.loyalty.find((c) => c.value === "basic")?.locked).toBeNull();
    expect(eraChoices(1990).cards).toBeNull();
    expect(e.cards).toMatch(/1987/);
  });

  it("lists card rows: locked without a programme, offers with one, the deal once signed", () => {
    let s = game();
    expect(cardRows(s).every((r) => r.state === "locked")).toBe(true);
    s = apply(s, { kind: "setLoyalty", tier: "basic" });
    const rows = cardRows(s);
    expect(rows.map((r) => r.state)).toEqual(["offers", "offers", "offers"]);
    const first = rows[0]!;
    if (first.state !== "offers") throw new Error("expected offers");
    s = apply(s, { kind: "signCardDeal", product: first.product, bank: first.offers[0]!.bank });
    expect(cardRows(s)[0]).toMatchObject({ state: "deal", deal: { bank: first.offers[0]!.bank } });
  });

  it("lists the hubs for lounges", () => {
    const s = apply(game(), { kind: "setLounge", airportId: "LAX", open: true });
    expect(loungeRows(s)).toContainEqual({ id: "LAX", open: true });
  });
});

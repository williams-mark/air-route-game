// Service & loyalty page: pure helpers (no React), so the era locks and card rows can be tested.
import {
  AMENITY_ERA, AMENITY_PARAMS as P, CARD_NAME, CARD_PRODUCTS, amenitiesOf, amenityEra, cardOffers, dayToDate, ownedHubsOf,
  type CardDeal, type CardOffer, type CardProduct, type IfeLevel, type LoyaltyTier, type SimState, type WifiLevel,
} from "@arg/sim";

export interface Choice<T extends string> { value: T; locked: string | null }

/** Each option with the reason it is locked this year (null when it can be chosen). */
export function eraChoices(year: number) {
  const era = amenityEra(year);
  const lock = <T extends string>(list: readonly T[], ok: readonly T[], from: (v: T) => number): Choice<T>[] =>
    list.map((value) => ({ value, locked: ok.includes(value) ? null : `From ${from(value)}` }));
  return {
    ife: lock<IfeLevel>(["none", "streaming", "seatback"], era.ife, (v) => (v === "seatback" ? AMENITY_ERA.seatback : AMENITY_ERA.streaming)),
    wifi: lock<WifiLevel>(["none", "paid", "free"], era.wifi, () => AMENITY_ERA.wifi),
    loyalty: lock<LoyaltyTier>(["none", "basic", "elite"], era.loyalty, () => AMENITY_ERA.loyalty),
    cards: era.cards ? null : `Co-brand cards start in ${AMENITY_ERA.cards}`,
  };
}

const k = (usd: number) => `$${(usd / 1000).toFixed(usd % 1000 ? 1 : 0)}K`;

/** Short price tag per option (ESTIMATE figures from the sim's parameters). */
export const PRICE = {
  ife: { none: "", streaming: `$${P.streamingPerAircraftDay}/aircraft/day`, seatback: `$${P.seatbackPerSeatDay}/seat/day` } as Record<IfeLevel, string>,
  wifi: { none: "", paid: `$${P.wifiPerAircraftDay}/aircraft/day; sells at $${P.wifiRevenuePerPassenger}/passenger`, free: `$${P.wifiPerAircraftDay}/aircraft/day plus data` } as Record<WifiLevel, string>,
  loyalty: {
    none: "",
    basic: `${k(P.loyaltyFixedPerDay.basic)}/day + ${P.loyaltyRevenueShare.basic * 100}% of fares`,
    elite: `${k(P.loyaltyFixedPerDay.elite)}/day + ${P.loyaltyRevenueShare.elite * 100}% of fares`,
  } as Record<LoyaltyTier, string>,
  lounge: `${k(P.loungePerDay)}/day each`,
};

export type CardRow =
  | { product: CardProduct; name: string; state: "deal"; deal: CardDeal; members: number }
  | { product: CardProduct; name: string; state: "offers"; offers: CardOffer[]; members: number }
  | { product: CardProduct; name: string; state: "locked"; reason: string; members: number };

/** One row per card product: the running deal, this year's bank offers, or why there are none. */
export function cardRows(sim: SimState): CardRow[] {
  const a = amenitiesOf(sim);
  const lock = eraChoices(dayToDate(sim.world.day).year).cards;
  return CARD_PRODUCTS.map((product): CardRow => {
    const base = { product, name: CARD_NAME[product], members: Math.round(a.members[product] ?? 0) };
    const deal = a.cards.find((c) => c.product === product);
    if (deal) return { ...base, state: "deal", deal };
    if (lock) return { ...base, state: "locked", reason: lock };
    if (a.loyalty === "none") return { ...base, state: "locked", reason: "Start a loyalty programme first" };
    const offers = cardOffers(sim, product);
    if (offers.length === 0) return { ...base, state: "locked", reason: "Banks bid once you have flown passengers" };
    return { ...base, state: "offers", offers };
  });
}

/** Hubs that can have a lounge, with whether one is open. A lounge at a former hub still shows, so it can be closed. */
export function loungeRows(sim: SimState): Array<{ id: string; open: boolean }> {
  const a = amenitiesOf(sim);
  const ids = [...new Set([...ownedHubsOf(sim), ...a.lounges])];
  return ids.map((id) => ({ id, open: a.lounges.includes(id) }));
}

// Service & loyalty page: pure helpers (no React), so the era locks and card rows can be tested.
import {
  AMENITY_ERA, AMENITY_PARAMS as P, CARD_NAME, CARD_PRODUCTS, LOYALTY_TIERS, amenitiesOf, amenityEra, cardOffers, cardYearEstimate, dayToDate,
  ownedHubsOf, previewAmenities,
  type AmenityPreview, type CardDeal, type CardOffer, type CardProduct, type IfeLevel, type LoyaltyTier, type SimState, type WifiLevel,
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

/** One column of the loyalty comparison: a tier's forecast on today's network, and what switching to it does. */
export interface TierColumn {
  tier: LoyaltyTier;
  current: boolean;
  /** Why it cannot be chosen now (era, or card deals still running), else null. */
  locked: string | null;
  /** Direct programme cost over 30 days (running cost plus the rewards' share of fares). */
  cost30: number;
  preview: AmenityPreview;
  /** Example route label for preview.example, e.g. "LAX-SFO". */
  example: string | null;
  /** Card money over a year with all three deals (sim cardYearEstimate); null when cards are not possible under this tier. */
  cards: { payments: number; signing: number } | null;
  /** What happens on switching to this tier, one short sentence; null for the current tier. */
  switching: string | null;
}

/** What switching from `from` to `to` does to the programme and the card deals (no tier switch moves cash). */
export function switchNote(sim: SimState, to: LoyaltyTier): string | null {
  const a = amenitiesOf(sim);
  const from = a.loyalty;
  if (to === from) return null;
  const holders = Object.values(a.members).reduce((t, m) => t + (m ?? 0), 0);
  const dealt = a.cards.length > 0;
  if (to === "none") return holders >= 1 ? "Programme closes; cardholders drift away." : "Programme closes.";
  if (from === "none") return "Starts today. Banks can then bid for cards.";
  const pct = Math.round((P.eliteCardBoost - 1) * 100);
  if (to === "elite") return dealt ? `Card take-up target rises ${pct}%; deals keep their terms.` : `Card take-up target rises ${pct}%.`;
  return dealt ? `Card take-up target falls ${Math.round((1 - 1 / P.eliteCardBoost) * 100)}%; deals keep their terms.` : "Elite benefits end.";
}

/** The loyalty comparison: None, Miles, and Miles + elite tiers on the same fleet and network (sim previewAmenities). */
export function loyaltyColumns(sim: SimState): TierColumn[] {
  const a = amenitiesOf(sim);
  const era = eraChoices(dayToDate(sim.world.day).year).loyalty;
  const label = (id: string) => {
    const r = sim.world.routes.find((x) => x.id === id);
    return r ? `${r.origin}-${r.destination}` : null;
  };
  return LOYALTY_TIERS.map((tier) => {
    const preview = previewAmenities(sim, { ...a, loyalty: tier });
    const eraLock = era.find((c) => c.value === tier)?.locked ?? null;
    const locked = eraLock ?? (tier === "none" && a.loyalty !== "none" && a.cards.length > 0 ? "End card deals first" : null);
    const cost30 = 30 * preview.dailyLoyalty.candidate;
    const est = cardYearEstimate(sim, tier);
    const cards = est.payments + est.signing > 0 ? est : null;
    return { tier, current: tier === a.loyalty, locked, cost30, cards, preview, example: preview.example ? label(preview.example.routeId) : null, switching: switchNote(sim, tier) };
  });
}

/** Each tier over the one before it (Miles over None, elite over Miles): both previews are against today's programme, so the step is their difference. */
export function loyaltySteps(cols: readonly TierColumn[]): Array<{ from: LoyaltyTier; passengers: number; profit30: number } | null> {
  return cols.map((c, i) => {
    const prev = cols[i - 1];
    if (!prev) return null;
    return { from: prev.tier, passengers: c.preview.weekly.passengers - prev.preview.weekly.passengers, profit30: c.preview.profit30 - prev.preview.profit30 };
  });
}

/**
 * Who responds, in the model's own terms (amenities/params.ts): routes touching a hub of yours get a larger lift than the rest, and
 * the whole effect scales with network size up to `loyaltyFullRoutes` routes (never below `loyaltyMinStrength`).
 */
export function loyaltyReach(routeCount: number): { hubTimes: Record<"basic" | "elite", number>; strength: number; fullRoutes: number } {
  const times = (t: "basic" | "elite") => (P.loyaltyQuality[t] + P.loyaltyHubQuality[t]) / P.loyaltyQuality[t];
  const hubTimes = { basic: times("basic"), elite: times("elite") };
  const strength = Math.min(1, Math.max(P.loyaltyMinStrength, routeCount / P.loyaltyFullRoutes));
  return { hubTimes, strength, fullRoutes: P.loyaltyFullRoutes };
}

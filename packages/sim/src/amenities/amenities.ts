// Amenities (in-flight entertainment, Wi-Fi, hub lounges), the loyalty programme and co-brand card deals. Pure and seeded.
// Catering is the per-cabin service level (cabin/experience.ts). Kept out of contracts like the planner: SimState.amenities.
import type { Aircraft, AircraftType, Airport, Day, Id } from "@arg/contracts";
import { defaultLayout, layoutSeats } from "../fleet/layout";
import { makeRng, mixSeed } from "../rng";
import { dayToDate } from "../time/calendar";
import { regionGroupOf } from "../world/regions";
import { ownedHubsOf, homeHubOf } from "../fleet/hubs";
import type { SimState } from "../state";
import {
  AMENITY_ERA, AMENITY_PARAMS as P, CARD_BANKS, CARD_NAME, CARD_PRODUCTS, IFE_LEVELS, IFE_NAME, LOYALTY_NAME, LOYALTY_TIERS, WIFI_LEVELS, WIFI_NAME,
  type CardProduct, type IfeLevel, type LoyaltyTier, type WifiLevel,
} from "./params";

export interface CardDeal {
  product: CardProduct;
  bank: string;
  /** USD the bank pays per cardholder per year. */
  feePerMember: number;
  bonusUsd: number;
  startDay: Day;
  endDay: Day;
}

export interface AmenityState {
  ife: IfeLevel;
  /** Share of the fleet fitted with the chosen IFE system (retrofits run at AMENITY_PARAMS.retrofitPerWeek). */
  ifeFitted: number;
  wifi: WifiLevel;
  wifiFitted: number;
  /** Hub airports with a lounge. */
  lounges: Id[];
  loyalty: LoyaltyTier;
  cards: CardDeal[];
  /** Cardholders per product (they stay with the airline when a deal is renewed with another bank). */
  members: Partial<Record<CardProduct, number>>;
  /** Yesterday's amenity costs and income, for display. */
  lastCostUsd?: number;
  lastRevenueUsd?: number;
  /** The last LEDGER_DAYS days, oldest first (see LedgerDay). Absent in older saves. */
  ledger?: LedgerDay[];
}

/** One day of the service ledger: costs by line, income by line, card cash, and cardholders at the end of the day. USD. */
export interface LedgerDay {
  day: Day;
  ife: number;
  wifi: number;
  lounges: number;
  /** Programme running cost plus the rewards' share of ticket revenue. */
  loyalty: number;
  cardFees: number;
  wifiSales: number;
  /** Signing payments received and early-exit repayments made that day (cash, outside the daily profit). */
  upfront: number;
  repaid: number;
  cardholders: number;
}
export const LEDGER_DAYS = 30;
type LedgerLine = Exclude<keyof LedgerDay, "day">;
const blankDay = (day: Day): LedgerDay => ({ day, ife: 0, wifi: 0, lounges: 0, loyalty: 0, cardFees: 0, wifiSales: 0, upfront: 0, repaid: 0, cardholders: 0 });

/** Add `patch` to the ledger entry for `day` (and overwrite with `set`), keeping only the last LEDGER_DAYS days. */
function addToLedger(ledger: readonly LedgerDay[] | undefined, day: Day, patch: Partial<Record<LedgerLine, number>>, set: Partial<Record<LedgerLine, number>> = {}): LedgerDay[] {
  const out = (ledger ?? []).filter((e) => e.day > day - LEDGER_DAYS);
  let i = out.findIndex((x) => x.day === day);
  if (i < 0) { out.push(blankDay(day)); out.sort((x, y) => x.day - y.day); i = out.findIndex((x) => x.day === day); }
  const next = { ...out[i]! };
  for (const [k, v] of Object.entries(patch) as [LedgerLine, number][]) next[k] += v;
  Object.assign(next, set);
  out[i] = next;
  return out;
}

/** Totals over the ledger (up to the last 30 days), and cardholders at the start and end of the window. */
export function ledgerTotals(a: AmenityState) {
  const l = a.ledger ?? [];
  const sum = (k: LedgerLine) => l.reduce((t, e) => t + e[k], 0);
  return {
    days: l.length,
    ife: sum("ife"), wifi: sum("wifi"), lounges: sum("lounges"), loyalty: sum("loyalty"),
    cardFees: sum("cardFees"), wifiSales: sum("wifiSales"), upfront: sum("upfront"), repaid: sum("repaid"),
    cardholdersStart: l[0]?.cardholders ?? 0, cardholdersEnd: l[l.length - 1]?.cardholders ?? 0,
  };
}

export const EMPTY_AMENITIES: AmenityState = { ife: "none", ifeFitted: 0, wifi: "none", wifiFitted: 0, lounges: [], loyalty: "none", cards: [], members: {} };

export const amenitiesOf = (state: Pick<SimState, "amenities">): AmenityState => state.amenities ?? EMPTY_AMENITIES;

/** Options available in a year (era gates in AMENITY_ERA). */
export function amenityEra(year: number) {
  return {
    ife: IFE_LEVELS.filter((l) => l === "none" || (l === "seatback" ? year >= AMENITY_ERA.seatback : year >= AMENITY_ERA.streaming)),
    wifi: WIFI_LEVELS.filter((l) => l === "none" || year >= AMENITY_ERA.wifi),
    loyalty: LOYALTY_TIERS.filter((l) => l === "none" || year >= AMENITY_ERA.loyalty),
    cards: year >= AMENITY_ERA.cards,
  };
}

// ---------------------------------------------------------------------------
// Effect on demand
// ---------------------------------------------------------------------------

/** What the amenities add to the player's itinerary quality, precomputed once per evaluation (see amenityBonus). */
export interface AmenityQuality {
  ife: number;
  wifi: number;
  /** Network-wide loyalty and card part. */
  everywhere: number;
  loyaltyHub: number;
  hubs: readonly Id[];
  lounge: number;
  lounges: readonly Id[];
}

/** The player's amenity quality, or undefined when nothing is on (so evaluations stay byte-identical for airlines without any). */
export function amenityQualityOf(state: SimState): AmenityQuality | undefined {
  const a = state.amenities;
  if (!a) return undefined;
  const strength = Math.min(1, Math.max(P.loyaltyMinStrength, state.world.routes.length / P.loyaltyFullRoutes));
  const q: AmenityQuality = {
    ife: P.ifeQuality[a.ife] * a.ifeFitted,
    wifi: P.wifiQuality[a.wifi] * a.wifiFitted,
    everywhere: P.loyaltyQuality[a.loyalty] * strength + P.cardQuality * a.cards.length,
    loyaltyHub: P.loyaltyHubQuality[a.loyalty] * strength,
    hubs: a.loyalty === "none" ? [] : ownedHubsOf(state),
    lounge: P.loungeQuality,
    lounges: a.lounges,
  };
  return q.ife + q.wifi + q.everywhere + q.loyaltyHub > 0 || q.lounges.length > 0 ? q : undefined;
}

const ramp = (x: number, from: number, to: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));

/** Quality added to a player itinerary between `o` and `d` (`premiumShare`: share of seats in business and first). */
export function amenityBonus(q: AmenityQuality | undefined, o: Id, d: Id, distKm: number, premiumShare = 0.15): number {
  if (!q) return 0;
  let b = q.ife * ramp(distKm, P.ifeFromKm, P.ifeFullKm);
  b += q.wifi * (0.5 + 0.5 * ramp(distKm, 0, P.wifiFullKm));
  b += q.everywhere;
  if (q.hubs.includes(o) || q.hubs.includes(d)) b += q.loyaltyHub;
  if (q.lounges.includes(o) || q.lounges.includes(d)) b += q.lounge * (0.35 + 0.65 * Math.min(1, premiumShare / P.loungePremiumRef));
  return b;
}

// ---------------------------------------------------------------------------
// Card market and offers
// ---------------------------------------------------------------------------

/** Round-trip travellers a year at yesterday's traffic (weekly passengers both ways x 52 / 2). */
export function annualTravellers(state: SimState): number {
  let weekly = 0;
  for (const r of Object.values(state.routeReports)) weekly += r.evaluation.passengersPerWeek;
  return (weekly * 52) / 2;
}

/** What banks pay here relative to the US (AMENITY_PARAMS.cardRegion). */
export function cardRegionFactor(state: SimState): number {
  const hub = state.airports.find((x: Airport) => x.id === homeHubOf(state));
  const g = hub ? regionGroupOf(hub.country) : "us";
  const year = dayToDate(state.world.day).year;
  if (g === "us") return P.cardRegion.us;
  if (g === "northAmerica") return P.cardRegion.northAmerica;
  if (g === "europe") return year >= P.europeCapYear ? P.cardRegion.europeCapped : P.cardRegion.europe;
  return P.cardRegion.other;
}

/** Cardholders the market can hold for a product. */
export function cardMarket(state: SimState, product: CardProduct, loyalty: LoyaltyTier = amenitiesOf(state).loyalty): number {
  if (loyalty === "none") return 0;
  return annualTravellers(state) * P.cardPenetration[product] * (loyalty === "elite" ? P.eliteCardBoost : 1);
}

export interface CardOffer { product: CardProduct; bank: string; feePerMember: number; bonusUsd: number }

/**
 * This year's offers for a product: three fictional banks, one paying more up front, one balanced, one paying more per cardholder.
 * Seeded by the game seed, the product and the year; the signing bonus follows the airline's market at the time.
 */
export function cardOffers(state: SimState, product: CardProduct): CardOffer[] {
  const year = dayToDate(state.world.day).year;
  if (!amenityEra(year).cards || amenitiesOf(state).loyalty === "none") return [];
  const rng = makeRng(mixSeed(state.world.seed, 0xca7d + year * 7 + CARD_PRODUCTS.indexOf(product)));
  const banks = [...CARD_BANKS];
  for (let i = banks.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [banks[i], banks[j]] = [banks[j]!, banks[i]!]; }
  const region = cardRegionFactor(state);
  const market = cardMarket(state, product);
  // Banks bid on a traveller base: before the airline has flown anyone there is nothing to sell cards to.
  if (market < 1) return [];
  const shapes: Array<[number, number]> = [[1.4, 0.85], [1, 1], [0.6, 1.15]];
  return shapes.map(([bonus, fee], k) => {
    const n = 0.92 + rng() * 0.16;
    return {
      product,
      bank: banks[k]!,
      feePerMember: Math.round(P.cardFeePerMember[product] * fee * region * n),
      bonusUsd: Math.round((P.cardBonusPerMember[product] * bonus * region * n * market) / 1e4) * 1e4,
    };
  });
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export type AmenityCommand =
  | { kind: "setIfe"; level: IfeLevel }
  | { kind: "setWifi"; level: WifiLevel }
  | { kind: "setLounge"; airportId: Id; open: boolean }
  | { kind: "setLoyalty"; tier: LoyaltyTier }
  | { kind: "signCardDeal"; product: CardProduct; bank: string }
  | { kind: "endCardDeal"; product: CardProduct };

export type AmenityResult =
  | { ok: true; kind: AmenityCommand["kind"]; amenities: AmenityState }
  | { ok: false; error: "invalid_amenity" | "unknown_airport" | "not_a_hub" | "unknown_offer"; message: string };

const usdM = (x: number) => `$${(x / 1e6).toFixed(2)}M`;

/** What ending a deal on `day` repays: the signing payment times the share of the term not yet served (0 once expired). */
export function earlyExitRepayment(deal: CardDeal, day: Day): number {
  const term = deal.endDay - deal.startDay;
  if (term <= 0 || day >= deal.endDay) return 0;
  return Math.round((deal.bonusUsd * (deal.endDay - day)) / term);
}

/** Cardholder-years paid over `termDays`, from `start` cardholders toward a market of `market` (the daily step's growth rule). */
export function cardholderYears(start: number, market: number, termDays: number): number {
  const daily = 1 - (1 - P.cardGrowthPerMonth) ** (1 / 30.4375);
  // The step sets m(t+1) = m(t) + (M - m(t)) d, so m(t) = M + (m0 - M) q^t with q = 1 - d; paid on m(1)..m(T).
  const q = 1 - daily;
  const geo = (q * (1 - q ** termDays)) / daily;
  return (market * termDays + (start - market) * geo) / 365.25;
}

/** What a deal would pay over its term at a low, base and high take-up (market x 0.7, 1, 1.3), from today's cardholders. */
export function cardDealForecast(state: SimState, offer: CardOffer) {
  const termDays = Math.round(P.cardTermYears * 365.25);
  const start = amenitiesOf(state).members[offer.product] ?? 0;
  const market = cardMarket(state, offer.product);
  const at = (k: number) => {
    const years = cardholderYears(start, market * k, termDays);
    return { cardholderYears: years, avgCardholders: years / P.cardTermYears, total: offer.bonusUsd + offer.feePerMember * years };
  };
  return { termYears: P.cardTermYears, endDay: state.world.day + termDays, market, low: at(0.7), base: at(1), high: at(1.3) };
}

/**
 * Card money over the next year under a loyalty tier, if every card product has a deal: running deals at their own rate, the
 * others signed today at a typical bid (the balanced bank, before the seeded spread). For comparing tiers; ESTIMATE parameters.
 */
export function cardYearEstimate(state: SimState, tier: LoyaltyTier): { payments: number; signing: number } {
  const a = amenitiesOf(state);
  if (tier === "none" || !amenityEra(dayToDate(state.world.day).year).cards) return { payments: 0, signing: 0 };
  const region = cardRegionFactor(state);
  let payments = 0;
  let signing = 0;
  for (const product of CARD_PRODUCTS) {
    const market = cardMarket(state, product, tier);
    if (market < 1) continue;
    const deal = a.cards.find((c) => c.product === product && state.world.day < c.endDay);
    const fee = deal ? deal.feePerMember : P.cardFeePerMember[product] * region;
    payments += fee * cardholderYears(a.members[product] ?? 0, market, 365);
    if (!deal) signing += P.cardBonusPerMember[product] * region * market;
  }
  return { payments, signing };
}

/** Apply an amenity command. Returns the new state (with a notice text) or an error. Pure. */
export function applyAmenityCommand(state: SimState, cmd: AmenityCommand): { state: SimState; result: AmenityResult; notice?: string } {
  const a = amenitiesOf(state);
  const year = dayToDate(state.world.day).year;
  const era = amenityEra(year);
  const bad = (message: string): { state: SimState; result: AmenityResult } => ({ state, result: { ok: false, error: "invalid_amenity", message } });
  const done = (next: AmenityState, notice: string, cash = 0) => ({
    state: { ...state, amenities: next, ...(cash ? { world: { ...state.world, cash: state.world.cash + cash } } : {}) },
    result: { ok: true as const, kind: cmd.kind, amenities: next },
    notice,
  });
  switch (cmd.kind) {
    case "setIfe": {
      if (!IFE_LEVELS.includes(cmd.level)) return bad("Unknown entertainment option.");
      if (!era.ife.includes(cmd.level)) return bad(`${IFE_NAME[cmd.level]} is not available in ${year}.`);
      if (cmd.level === a.ife) return bad("Already chosen.");
      // A new system is fitted aircraft by aircraft; removing one is immediate.
      return done({ ...a, ife: cmd.level, ifeFitted: 0 }, cmd.level === "none" ? "In-flight entertainment removed." : `${IFE_NAME[cmd.level]}: retrofits start today, ${P.retrofitPerWeek} aircraft a week.`);
    }
    case "setWifi": {
      if (!WIFI_LEVELS.includes(cmd.level)) return bad("Unknown Wi-Fi option.");
      if (!era.wifi.includes(cmd.level)) return bad(`In-flight Wi-Fi is not available before ${AMENITY_ERA.wifi}.`);
      if (cmd.level === a.wifi) return bad("Already chosen.");
      // Paid and free use the same equipment: switching between them keeps the fitted aircraft.
      const fitted = a.wifi === "none" || cmd.level === "none" ? 0 : a.wifiFitted;
      return done({ ...a, wifi: cmd.level, wifiFitted: fitted }, cmd.level === "none" ? "Wi-Fi removed." : `${WIFI_NAME[cmd.level]} Wi-Fi${fitted < 1 ? `: fitting ${P.retrofitPerWeek} aircraft a week` : ""}.`);
    }
    case "setLounge": {
      const ap = state.airports.find((x) => x.id === cmd.airportId);
      if (!ap) return { state, result: { ok: false, error: "unknown_airport", message: `Unknown airport "${cmd.airportId}".` } };
      if (cmd.open && !ownedHubsOf(state).includes(ap.id)) return { state, result: { ok: false, error: "not_a_hub", message: `Lounges open at your hubs only; ${ap.id} is not one.` } };
      const has = a.lounges.includes(ap.id);
      if (has === cmd.open) return bad(cmd.open ? `${ap.id} already has a lounge.` : `${ap.id} has no lounge.`);
      const lounges = cmd.open ? [...a.lounges, ap.id].sort() : a.lounges.filter((x) => x !== ap.id);
      return done({ ...a, lounges }, cmd.open ? `Lounge opened at ${ap.id}.` : `Lounge at ${ap.id} closed.`);
    }
    case "setLoyalty": {
      if (!LOYALTY_TIERS.includes(cmd.tier)) return bad("Unknown loyalty option.");
      if (!era.loyalty.includes(cmd.tier)) return bad(`Frequent-flyer programmes start in ${AMENITY_ERA.loyalty}.`);
      if (cmd.tier === a.loyalty) return bad("Already chosen.");
      if (cmd.tier === "none" && a.cards.length > 0) return bad("End the card deals first: cards earn miles in the programme.");
      return done({ ...a, loyalty: cmd.tier }, cmd.tier === "none" ? "Loyalty programme closed." : `Loyalty programme: ${LOYALTY_NAME[cmd.tier].toLowerCase()}.`);
    }
    case "signCardDeal": {
      if (!era.cards) return bad(`Co-brand cards start in ${AMENITY_ERA.cards}.`);
      if (a.loyalty === "none") return bad("A card deal needs a loyalty programme.");
      if (a.cards.some((c) => c.product === cmd.product)) return bad(`There is already a ${CARD_NAME[cmd.product].toLowerCase()} deal.`);
      const offer = cardOffers(state, cmd.product).find((o) => o.bank === cmd.bank);
      if (!offer) return { state, result: { ok: false, error: "unknown_offer", message: `${cmd.bank} has no ${CARD_NAME[cmd.product].toLowerCase()} offer this year.` } };
      const deal: CardDeal = { ...offer, startDay: state.world.day, endDay: state.world.day + Math.round(P.cardTermYears * 365.25) };
      return done({ ...a, cards: [...a.cards, deal], ledger: addToLedger(a.ledger, state.world.day, { upfront: offer.bonusUsd }) }, `${CARD_NAME[cmd.product]} signed with ${offer.bank}: ${usdM(offer.bonusUsd)} now, $${offer.feePerMember} a cardholder a year for ${P.cardTermYears} years.`, offer.bonusUsd);
    }
    case "endCardDeal": {
      const deal = a.cards.find((c) => c.product === cmd.product);
      if (!deal) return bad(`No ${CARD_NAME[cmd.product].toLowerCase()} deal.`);
      // Leaving early repays the unearned part of the signing payment, so signing and ending again cannot mint cash.
      const repay = earlyExitRepayment(deal, state.world.day);
      const ledger = repay > 0 ? addToLedger(a.ledger, state.world.day, { repaid: repay }) : a.ledger;
      return done({ ...a, cards: a.cards.filter((c) => c !== deal), ...(ledger ? { ledger } : {}) },
        `${CARD_NAME[cmd.product]} deal with ${deal.bank} ended${repay > 0 ? `; ${usdM(repay)} of the signing payment repaid` : ""}.`, -repay);
    }
  }
}

// ---------------------------------------------------------------------------
// Daily step
// ---------------------------------------------------------------------------

export interface AmenityDayInput {
  /** Aircraft in service today (not on order) and their seats. */
  aircraft: readonly { seats: number }[];
  /** Block hours flown today and passengers carried today (both directions). */
  blockHours: number;
  passengers: number;
  /** Ticket revenue today. */
  ticketRevenue: number;
}

export interface AmenityDay {
  amenities: AmenityState;
  costUsd: number;
  revenueUsd: number;
  notices: string[];
}

/** The daily step's input: aircraft in service with their seats, and the day's block hours, passengers and ticket revenue. */
export function amenityDayInput(
  fleet: readonly Aircraft[],
  types: ReadonlyMap<Id, AircraftType>,
  blockHoursPerWeek: Iterable<number>,
  passengersPerWeek: Iterable<number>,
  ticketRevenue: number,
): AmenityDayInput {
  let blockHours = 0;
  for (const h of blockHoursPerWeek) blockHours += h / 7;
  let passengers = 0;
  for (const x of passengersPerWeek) passengers += x / 7;
  const aircraft = fleet.filter((ac) => ac.status !== "delivery").map((ac) => {
    const t = types.get(ac.typeId);
    return { seats: ac.layout.sections.length > 0 || !t ? layoutSeats(ac.layout) : layoutSeats(defaultLayout(t)) };
  });
  return { aircraft, blockHours, passengers, ticketRevenue };
}

/** A day's amenity costs by line for an amenity setup, fitted shares and day input (the step and the preview share it). */
export function amenityCostLines(a: AmenityState, ifeFitted: number, wifiFitted: number, inp: AmenityDayInput) {
  const n = inp.aircraft.length;
  const seats = inp.aircraft.reduce((s, x) => s + x.seats, 0);
  const ife = a.ife === "seatback" ? P.seatbackPerSeatDay * seats * ifeFitted
    : a.ife === "streaming" ? (P.streamingPerAircraftDay * n + P.streamingPerSeatDay * seats) * ifeFitted : 0;
  const wifi = a.wifi !== "none" ? (P.wifiPerAircraftDay * n + P.wifiDataPerBlockHour[a.wifi] * inp.blockHours) * wifiFitted : 0;
  return { ife, wifi, lounges: P.loungePerDay * a.lounges.length, loyalty: P.loyaltyFixedPerDay[a.loyalty] + P.loyaltyRevenueShare[a.loyalty] * inp.ticketRevenue };
}

/** One day: retrofits advance, cardholders join or leave, deals expire, and the day's costs and income. */
export function stepAmenities(state: SimState, inp: AmenityDayInput): AmenityDay | null {
  const a = state.amenities;
  if (!a) return null;
  const day = state.world.day;
  const notices: string[] = [];
  const n = inp.aircraft.length;
  const pace = n > 0 ? P.retrofitPerWeek / 7 / n : 1;
  const fit = (f: number, on: boolean) => (on ? Math.min(1, f + pace) : 0);
  const ifeFitted = fit(a.ifeFitted, a.ife !== "none");
  const wifiFitted = fit(a.wifiFitted, a.wifi !== "none");
  if (a.ife !== "none" && a.ifeFitted < 1 && ifeFitted >= 1) notices.push(`${IFE_NAME[a.ife]}: every aircraft is now fitted.`);
  if (a.wifi !== "none" && a.wifiFitted < 1 && wifiFitted >= 1) notices.push("Wi-Fi: every aircraft is now fitted.");

  const lines = amenityCostLines(a, ifeFitted, wifiFitted, inp);
  const cost = lines.ife + lines.wifi + lines.lounges + lines.loyalty;
  const wifiSales = a.wifi === "paid" ? P.wifiRevenuePerPassenger * inp.passengers * wifiFitted : 0;
  let cardFees = 0;
  const daily = 1 - (1 - P.cardGrowthPerMonth) ** (1 / 30.4375);
  const members: Partial<Record<CardProduct, number>> = {};
  const cards: CardDeal[] = [];
  for (const product of CARD_PRODUCTS) {
    const deal = a.cards.find((c) => c.product === product);
    const live = deal && day < deal.endDay ? deal : undefined;
    if (deal && !live) notices.push(`${CARD_NAME[product]} deal with ${deal.bank} has ended. Sign a new one to keep the cardholders.`);
    const target = live ? cardMarket(state, product, a.loyalty) : 0;
    const cur = a.members[product] ?? 0;
    const next = cur + (target - cur) * daily;
    if (next >= 1) members[product] = next;
    if (live) { cards.push(live); cardFees += (next * live.feePerMember) / 365.25; }
  }
  const revenue = wifiSales + cardFees;
  const cardholders = Object.values(members).reduce((t, m) => t + (m ?? 0), 0);
  const ledger = addToLedger(a.ledger, day, { ...lines, cardFees, wifiSales }, { cardholders });
  return { amenities: { ...a, ifeFitted, wifiFitted, cards, members, lastCostUsd: cost, lastRevenueUsd: revenue, ledger }, costUsd: cost, revenueUsd: revenue, notices };
}

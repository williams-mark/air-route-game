// Amenities, loyalty and co-brand cards: parameters. Pure data.
//
// Era dates are sourced (see the notes); every effect size and cost is a GAME-BALANCE ESTIMATE, not sourced data, chosen so a
// full-service product costs about what it earns back on a typical network. Quality bonuses are added to the player's itinerary
// quality in the choice model (demand/choice.ts: 0.5 neutral; rivals sit at 0.45-0.55).

export type IfeLevel = "none" | "streaming" | "seatback";
export type WifiLevel = "none" | "paid" | "free";
export type LoyaltyTier = "none" | "basic" | "elite";
export type CardProduct = "classic" | "premium" | "business";

export const IFE_LEVELS: readonly IfeLevel[] = ["none", "streaming", "seatback"];
export const WIFI_LEVELS: readonly WifiLevel[] = ["none", "paid", "free"];
export const LOYALTY_TIERS: readonly LoyaltyTier[] = ["none", "basic", "elite"];
export const CARD_PRODUCTS: readonly CardProduct[] = ["classic", "premium", "business"];

/**
 * First year each option can be chosen.
 * - Seatback video: 1988, Airvision screens on a Northwest Airlines 747 (Wikipedia "In-flight entertainment"; traveller.com.au).
 * - Streaming to passengers' own devices: ESTIMATE 2011 (wireless IFE servers spread in the early 2010s; no single sourced date).
 * - Wi-Fi: 2008, Gogo on American Airlines from 20 Aug 2008 (American Airlines press release). Connexion by Boeing flew from
 *   May 2004 on Lufthansa but closed in 2006, so 2008 is when it became a lasting option.
 * - Frequent-flyer programmes: 1981, American AAdvantage (May 1981).
 * - Co-brand credit cards: 1987, Citi / AAdvantage (American Airlines newsroom, 2022); Continental and Marine Midland had one in 1986.
 * - Lounges: every era (the first airline lounge opened in 1939).
 */
export const AMENITY_ERA = { seatback: 1988, streaming: 2011, wifi: 2008, loyalty: 1981, cards: 1987 } as const;

export const AMENITY_PARAMS = {
  /** IFE quality at full value (long haul), times the share of the fleet fitted. ESTIMATE. */
  ifeQuality: { none: 0, streaming: 0.025, seatback: 0.05 } as Record<IfeLevel, number>,
  /** IFE value ramps from 0 at `ifeFromKm` to full at `ifeFullKm` (about three hours' flying). */
  ifeFromKm: 800,
  ifeFullKm: 2600,
  /** Wi-Fi quality, times the fitted share. Half value on the shortest hops, full from `wifiFullKm`. ESTIMATE. */
  wifiQuality: { none: 0, paid: 0.012, free: 0.035 } as Record<WifiLevel, number>,
  wifiFullKm: 1500,
  /** A lounge at either end: quality at a premium-seat share of `loungePremiumRef` or more; 35% of it with no premium seats. ESTIMATE. */
  loungeQuality: 0.04,
  loungePremiumRef: 0.2,
  /** Loyalty: everywhere, plus extra on routes touching a player hub; scaled by network strength. ESTIMATE. */
  loyaltyQuality: { none: 0, basic: 0.015, elite: 0.025 } as Record<LoyaltyTier, number>,
  loyaltyHubQuality: { none: 0, basic: 0.025, elite: 0.045 } as Record<LoyaltyTier, number>,
  /** Network strength = routes / this, between `loyaltyMinStrength` and 1 (a programme is worth more on a big network). */
  loyaltyFullRoutes: 25,
  loyaltyMinStrength: 0.3,
  /** Each card product signed adds this much quality everywhere (cardholders earn on the ground and fly the airline). ESTIMATE. */
  cardQuality: 0.005,

  // Costs, USD. ESTIMATE throughout.
  /** Seatback screens: hardware (about $7,500 a seat over 8 years) plus content and upkeep, per seat per fitted aircraft per day. */
  seatbackPerSeatDay: 3.0,
  /** Streaming: wireless servers per fitted aircraft per day, plus content per seat per day. */
  streamingPerAircraftDay: 90,
  streamingPerSeatDay: 0.15,
  /** Wi-Fi: antenna and modem per fitted aircraft per day, and satellite data per block hour flown. */
  wifiPerAircraftDay: 160,
  wifiDataPerBlockHour: { none: 0, paid: 45, free: 90 } as Record<WifiLevel, number>,
  /** Paid Wi-Fi income per passenger carried (a few percent buy a pass at about $10-20). */
  wifiRevenuePerPassenger: 0.9,
  /** Aircraft retrofitted per week when an IFE or Wi-Fi system is chosen (new deliveries come fitted). */
  retrofitPerWeek: 3,
  /** A hub lounge: rent, staff, food and drink per day (about $2M a year). */
  loungePerDay: 5500,
  /** Loyalty programme: running cost per day, plus the cost of the rewards as a share of ticket revenue. */
  loyaltyFixedPerDay: { none: 0, basic: 6000, elite: 10000 } as Record<LoyaltyTier, number>,
  loyaltyRevenueShare: { none: 0, basic: 0.015, elite: 0.025 } as Record<LoyaltyTier, number>,

  // Co-brand cards.
  /** Cardholders the market can hold, as a share of the airline's annual round-trip travellers. ESTIMATE. */
  cardPenetration: { classic: 0.12, premium: 0.03, business: 0.02 } as Record<CardProduct, number>,
  /** Elite programmes sign up more cardholders. */
  eliteCardBoost: 1.25,
  /** Monthly share of the gap to the market size closed (sign-ups minus cancellations). */
  cardGrowthPerMonth: 0.04,
  /** Typical bank payment per cardholder per year, before an offer's own terms. ESTIMATE. */
  cardFeePerMember: { classic: 70, premium: 220, business: 160 } as Record<CardProduct, number>,
  /** Typical signing bonus per cardholder the market can hold. ESTIMATE. */
  cardBonusPerMember: { classic: 20, premium: 45, business: 35 } as Record<CardProduct, number>,
  /** Card deal length. */
  cardTermYears: 5,
  /**
   * What banks pay relative to the US, by the home hub's region (card fees fund the mile purchases). Europe drops after the EU
   * cap on card interchange (Regulation (EU) 2015/751: 0.3% for consumer credit cards, applying from December 2015). ESTIMATE.
   */
  cardRegion: { us: 1, northAmerica: 0.6, europe: 0.5, europeCapped: 0.25, other: 0.35 },
  europeCapYear: 2016,
} as const;

/** Fictional banks that offer card deals. None stands for a real bank. */
export const CARD_BANKS: readonly string[] = ["Larkspur Bank", "Bluewater Trust", "Kestrel Financial", "Meridian Crown Bank", "Halvard Savings", "Copperleaf Bank"];

export const IFE_NAME: Record<IfeLevel, string> = { none: "None", streaming: "Streaming", seatback: "Seatback screens" };
export const WIFI_NAME: Record<WifiLevel, string> = { none: "None", paid: "Paid", free: "Free" };
export const LOYALTY_NAME: Record<LoyaltyTier, string> = { none: "None", basic: "Miles", elite: "Miles + elite tiers" };
export const CARD_NAME: Record<CardProduct, string> = { classic: "Classic card", premium: "Premium card", business: "Business card" };

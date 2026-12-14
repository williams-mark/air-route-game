import type { Day } from "@arg/contracts";
import { mixSeed } from "../rng";
import { fractionalYear } from "../time/calendar";
import { localFuelPrice, type FuelPlace } from "../world/regions";

/**
 * Jet-A price series, USD per US gallon, delivered to the aircraft on the US West Coast (excluding Hawaii premium).
 * Anchors are (calendar year as fraction, price); values between anchors are linearly interpolated, values before the
 * first are clamped, values after the last grow at FUEL_LONG_RUN_GROWTH per year (below).
 *
 * SOURCED (annual level), 2015-2025: annual means equal the FRED/EIA series AJFUELUSGULF (US Gulf Coast kerosene-type jet
 * fuel spot, USD/gal: 2015 1.522, 2016 1.252, 2017 1.558, 2018 2.027, 2019 1.879, 2020 1.099, 2021 1.858, 2022 3.374,
 * 2023 2.699, 2024 2.338, 2025 2.114) plus a flat 0.30 USD/gal West Coast into-plane premium. The 0.30 premium is an
 * APPROXIMATION (typical Gulf-to-LAX spread), not a sourced figure. The within-year SHAPE (2016 slump, 2020 collapse,
 * 2022 spike) is the older hand-drawn curve, rescaled so each calendar year averages to the sourced level; it is not
 * monthly data.
 *
 * SOURCED (monthly points), 2026: BTS "US airlines fuel cost per gallon", scheduled-service total (airline-paid): Dec 2025 2.32,
 * Mar 2026 about 3.17 (derived from the April release: April 4.11 was +29.6% on March), Apr 4.11, Jun 3.59, Jul 3.40, Aug 3.72;
 * Argus US average jet fuel 4.90 on 22 Oct 2026 (record; a single-day spot, taken here as about 4.60 for the late-October anchor).
 * 2026.10 (2.45, pre-spike), May and Sep (interpolated) are ASSUMPTIONS. BTS airline-paid cost is treated as comparable to the
 * West Coast delivered series above (their annual means differ by under 0.1 USD/gal in 2015-2025).
 *
 * ASSUMPTION, after Oct 2026 (no data exists): the spike eases over 2027 to a normalised 2.65 USD/gal by mid-2028, then grows
 * at FUEL_LONG_RUN_GROWTH (2% a year, about flat in real terms) without limit, so the series covers any campaign length.
 *
 * Before 2015: JET_A_HISTORY below, in 2015 dollars, joined to these anchors at 2015.0.
 */
export const JET_A_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [2015.0, 1.99],
  [2015.5, 1.93],
  [2016.0, 1.43],
  [2016.2, 1.38],
  [2016.8, 1.71],
  [2017.5, 1.8],
  [2018.0, 2.09],
  [2018.8, 2.55],
  [2019.0, 2.15],
  [2019.6, 2.2],
  [2020.0, 2.16],
  [2020.3, 1.06],
  [2020.7, 1.29],
  [2021.2, 1.93],
  [2021.9, 2.47],
  [2022.4, 3.94],
  [2022.5, 4.45],
  [2022.9, 3.44],
  [2023.4, 2.83],
  [2023.9, 3.04],
  [2024.4, 2.65],
  [2024.9, 2.44],
  [2025.5, 2.41],
  [2026.0, 2.35],
  [2026.1, 2.45],
  [2026.2, 3.17],
  [2026.29, 4.11],
  [2026.38, 3.85],
  [2026.46, 3.59],
  [2026.54, 3.4],
  [2026.62, 3.72],
  [2026.71, 4.0],
  [2026.81, 4.6],
  [2027.3, 3.8],
  [2027.8, 3.2],
  [2028.5, 2.65],
];

/**
 * Annual jet fuel prices before 2015, nominal USD per gallon, placed at mid-year (y + 0.5) once converted to 2015 dollars.
 * The game's fares and other costs carry no inflation term (2015 money), so earlier prices are deflated with CPI_U_ANNUAL
 * and given the same flat 0.30 West Coast into-plane premium as the 2015+ anchors (see jetAHistoryAnchors).
 *
 * SOURCED:
 * - 1972 0.115 and 1974 0.25 ("from 11.5 cents/gal in 1972 to nearly 25 cents/gal in 1974"): NASA TM X-73,109 (1976), average
 *   price paid by US airlines.
 * - 1979 0.58 and 1981 1.05: BTS "Airline Fuel Cost and Consumption" (US carriers, cost per gallon), yearly series as
 *   republished by YCharts (us_airline_fuel_cost_per_gallon_yearly).
 * - All other years: EIA, US kerosene-type jet fuel, refiner sales to end users, excluding taxes (Monthly Energy Review
 *   Table 9.7 for 1978-1985; BTS National Transportation Statistics Table 3-8 / 3-11 "Sales price of transportation fuel to
 *   end-users", which reprints the EIA series, for 1990-2014).
 * Years in between are interpolated. Before 1972 the 1972 real price is held (ASSUMPTION: jet fuel was flat at about 11 cents
 * through the late 1960s; no annual source was found).
 */
export const JET_A_HISTORY_NOMINAL: ReadonlyArray<readonly [number, number]> = [
  [1972, 0.115],
  [1974, 0.25],
  [1978, 0.387],
  [1979, 0.58],
  [1980, 0.868],
  [1981, 1.05],
  [1985, 0.796],
  [1990, 0.766],
  [1995, 0.54],
  [1998, 0.452],
  [2000, 0.899],
  [2003, 0.872],
  [2005, 1.735],
  [2006, 1.998],
  [2007, 2.165],
  [2008, 3.052],
  [2009, 1.704],
  [2010, 2.201],
  [2011, 3.054],
  [2012, 3.104],
  [2013, 2.979],
  [2014, 2.772],
];

/**
 * SOURCED: US CPI-U, all items, US city average, 1982-84 = 100 (BLS series CUUR0000SA0), annual average of the twelve monthly
 * values as republished in the datasets/cpi-us package (cpiai.csv). Only the years JET_A_HISTORY_NOMINAL needs, plus 2015.
 */
export const CPI_U_ANNUAL: Readonly<Record<number, number>> = {
  1972: 41.82, 1974: 49.31, 1978: 65.23, 1979: 72.58, 1980: 82.41, 1981: 90.92, 1985: 107.57, 1990: 130.66, 1995: 152.38,
  1998: 163.01, 2000: 172.2, 2003: 183.96, 2005: 195.29, 2006: 201.59, 2007: 207.34, 2008: 215.3, 2009: 214.54, 2010: 218.06,
  2011: 224.94, 2012: 229.59, 2013: 232.96, 2014: 236.74, 2015: 237.02,
};

/** Flat West Coast into-plane premium, USD/gal (2015 money): the APPROXIMATION the 2015+ anchors use. */
export const WEST_COAST_PREMIUM = 0.3;

/** Pre-2015 anchors in 2015 dollars, at mid-year, delivered West Coast. */
export const JET_A_HISTORY: ReadonlyArray<readonly [number, number]> = JET_A_HISTORY_NOMINAL.map(([y, p]) => [
  y + 0.5,
  Math.round((p * (CPI_U_ANNUAL[2015]! / CPI_U_ANNUAL[y]!) + WEST_COAST_PREMIUM) * 1000) / 1000,
] as const);

const ALL_ANCHORS: ReadonlyArray<readonly [number, number]> = [...JET_A_HISTORY, ...JET_A_ANCHORS];

/** ASSUMPTION: nominal growth per year of the Jet-A price after the last anchor (about 2% inflation, flat in real terms). */
export const FUEL_LONG_RUN_GROWTH = 0.02;

/** Extra USD/gal for fuel delivered in Hawaii (shipped in). Regional multipliers for the rest of the world: world/regions.ts. */
export const HAWAII_FUEL_PREMIUM = 0.35;
/** Jet-A kilograms per US gallon (density ~0.804 kg/L x 3.785 L). */
export const KG_PER_GALLON = 3.04;

/** West Coast base series, USD/gal (no regional adjustment). */
export function baseJetAPriceUsdPerGallon(day: Day): number {
  const y = fractionalYear(day);
  const a = ALL_ANCHORS;
  const [yLast, pLast] = a[a.length - 1]!;
  let price = pLast * Math.pow(1 + FUEL_LONG_RUN_GROWTH, Math.max(0, y - yLast));
  if (y <= a[0]![0]) price = a[0]![1];
  else {
    for (let i = 1; i < a.length; i++) {
      const [y1, p1] = a[i]!;
      if (y <= y1) {
        const [y0, p0] = a[i - 1]!;
        price = p0 + ((p1 - p0) * (y - y0)) / (y1 - y0);
        break;
      }
    }
  }
  return price;
}

/**
 * ASSUMPTION: the seeded market wobble around the sourced path. Weekly, mean-reverting log deviation (AR(1), PHI per week, SIGMA
 * per week; about 4.6% standard deviation) plus rare supply shocks (on average one every SHOCK_YEARS, +15% to +30%, unwinding by
 * SHOCK_PHI a week). Normalised so the long-run mean factor is 1: over a campaign the sourced path is what fuel costs on average.
 * Stateless: the factor of a week is a pure function of (seed, week), so saves need no fuel state and every caller agrees.
 */
export const FUEL_WOBBLE = { phi: 0.9, sigma: 0.02, arWeeks: 26, shockYears: 6, shockMin: 0.15, shockMax: 0.3, shockPhi: 0.97, shockWeeks: 104 } as const;

const W = FUEL_WOBBLE;
const SHOCK_P = 1 / (W.shockYears * 52);
const SHOCK_TAIL = (1 - Math.pow(W.shockPhi, W.shockWeeks)) / (1 - W.shockPhi);
/** Expected shock uplift, divided out so the mean factor is about 1. */
const SHOCK_MEAN = SHOCK_P * ((W.shockMin + W.shockMax) / 2) * SHOCK_TAIL;
const FUEL_SALT = 0x5f0e1a7;

const unit = (seed: number, n: number, k: number) => (mixSeed(mixSeed(seed, n), k) + 0.5) / 4294967296;

/** Per-seed caches: the week's innovations and the week's factor. Bounded so a long session cannot grow them without limit. */
const drawCache = new Map<number, Map<number, readonly [number, number]>>();
const factorCache = new Map<number, Map<number, number>>();

function memo<T>(store: Map<number, Map<number, T>>, seed: number, week: number, f: () => T): T {
  let m = store.get(seed);
  if (!m) {
    if (store.size > 64) store.clear();
    m = new Map();
    store.set(seed, m);
  }
  let v = m.get(week);
  if (v === undefined) {
    if (m.size > 50000) m.clear();
    v = f();
    m.set(week, v);
  }
  return v;
}

/** The week's innovations: a normal draw for the AR noise and a shock size (0 when there is none). */
function draws(seed: number, week: number): readonly [number, number] {
  return memo(drawCache, seed, week, () => {
    const s = (seed ^ FUEL_SALT) >>> 0;
    const u1 = unit(s, week, 1);
    const u2 = unit(s, week, 2);
    const eps = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * W.sigma;
    const shock = unit(s, week, 3) < SHOCK_P ? W.shockMin + (W.shockMax - W.shockMin) * unit(s, week, 4) : 0;
    return [eps, shock] as const;
  });
}

/** Variance of the truncated AR sum, so exp(x - var/2) has mean 1. */
const AR_VAR = (W.sigma * W.sigma * (1 - Math.pow(W.phi, 2 * W.arWeeks))) / (1 - W.phi * W.phi);

/** Fuel factor of a whole sim week (week 0 starts on day 0). */
export function fuelWeekFactor(seed: number, week: number): number {
  return memo(factorCache, seed, week, () => {
    let x = 0;
    let shock = 0;
    for (let k = 0; k < W.shockWeeks; k++) {
      const [eps, sh] = draws(seed, week - k);
      if (k < W.arWeeks) x += Math.pow(W.phi, k) * eps;
      if (sh > 0) shock += Math.pow(W.shockPhi, k) * sh;
    }
    return (Math.exp(x - AR_VAR / 2) * (1 + shock)) / (1 + SHOCK_MEAN);
  });
}

/**
 * A scenario's authored supply shock (markets review #4): from `day` the price is `size` higher (0.3 = +30%), the excess shrinking
 * by `phi` a week (default FUEL_WOBBLE.shockPhi, about a two-year unwind). Multiplies on top of the seeded wobble.
 */
export interface FuelShock { day: Day; size: number; phi?: number }

/** Where a price comes from: the world seed alone, or the seed plus a scenario's dated shocks (`fuelSeedOf`). */
export type FuelSeed = number | { seed: number; shocks: readonly FuelShock[] };

/** The authored shocks' factor on a day: 1 before the first, smooth after (no step beyond the shock's own day). */
export function fuelShockFactor(shocks: readonly FuelShock[], day: Day): number {
  let f = 1;
  for (const sh of shocks) {
    if (day < sh.day) continue;
    f *= 1 + sh.size * Math.pow(sh.phi ?? W.shockPhi, (day - sh.day) / 7);
  }
  return f;
}

/** Seeded factor on the sourced price for a day, linear between week midpoints so the price never steps. 1 without a seed. */
export function fuelIndexFactor(seed: FuelSeed | undefined, day: Day): number {
  if (seed === undefined) return 1;
  if (typeof seed !== "number") return fuelIndexFactor(seed.seed, day) * fuelShockFactor(seed.shocks, day);
  const t = day / 7 - 0.5;
  const w = Math.floor(t);
  const f = t - w;
  return fuelWeekFactor(seed, w) * (1 - f) + fuelWeekFactor(seed, w + 1) * f;
}

/** The fuel source of a game: the world seed, with the scenario's shocks when it has any (a plain number otherwise, as before). */
export function fuelSeedOf(state: { world: { seed: number }; params: { fuelShocks?: readonly FuelShock[] } }): FuelSeed {
  const shocks = state.params.fuelShocks;
  return shocks && shocks.length > 0 ? { seed: state.world.seed, shocks } : state.world.seed;
}

/** The market (West Coast) price a seeded world pays on a day: the sourced path times the seeded factor. */
export function marketJetAPriceUsdPerGallon(day: Day, seed?: FuelSeed): number {
  return baseJetAPriceUsdPerGallon(day) * fuelIndexFactor(seed, day);
}

/**
 * Jet-A price at a place on a day. `place` is an airport (US state or European country rules of world/regions.ts) or a bare state code
 * ("CA", "HI"). CA, OR, WA and unknown places are the base series; HI adds 0.35 USD/gal exactly as before.
 */
export function jetAPriceUsdPerGallon(day: Day, place: FuelPlace = "CA", seed?: FuelSeed): number {
  return localFuelPrice(marketJetAPriceUsdPerGallon(day, seed), day, place);
}

export function jetAPriceUsdPerKg(day: Day, place: FuelPlace = "CA", seed?: FuelSeed): number {
  return jetAPriceUsdPerGallon(day, place, seed) / KG_PER_GALLON;
}

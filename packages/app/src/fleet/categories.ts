// Pure helpers for aircraft categories in the Fleet view and the route screens. The sim owns the rules (planner/categories.ts).
import { categoryCovering, categoryOfAircraft, sizeClassName, type AircraftCategory, type PlannerCommand, type SimState } from "@arg/sim";
import type { AircraftType, CabinLayout } from "@arg/contracts";

export type CategoryFilter = "all" | "none" | string;

/** Categories of a game, sorted by name. */
export function categoriesOf(sim: SimState | null): AircraftCategory[] {
  return Object.values(sim?.planner?.categories ?? {}).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

/** Category id of each aircraft id (aircraft in no category are absent). */
export function aircraftCategories(sim: SimState | null): Map<string, string> {
  return sim ? categoryOfAircraft(sim.planner, sim.world.fleet) : new Map();
}

/**
 * The category a new route or order of `typeId` defaults to: the one most aircraft of the type are in (explicit choices count),
 * else the category whose automatic types include it, else one named after the type's size class. Undefined when none fits.
 */
export function defaultCategoryFor(sim: SimState | null, type: Pick<AircraftType, "id" | "widebody" | "maxSeats"> | undefined): AircraftCategory | undefined {
  if (!sim || !type) return undefined;
  const cats = sim.planner?.categories ?? {};
  const of = categoryOfAircraft(sim.planner, sim.world.fleet.filter((a) => a.typeId === type.id));
  const n = new Map<string, number>();
  for (const c of of.values()) n.set(c, (n.get(c) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  if (top && cats[top[0]]) return cats[top[0]];
  const name = sizeClassName(type).toLowerCase();
  return categoryCovering(sim.planner, type.id) ?? Object.values(cats).find((c) => c.name.toLowerCase() === name);
}

/** A free name for a new category for `type`: its size class ("Narrowbody"), else the class and the type ("Narrowbody A321neo"). */
export function suggestCategoryName(sim: SimState | null, type: Pick<AircraftType, "widebody" | "maxSeats">, typeLabel: string): string {
  const taken = new Set(Object.values(sim?.planner?.categories ?? {}).map((c) => c.name.toLowerCase()));
  const base = sizeClassName(type);
  if (!taken.has(base.toLowerCase())) return base;
  const withType = `${base} ${typeLabel}`.slice(0, 40);
  return taken.has(withType.toLowerCase()) ? `${typeLabel} fleet`.slice(0, 40) : withType;
}

/**
 * Commands that put the aircraft of `type` in `categoryId` from now on: the type joins the category's automatic types when no
 * other category claims it, so later deliveries, offers and used aircraft of the type follow without a choice.
 */
export function adoptTypeCommand(sim: SimState | null, categoryId: string, typeId: string): PlannerCommand | null {
  const cat = sim?.planner?.categories?.[categoryId];
  if (!cat || cat.autoTypeIds.includes(typeId) || categoryCovering(sim!.planner, typeId)) return null;
  return { kind: "updateCategory", categoryId, autoTypeIds: [...cat.autoTypeIds, typeId] };
}

/** True when an aircraft passes the category filter. */
export function inCategory(aircraftId: string, filter: CategoryFilter, cats: ReadonlyMap<string, string>): boolean {
  if (filter === "all") return true;
  const c = cats.get(aircraftId);
  return filter === "none" ? c === undefined : c === filter;
}

/** Seats per cabin as First/Business/Premium economy/Economy, e.g. "0/12/0/150" for a 162-seat two-class 737-800. */
export function seatSplit(layout: CabinLayout | undefined): string {
  if (!layout) return "–";
  const n = { F: 0, J: 0, W: 0, Y: 0 };
  for (const s of layout.sections) n[s.cls] += s.rows * s.seatsAcross;
  return `${n.F}/${n.J}/${n.W}/${n.Y}`;
}

/** Natural A-Z order of type names ("A320ceo" before "A320neo" before "A321ceo", "737" before "1011"). */
/** Aircraft per category among those based at `hub` ("all": every hub; no hub set means the home hub), like the type table. */
export function categoryCounts(fleet: readonly { id: string; hub?: string }[], cats: ReadonlyMap<string, string>, hub: string, home?: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of fleet) {
    const c = cats.get(a.id);
    if (c && (hub === "all" || (a.hub ?? home) === hub)) m.set(c, (m.get(c) ?? 0) + 1);
  }
  return m;
}

export const byName =(a: string, b: string): number => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

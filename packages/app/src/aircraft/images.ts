// White-tail side views for the aircraft tiles: rendered images supplied by the owner (Dec 2026), one WebP per type in
// public/aircraft/ (800 px wide, transparent, nose left, trimmed to the aircraft). drawings.json lists the types that
// have one; a type without one falls back to the simple SideView silhouette. scripts/sideviews (the older SVG generator)
// no longer feeds these files.
import drawings from "./drawings.json";
import { imageSource } from "./imageSource";

export const AIRCRAFT_DRAWINGS: ReadonlySet<string> = new Set(drawings);

/** URL of a type's side-view drawing, or null when it has none (the tile then draws the generic side view). */
export function aircraftImageUrl(typeId: string, base: string = import.meta.env.BASE_URL): string | null {
  return AIRCRAFT_DRAWINGS.has(typeId) ? imageSource(typeId, base) : null;
}

import type { Rgba } from "./types";

export interface MapColors {
  water: string; landFocus: string; landBorder: string; coastGlow: string;
  /** Model-airport diorama: land as a raised tile with a beach (`--map-diorama: 1`); `landSide` is the tile's visible edge. */
  diorama: boolean; landSide: string;
  /** Wave marks on the sea (`--map-wave`, model look only; empty = plain water). */
  wave: string;
  profit: Rgba; marginal: Rgba; loss: Rgba; planned: Rgba; casing: Rgba; select: Rgba; rival: Rgba;
  airportFill: Rgba; airportStroke: Rgba; airportHub: Rgba; aircraft: Rgba; label: Rgba; labelHalo: Rgba;
}

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
function rgba(name: string, a = 255): Rgba {
  const h = css(name).replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16), a];
}

/** Reads the current look's map colours from CSS variables (call after data-skin changed). */
export function readMapColors(): MapColors {
  return {
    water: css("--map-water"), landFocus: css("--map-land-focus"),
    landBorder: css("--map-land-border"), coastGlow: css("--map-coast-glow"),
    diorama: css("--map-diorama") === "1", landSide: css("--map-land-side") || css("--map-land-border"), wave: css("--map-wave"),
    profit: rgba("--route-profit"), marginal: rgba("--route-marginal"), loss: rgba("--route-loss"),
    planned: rgba("--route-planned"), casing: rgba("--route-casing", 150), select: rgba("--route-select"), rival: rgba("--route-rival", 100),
    airportFill: rgba("--airport-fill"), airportStroke: rgba("--airport-stroke"), airportHub: rgba("--airport-hub"),
    aircraft: rgba("--aircraft"), label: rgba("--map-label"), labelHalo: rgba("--map-label-halo"),
  };
}

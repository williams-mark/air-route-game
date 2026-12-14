import type { ComponentType } from "react";
import type { ViewId } from "../store";
import { IconFinance, IconFleet, IconPlanner, IconCabin, IconMap, IconOrders, IconRoutes, IconSettings, IconRivals, IconHubBoard, IconHubs, IconFarePolicy, IconService } from "./icons";

/** The fleet planner panel is retired (code kept). Set to true to bring back its toolbar entry, shortcut and page. */
export const PLANNER_ENABLED = false;

const ALL_VIEWS: Array<{ id: ViewId; label: string; Icon: ComponentType<{ size?: number }>; /** One-word sign label (departure-hall skin). */ short: string; /** Alt shortcut key (KeyboardEvent.key). */ key: string; code?: string; /** Toolbar group (deep dive #29). */ group: ViewGroup }> = [
  { id: "map", short: "Map", label: "Map", Icon: IconMap, key: "1", group: "ops" },
  { id: "routes", short: "Routes", label: "Routes", Icon: IconRoutes, key: "2", group: "ops" },
  { id: "fleet", short: "Fleet", label: "Fleet", Icon: IconFleet, key: "3", group: "ops" },
  { id: "hubs", short: "Hubs", label: "Hubs", Icon: IconHubs, key: "-", code: "Minus", group: "ops" },
  { id: "farepolicy", short: "Fares", label: "Fare policy", Icon: IconFarePolicy, key: "=", code: "Equal", group: "commercial" },
  { id: "service", short: "Service", label: "Service & loyalty", Icon: IconService, key: "[", code: "BracketLeft", group: "commercial" },
  { id: "planner", short: "Planner", label: "Planner", Icon: IconPlanner, key: "4", group: "company" },
  { id: "orders", short: "Orders", label: "Orders / Offers", Icon: IconOrders, key: "5", group: "company" },
  { id: "finance", short: "Finance", label: "Finance", Icon: IconFinance, key: "6", group: "company" },
  { id: "rivals", short: "Rivals", label: "Competitors", Icon: IconRivals, key: "7", group: "commercial" },
  { id: "settings", short: "Settings", label: "Settings", Icon: IconSettings, key: "8", group: "settings" },
  { id: "cabin", short: "Cabin", label: "Cabin designer", Icon: IconCabin, key: "9", group: "commercial" },
  { id: "hubboard", short: "Board", label: "Hub board", Icon: IconHubBoard, key: "0", group: "company" },
];

/** Toolbar groups in order: Operations, Commercial, Company, then Settings on its own (deep dive #29: the signs read as three sets, not eleven equals). */
export type ViewGroup = "ops" | "commercial" | "company" | "settings";
export const VIEW_GROUPS: ReadonlyArray<{ id: ViewGroup; label: string }> = [
  { id: "ops", label: "Operations" }, { id: "commercial", label: "Commercial" }, { id: "company", label: "Company" }, { id: "settings", label: "Settings" },
];
const groupIndex = (g: ViewGroup) => VIEW_GROUPS.findIndex((x) => x.id === g);
export const VIEWS = ALL_VIEWS.filter((v) => v.id !== "planner" || PLANNER_ENABLED).sort((a, b) => groupIndex(a.group) - groupIndex(b.group));

/** Text of a view's Alt shortcut, e.g. "Alt+3". */
export const viewShortcut = (v: { key: string }): string => `Alt+${v.key}`;
/** The view an Alt+key press selects (by key, or by physical code for punctuation keys), or undefined. */
export function viewForKey(e: { key: string; code?: string }): (typeof VIEWS)[number] | undefined {
  return VIEWS.find((v) => v.key === e.key || (v.code !== undefined && v.code === e.code));
}

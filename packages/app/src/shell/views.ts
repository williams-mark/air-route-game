import type { ComponentType } from "react";
import type { ViewId } from "../store";
import { IconFinance, IconFleet, IconPlanner, IconCabin, IconMap, IconOrders, IconRoutes, IconSettings, IconRivals, IconHubBoard, IconHubs, IconFarePolicy, IconService } from "./icons";

/** The fleet planner panel is retired (code kept). Set to true to bring back its toolbar entry, shortcut and page. */
export const PLANNER_ENABLED = false;

const ALL_VIEWS: Array<{ id: ViewId; label: string; Icon: ComponentType<{ size?: number }>; /** One-word sign label (departure-hall skin). */ short: string; /** Alt shortcut key (KeyboardEvent.key). */ key: string; code?: string }> = [
  { id: "map", short: "Map", label: "Map", Icon: IconMap, key: "1" },
  { id: "routes", short: "Routes", label: "Routes", Icon: IconRoutes, key: "2" },
  { id: "fleet", short: "Fleet", label: "Fleet", Icon: IconFleet, key: "3" },
  { id: "hubs", short: "Hubs", label: "Hubs", Icon: IconHubs, key: "-", code: "Minus" },
  { id: "farepolicy", short: "Fares", label: "Fare policy", Icon: IconFarePolicy, key: "=", code: "Equal" },
  { id: "service", short: "Service", label: "Service & loyalty", Icon: IconService, key: "[", code: "BracketLeft" },
  { id: "planner", short: "Planner", label: "Planner", Icon: IconPlanner, key: "4" },
  { id: "orders", short: "Orders", label: "Orders / Offers", Icon: IconOrders, key: "5" },
  { id: "finance", short: "Finance", label: "Finance", Icon: IconFinance, key: "6" },
  { id: "rivals", short: "Rivals", label: "Competitors", Icon: IconRivals, key: "7" },
  { id: "settings", short: "Settings", label: "Settings", Icon: IconSettings, key: "8" },
  { id: "cabin", short: "Cabin", label: "Cabin designer", Icon: IconCabin, key: "9" },
  { id: "hubboard", short: "Board", label: "Hub board", Icon: IconHubBoard, key: "0" },
];

export const VIEWS = ALL_VIEWS.filter((v) => v.id !== "planner" || PLANNER_ENABLED);

/** Text of a view's Alt shortcut, e.g. "Alt+3". */
export const viewShortcut = (v: { key: string }): string => `Alt+${v.key}`;
/** The view an Alt+key press selects (by key, or by physical code for punctuation keys), or undefined. */
export function viewForKey(e: { key: string; code?: string }): (typeof VIEWS)[number] | undefined {
  return VIEWS.find((v) => v.key === e.key || (v.code !== undefined && v.code === e.code));
}

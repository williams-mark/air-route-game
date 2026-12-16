/**
 * "Open Finance at the fuel card" requests, from the inspector's $/gal link. A counter rather than a flag: Finance subscribes, so a
 * request made while it is already showing scrolls at once, and each request is answered once whether or not a Fuel card is there,
 * so none is left to fire on a later visit. Reads are pure, so StrictMode's double render is harmless.
 */
let seq = 0;
let handled = 0;
const subs = new Set<() => void>();
export function focusFinanceFuel(): void { seq++; subs.forEach((f) => f()); }
export function subscribeFuelFocus(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
export function fuelFocusSeq(): number { return seq; }
/** True if request `req` has not been answered yet. */
export function fuelFocusPending(req: number): boolean { return req > handled; }
export function markFuelFocusHandled(req: number): void { handled = Math.max(handled, req); }

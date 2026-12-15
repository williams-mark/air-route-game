/** Set by a "$X/gal" link (routes/creatorParts FuelCheck); Finance's fuel panel scrolls itself into view once mounted, then clears it. */
let pending = false;
export function focusFinanceFuel(): void { pending = true; }
/** Read without clearing: a render may run twice (StrictMode), so the request is cleared in an effect with `clearFuelFocus`. */
export function peekFuelFocus(): boolean { return pending; }
export function clearFuelFocus(): void { pending = false; }

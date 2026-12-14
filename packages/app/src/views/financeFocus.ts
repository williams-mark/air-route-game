/** Set by a "$X/gal" link (routes/creatorParts FuelCheck); Finance's fuel panel scrolls itself into view once mounted, then clears it. */
let pending = false;
export function focusFinanceFuel(): void { pending = true; }
export function takeFuelFocus(): boolean { const p = pending; pending = false; return p; }

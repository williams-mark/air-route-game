// Single-file build only (aliased in vite.config.ts): every side view inlined as a data URL, so the one
// HTML file a beta tester opens from disk needs nothing beside it.
const inlined = import.meta.glob<string>("/public/aircraft/*.webp", { query: "?inline", import: "default", eager: true });

export function imageSource(typeId: string, _base: string): string {
  return inlined[`/public/aircraft/${typeId}.webp`] ?? "";
}

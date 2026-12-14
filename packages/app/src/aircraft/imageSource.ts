// Where a side-view image is served from. The normal build serves public/aircraft/*.webp as separate files;
// `vite build --mode single` swaps this module for imageSource.single.ts, which inlines them (see vite.config.ts).
export function imageSource(typeId: string, base: string): string {
  return `${base}aircraft/${typeId}.webp`;
}

/**
 * UI click sound, synthesized with Web Audio: no audio file to source or license, nothing to download.
 * A short band-passed noise transient (the "tick") over a fast-decaying triangle blip (the "body").
 * Played on pointerdown, so the sound lands with the press animation, and on Enter/Space for keyboard users.
 * Volume and on/off come from the UI store (Settings); the AudioContext is created on the first press,
 * which counts as the user gesture browsers require.
 */

/** Minimum gap between two clicks; a double-click or a held key should not machine-gun. */
export const MIN_GAP_MS = 45;

export type ClickKind = "press" | "toggle-on" | "toggle-off";

/** Pure: should a click at `now` sound, given the last one at `last`? */
export function shouldPlay(now: number, last: number | null): boolean {
  return last === null || now - last >= MIN_GAP_MS;
}

/** Pure: clamp a stored volume (0-100, default 60) from untrusted storage. */
export function parseVolume(raw: string | null): number {
  const n = Number(raw);
  if (raw === null || raw === "" || !Number.isFinite(n)) return 60;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Pure: pitch factors per kind. A toggle switching on is a touch brighter than one switching off. */
export function pitchFor(kind: ClickKind): number {
  return kind === "toggle-on" ? 1.12 : kind === "toggle-off" ? 0.9 : 1;
}

/** Element that should click, or null: enabled buttons and role=button/switch/tab/option controls. */
export function clickTarget(start: EventTarget | null): HTMLElement | null {
  if (!(start instanceof Element)) return null;
  const el = start.closest<HTMLElement>('button, [role="button"], [role="switch"], [role="tab"], [role="option"]');
  if (!el) return null;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
  if (el.closest('[data-sound="off"]')) return null;
  return el;
}

/** What the press will do: a toggle reports the state it is about to switch to. */
function kindOf(el: HTMLElement): ClickKind {
  const state = el.getAttribute("aria-pressed") ?? el.getAttribute("aria-checked");
  if (state === "true") return "toggle-off";
  if (state === "false") return "toggle-on";
  return "press";
}

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let last: number | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.03), ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  return ctx;
}

/** Schedule one click on `ac` at time `t`. Exported for the offline render check. */
export function scheduleClick(ac: BaseAudioContext, buf: AudioBuffer, t: number, volume: number, kind: ClickKind): void {
  const v = (volume / 100) ** 1.6 * 0.5; // perceptual curve; 0.5 peak keeps headroom
  if (v <= 0) return;
  const p = pitchFor(kind);
  const out = ac.createGain();
  out.gain.value = v;
  out.connect(ac.destination);

  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = 3200 * p; bp.Q.value = 0.9;
  const ng = ac.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(0.55, t + 0.001);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
  src.connect(bp).connect(ng).connect(out);
  src.start(t); src.stop(t + 0.03);

  const osc = ac.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(1150 * p, t);
  osc.frequency.exponentialRampToValueAtTime(620 * p, t + 0.035);
  const og = ac.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.45, t + 0.002);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  osc.connect(og).connect(out);
  osc.start(t); osc.stop(t + 0.05);
}

export function playClick(volume: number, kind: ClickKind = "press"): void {
  const now = performance.now();
  if (!shouldPlay(now, last)) return;
  last = now;
  const ac = audio();
  if (!ac || !noise) return;
  if (ac.state === "suspended") void ac.resume();
  scheduleClick(ac, noise, ac.currentTime + 0.002, volume, kind);
}

/**
 * Listen for presses on the whole document. `settings` is read on every press so Settings changes apply at once.
 * Returns an uninstall function.
 */
export function installClickSound(settings: () => { on: boolean; volume: number }): () => void {
  const fire = (target: EventTarget | null) => {
    const s = settings();
    if (!s.on || s.volume <= 0 || document.hidden) return;
    const el = clickTarget(target);
    if (el) playClick(s.volume, kindOf(el));
  };
  const onPointer = (e: PointerEvent) => { if (e.button === 0) fire(e.target); };
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    fire(t);
  };
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("keydown", onKey, true);
  return () => {
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("keydown", onKey, true);
  };
}

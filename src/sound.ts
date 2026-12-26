import { clamp, hashNoise } from "./noise";
import type { Point } from "./renderer";
import type { WorldEventKind } from "./simulation";
import { effects, synthesize, type Effect, type InterfaceEffect } from "./sound-effects";

export type CellAction = "seed" | "pulse" | "collect" | "clear" | "cache-release";
const ecology: Partial<Record<WorldEventKind, [effect: Effect, level: number]>> = {
  mature: ["bloom", 0.43],
  "mature-pulse": ["pulse", 0.3],
  seed: ["seed", 0.28],
  "egg-laid": ["drop", 0.32],
  hatch: ["hatch", 0.53],
  "pod-formed": ["drop", 0.25],
  "pod-drift": ["flow", 0.18],
  pod: ["splash", 0.38],
  "fruit-grown": ["bloom", 0.3],
  "fruit-eaten": ["drop", 0.28],
  "cache-drop": ["shimmer", 0.26],
  decay: ["decay", 0.2],
  landing: ["drop", 0.24],
  splash: ["splash", 0.45],
  "mote-release": ["mote", 0.16],
  "mote-settle": ["seed", 0.35],
  "flux-release": ["pulse", 0.29],
  pollen: ["shimmer", 0.46],
  exchange: ["shimmer", 0.36],
  "energy-flow": ["flow", 0.15],
  "water-flow": ["flow", 0.18],
};

export class GameSound {
  private context?: AudioContext;
  private readonly buffers = new Map<Effect, AudioBuffer>();
  private readonly voices = new Set<AudioBufferSourceNode>();
  private pending?: { effect: Effect; level: number; pan: number; pitch: number };
  private nextEvent = 0;
  private lastEffect?: Effect;
  private lastUI?: { effect: InterfaceEffect; time: number };
  private active = true;

  // Only create the device in response to input. Returning to a visible tab
  // can resume a previously unlocked context without opening a new one.
  async unlock(): Promise<void> {
    if (!this.active || typeof AudioContext === "undefined") return;
    try {
      const context = (this.context ??= new AudioContext());
      if (context.state !== "running") await context.resume();
    } catch {
      // Audio can be unavailable even in browsers that expose AudioContext.
    }
  }

  setActive(active: boolean, confirmation?: InterfaceEffect): void {
    this.active = active;
    if (!active) {
      this.silence();
      void this.context?.suspend().catch(() => {});
    } else if (confirmation) {
      void this.unlock().then(() => this.playUI(confirmation));
    } else if (this.context) void this.unlock();
  }

  silence(): void {
    this.pending = undefined;
    this.lastUI = undefined;
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }

  playUI(effect: InterfaceEffect): void {
    const context = this.context;
    if (!context || !this.active || context.state !== "running") return;
    // Continuous gestures can report a new position on every frame.
    const now = context.currentTime;
    const interval = effect === "zoomIn" || effect === "zoomOut" ? 0.14 : 0.07;
    if (effect === this.lastUI?.effect && now - this.lastUI.time < interval) return;
    this.lastUI = { effect, time: now };
    this.play(effect, 0.14);
  }

  // Keep only the most prominent visible event across all ticks in this frame.
  observe(kind: WorldEventKind, position: Point): void {
    const cue = ecology[kind];
    if (!cue || !this.active || !this.context) return;
    const [effect, volume] = cue;
    const { x, y } = position;
    const level = volume / (1 + x * x + y * y);
    if (this.pending && level <= this.pending.level) return;
    this.pending = {
      effect,
      level,
      pan: clamp(x, -1, 1) * 0.7,
      pitch: 0.9 + 0.2 * hashNoise(x * 100, y * 100, Math.floor(this.context.currentTime * 10)),
    };
  }

  // Player commands take precedence over their side effects, even while paused.
  playWorld(zoomFraction: number, action?: CellAction): void {
    const event = this.pending;
    this.pending = undefined;
    const context = this.context;
    if (!context || !this.active || context.state !== "running") return;
    const now = context.currentTime;
    const gain = 0.07 + 0.23 * zoomFraction;
    if (action) {
      this.play(action, gain);
    } else {
      if (!event || now < this.nextEvent) return;
      if (event.effect === this.lastEffect && now < this.nextEvent + 0.7) return;
      this.play(event.effect, gain * event.level, event.pan, event.pitch);
      this.lastEffect = event.effect;
    }
    this.nextEvent = now + 0.38;
  }

  private play(effect: Effect, volume: number, pan = 0, pitch = 1): void {
    const context = this.context;
    if (!context || this.voices.size >= 8) return;
    let buffer = this.buffers.get(effect);
    if (!buffer) {
      const samples = synthesize(effects[effect], context.sampleRate);
      buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.buffers.set(effect, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    if (pan && context.createStereoPanner) {
      const stereo = context.createStereoPanner();
      stereo.pan.value = pan;
      gain.connect(stereo).connect(context.destination);
    } else gain.connect(context.destination);
    this.voices.add(source);
    source.addEventListener("ended", () => this.voices.delete(source), { once: true });
    source.start();
  }
}

const soundPreference = "hexstrategy.sound";

export function setupSound(): GameSound {
  const sound = new GameSound();
  let enabled = true;
  try {
    enabled = localStorage.getItem(soundPreference) !== "off";
  } catch {
    // Preferences are optional when storage is blocked.
  }
  const switches = document.querySelectorAll<HTMLButtonElement>(".sound-toggle");
  function updateSwitches(): void {
    for (const button of switches) {
      button.setAttribute("aria-pressed", String(enabled));
      button.title = enabled ? "Mute sound effects" : "Enable sound effects";
    }
  }
  sound.setActive(enabled && !document.hidden);
  updateSwitches();
  for (const button of switches) {
    button.addEventListener("click", () => {
      enabled = !enabled;
      sound.setActive(enabled && !document.hidden, "open");
      updateSwitches();
      try {
        localStorage.setItem(soundPreference, enabled ? "on" : "off");
      } catch {
        // The switch still works for this page.
      }
    });
  }
  for (const type of ["pointerdown", "keydown", "click"]) {
    document.addEventListener(
      type,
      (event) => {
        if (event.target instanceof Element && event.target.closest(".sound-toggle")) return;
        void sound.unlock();
      },
      true,
    );
  }
  // Listen to summary activation, not automatic closures during selection changes.
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const details = event.target.closest("summary")?.parentElement;
    if (details instanceof HTMLDetailsElement) sound.playUI(details.open ? "back" : "open");
  });
  document.addEventListener("visibilitychange", () => {
    sound.setActive(enabled && !document.hidden);
  });
  return sound;
}

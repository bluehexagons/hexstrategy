import { clamp, hashNoise } from "./noise";
import type { Point } from "./renderer";
import type { WorldEventKind } from "./simulation";
import { effects, synthesize, type Effect } from "./sound-effects";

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
  enabled = true;

  // Only user gestures may create or retry the audio device.
  unlock(): void {
    if (!this.enabled || typeof AudioContext === "undefined") return;
    try {
      const context = (this.context ??= new AudioContext());
      if (context.state !== "running") void context.resume().catch(() => {});
    } catch {
      // Audio can be unavailable even in browsers that expose AudioContext.
    }
  }

  silence(): void {
    this.pending = undefined;
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }

  // Keep only the most prominent visible event across all ticks in this frame.
  observe(kind: WorldEventKind, position: Point): void {
    const cue = ecology[kind];
    if (!cue || !this.enabled || !this.context) return;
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
    if (!context || !this.enabled || context.state !== "running") return;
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
    if (!context || !this.enabled || this.voices.size >= 8) return;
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
  try {
    sound.enabled = localStorage.getItem(soundPreference) !== "off";
  } catch {
    // Preferences are optional when storage is blocked.
  }
  const switches = document.querySelectorAll<HTMLButtonElement>(".sound-toggle");
  function updateSwitches(): void {
    for (const button of switches) {
      button.setAttribute("aria-pressed", String(sound.enabled));
      button.title = sound.enabled ? "Mute sound effects" : "Enable sound effects";
    }
  }
  updateSwitches();
  for (const button of switches) {
    button.addEventListener("click", () => {
      sound.enabled = !sound.enabled;
      if (sound.enabled) sound.unlock();
      else sound.silence();
      updateSwitches();
      try {
        localStorage.setItem(soundPreference, sound.enabled ? "on" : "off");
      } catch {
        // The switch still works for this page.
      }
    });
  }
  for (const type of ["pointerdown", "keydown", "click"]) {
    document.addEventListener(type, () => sound.unlock(), true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) sound.silence();
  });
  return sound;
}

import { MixMeter } from "./mix-meter";
import { clamp, hashNoise } from "./noise";
import { AmbienceBank } from "./ambience-bank";
import { layers, type Layer, type Soundscape } from "./ambience";
import type { Point } from "./renderer";
import type { Thing, WorldEventKind } from "./simulation";
import {
  effects,
  synthesize,
  voiceOf,
  voicedEffect,
  type Voice,
  type Effect,
  type InterfaceEffect,
} from "./sound-effects";

export type CellAction = "seed" | "pulse" | "collect" | "clear" | "cache-release";
const ecology: Partial<Record<WorldEventKind, [effect: Effect, level: number]>> = {
  mature: ["bloom", 0.43],
  "mature-pulse": ["pulse", 0.3],
  seed: ["seed", 0.28],
  "egg-laid": ["drop", 0.32],
  hatch: ["hatch", 0.53],
  "pod-formed": ["drop", 0.25],
  "pod-drift": ["bubble", 0.18],
  pod: ["splash", 0.38],
  "fruit-grown": ["bloom", 0.3],
  "fruit-eaten": ["drop", 0.28],
  "husk-drop": ["rustle", 0.31],
  "litter-drift": ["rustle", 0.14],
  "cache-drop": ["shimmer", 0.26],
  decay: ["decay", 0.2],
  landing: ["drop", 0.24],
  splash: ["splash", 0.45],
  "mote-release": ["mote", 0.16],
  "mote-trait": ["crystal", 0.26],
  "mote-feed": ["mote", 0.15],
  "mote-fade": ["fade", 0.12],
  "mote-settle": ["seed", 0.35],
  "pool-deep": ["bubble", 0.21],
  "salt-form": ["crystal", 0.18],
  "salt-wash": ["splash", 0.18],
  "flux-release": ["pulse", 0.29],
  pollen: ["shimmer", 0.46],
  exchange: ["exchange", 0.36],
  "energy-flow": ["flow", 0.15],
  "water-flow": ["bubble", 0.18],
};

const highlights = new Set<WorldEventKind>([
  "mature",
  "hatch",
  "pollen",
  "exchange",
  "mote-settle",
]);
const MAX_VOICES = 8;
const ambienceGain: Soundscape = { rain: 0.038, wind: 0.024, water: 0.034, field: 0.028 };

// Ease to silence over the outer third of either axis, including corners.
function edgeGain(coordinate: number): number {
  const t = clamp(3 * (1 - Math.abs(coordinate)));
  return t * t * (3 - 2 * t);
}

function distanceGain({ x, y }: Point): number {
  return (edgeGain(x) * edgeGain(y)) / (1 + x * x + y * y);
}

function stereoPan(x: number): number {
  return clamp(x, -1, 1) * 0.7;
}

interface WorldCue {
  effect: Effect;
  highlight: boolean;
  group: string;
  level: number;
  pan: number;
  pitch: number;
  delayMs: number;
  form?: Readonly<Thing>;
}

export const channels = ["actions", "ecology", "ambience", "interface"] as const;
type Channel = (typeof channels)[number];
const quietGain: Record<Channel, number> = {
  actions: 0.65,
  ecology: 0.48,
  ambience: 0.4,
  interface: 0.56,
};

export class GameSound {
  readonly volume = { actions: 1, ecology: 1, ambience: 1, interface: 1 };
  quiet = false;
  private context?: AudioContext;
  private mix?: MixMeter;
  private skipped = 0;
  private dropped = 0;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly voiceBuffers = new Map<string, AudioBuffer>();
  private readonly voices = new Map<AudioBufferSourceNode, Effect>();
  private variation = 0;
  private readonly ambience = new AmbienceBank();
  private readonly loops = new Map<
    Layer,
    { source: AudioBufferSourceNode; level: AudioParam; target: number; fading: boolean }
  >();
  private pending?: WorldCue;
  private nextEvent = 0;
  private nextRoutine = 0;
  private readonly cooldowns = new Map<string, number>();
  private waiting?: { until: number; play: () => void };
  private active = true;

  resetStats(): void {
    this.skipped = this.dropped = 0;
  }

  readStats() {
    return {
      voices: this.voices.size,
      maxVoices: MAX_VOICES,
      layers: this.loops.size,
      maxLayers: layers.length,
      skipped: this.skipped,
      dropped: this.dropped,
      levels: this.active ? this.mix?.read() : undefined,
    };
  }

  stopMeter(): void {
    this.mix?.disconnect();
  }

  get needsUnlock(): boolean {
    return this.active && typeof AudioContext !== "undefined" && this.context?.state !== "running";
  }

  // Only create the device in response to input. Returning to a visible tab
  // can resume a previously unlocked context without opening a new one.
  async unlock(): Promise<void> {
    if (!this.active || typeof AudioContext === "undefined") return;
    try {
      if (this.context?.state === "closed") {
        this.silence();
        this.stopMeter();
        this.mix = undefined;
        this.context = undefined;
        this.buffers.clear();
        this.voiceBuffers.clear();
        this.ambience.reset();
      }
      const context = (this.context ??= new AudioContext());
      try {
        this.mix ??= new MixMeter(context);
      } catch {
        // Playback can still route directly to the device.
      }
      if (context.state !== "running") await context.resume();
      if (this.context !== context || context.state !== "running") return;
      const waiting = this.waiting;
      this.waiting = undefined;
      if (waiting && performance.now() < waiting.until) waiting.play();
    } catch {
      // Audio can be unavailable even in browsers that expose AudioContext.
    }
  }

  setActive(active: boolean, confirmation?: InterfaceEffect): void {
    this.active = active;
    if (!active) {
      this.stopMeter();
      this.silence();
      void this.context?.suspend().catch(() => {});
    } else if (this.context || confirmation) {
      void this.unlock();
      if (confirmation) this.playUI(confirmation);
    }
  }

  silence(): void {
    for (const { source } of this.loops.values()) this.stop(source);
    this.loops.clear();
    this.pending = undefined;
    this.waiting = undefined;
    this.cooldowns.clear();
    this.nextEvent = this.nextRoutine = 0;
    for (const voice of this.voices.keys()) this.stop(voice);
  }

  private stop(voice: AudioBufferSourceNode): void {
    try {
      voice.stop();
    } catch {
      // A disconnected device may already have discarded this source.
    }
    this.voices.delete(voice);
  }

  // Keep just the latest input while a user gesture is unlocking audio.
  // Never replay old feedback when a browser defers permission indefinitely.
  private onInput(play: (now: number) => void): void {
    const context = this.context;
    if (!context || !this.active) return;
    if (context.state === "running") {
      this.waiting = undefined;
      play(context.currentTime);
    } else this.waiting = { until: performance.now() + 200, play: () => play(context.currentTime) };
  }

  private level(channel: Channel): number {
    return this.volume[channel] * (this.quiet ? quietGain[channel] : 1);
  }

  previewLevel(channel: Channel): void {
    // Settings are only available in menus. End the previous sample on rapid edits.
    this.silence();
    this.onInput(() => {
      const gain = this.level(channel);
      if (!gain) return;
      if (channel === "ambience") {
        const context = this.context;
        if (!context) return;
        try {
          this.fadeLayer(context, "rain", ambienceGain.rain * 0.83 * gain, true);
          const rain = this.loops.get("rain");
          if (!rain) return;
          rain.level.setTargetAtTime(0, context.currentTime + 0.6, 0.065);
          rain.source.stop(context.currentTime + 1);
          rain.fading = true;
        } catch {
          this.silence();
        }
      } else if (channel === "actions") this.play("seed", 0.16 * gain);
      else if (channel === "ecology") this.play("hatch", 0.12 * gain);
      else this.play("select", 0.14 * gain);
    });
  }

  playUI(effect: InterfaceEffect): void {
    if (!this.volume.interface) return;
    if (this.quiet && (effect === "move" || effect === "zoomIn" || effect === "zoomOut")) return;
    this.onInput((now) => {
      // Small reversals during a pinch or a toggle drag are still one gesture.
      const group = effect === "zoomOut" ? "zoomIn" : effect === "deselect" ? "select" : effect;
      if (now < (this.cooldowns.get(group) ?? 0)) {
        this.skipped++;
        return;
      }
      this.cooldowns.set(group, now + (group === "zoomIn" ? 0.14 : 0.07));
      this.play(effect, 0.14 * this.level("interface"));
    });
  }

  get canListen(): boolean {
    return this.active && !!this.context && this.volume.ecology > 0;
  }

  playSpecimen(form: Readonly<Thing>): void {
    this.onInput(() => {
      const voice = voiceOf(form);
      this.play(voice.family, 0.2 * this.level("ecology"), { voice });
    });
  }

  // Keep only the most prominent visible event across all ticks in this frame.
  observe(kind: WorldEventKind, position: Point, delayMs = 0, form?: Readonly<Thing>): void {
    const cue = ecology[kind];
    if (!cue || !this.active || !this.volume.ecology || this.context?.state !== "running") return;
    const [effect, volume] = cue;
    const now = this.context.currentTime;
    const highlight = highlights.has(kind);
    if (this.quiet && !highlight) return;
    const group = highlight ? `highlight-${effect}` : effect;
    if (
      now < this.nextEvent ||
      (!highlight && now < this.nextRoutine) ||
      now < (this.cooldowns.get(group) ?? 0)
    ) {
      this.skipped++;
      return;
    }
    const { x, y } = position;
    const level = volume * distanceGain(position);
    if (!level) return;
    // Prefer a nearby milestone without boosting its actual playback volume.
    const score = level * (highlight ? 1.6 : 1);
    if (this.pending) {
      this.skipped++;
      if (score <= this.pending.level * (this.pending.highlight ? 1.6 : 1)) return;
    }
    this.pending = {
      effect,
      group,
      highlight,
      form,
      level,
      delayMs,
      pan: stereoPan(x),
      pitch: 0.9 + 0.2 * hashNoise(x * 100, y * 100, Math.floor(now * 10)),
    };
  }

  // Player commands take precedence over their side effects, even while paused.
  playWorld(zoomFraction: number, action?: CellAction, position?: Point): void {
    const event = this.pending;
    this.pending = undefined;
    const gain = (0.07 + 0.23 * zoomFraction) * this.level(action ? "actions" : "ecology");
    if (action) {
      if (!gain) return;
      this.onInput((now) => {
        // A command still needs confirmation when its selection is off screen.
        const distance = position ? distanceGain(position) : 1;
        this.play(action, gain * (0.5 + 0.5 * distance), { pan: stereoPan(position?.x ?? 0) });
        this.nextEvent = Math.max(this.nextEvent, now + 0.5);
      });
    } else if (event && this.context?.state === "running") {
      const now = this.context.currentTime;
      this.play(event.effect, gain * event.level, {
        ...event,
        voice: event.form && voiceOf(event.form),
      });
      const onset = now + event.delayMs / 1000;
      this.nextEvent = onset + (this.quiet ? 1.6 : 0.38);
      if (!event.highlight) this.nextRoutine = onset + 0.85;
      this.cooldowns.set(event.group, onset + (event.highlight ? 1.35 : 2.4));
    }
  }

  get hearsAmbience(): boolean {
    return this.active && this.context?.state === "running" && this.volume.ambience > 0;
  }

  // Reserve one loop per layer, separate from the short effect budget.
  setAmbience(scene?: Soundscape, zoomFraction = 0): void {
    const context = this.context;
    if (!context || context.state !== "running") return;
    if (scene && this.hearsAmbience) this.ambience.prepare();
    const scale = (0.14 + 0.86 * zoomFraction) * this.level("ambience");
    for (const layer of layers) {
      const target = scene && this.active ? scene[layer] * ambienceGain[layer] * scale : 0;
      try {
        this.fadeLayer(context, layer, target);
      } catch {
        // A failed layer must leave the world clock and other layers running.
        const loop = this.loops.get(layer);
        if (loop) this.stop(loop.source);
        this.loops.delete(layer);
      }
    }
  }

  private fadeLayer(context: AudioContext, layer: Layer, target: number, immediate = false): void {
    const now = context.currentTime;
    let loop = this.loops.get(layer);
    if (target <= 0) {
      if (loop && !loop.fading) {
        loop.level.setTargetAtTime(0, now, 0.05);
        loop.source.stop(now + 0.3);
        loop.fading = true;
      }
      return;
    }
    if (!loop || loop.fading) {
      const buffer = this.ambience.get(context, layer, immediate);
      if (!buffer) return;
      if (loop) {
        this.stop(loop.source);
        this.loops.delete(layer);
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(this.mix?.input ?? context.destination);
      source.addEventListener(
        "ended",
        () => {
          if (this.loops.get(layer)?.source === source) this.loops.delete(layer);
        },
        { once: true },
      );
      source.start();
      loop = { source, level: gain.gain, target: -1, fading: false };
      this.loops.set(layer, loop);
    }
    if (Math.abs(target - loop.target) >= 1e-6) {
      loop.target = target;
      loop.level.setTargetAtTime(target, now, 0.25);
    }
  }

  private effectBuffer(context: AudioContext, effect: Effect, voice?: Voice): AudioBuffer {
    const key = voice ? `${effect}:${voice.family}:${voice.pollen}` : effect;
    const bank = voice ? this.voiceBuffers : this.buffers;
    const cached = bank.get(key);
    if (cached) return cached;
    const samples = synthesize(
      voice ? voicedEffect(effect, voice) : effects[effect],
      context.sampleRate,
    );
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    if (voice && bank.size >= 24) bank.delete(bank.keys().next().value!);
    bank.set(key, buffer);
    return buffer;
  }

  private play(
    effect: Effect,
    volume: number,
    event?: { pan?: number; pitch?: number; delayMs?: number; voice?: Voice },
  ): void {
    const context = this.context;
    if (!context || volume <= 0) return;
    if (this.voices.size >= MAX_VOICES) {
      this.dropped++;
      return;
    }
    try {
      const when = context.currentTime + (event?.delayMs ?? 0) / 1000;
      const source = context.createBufferSource();
      source.buffer = this.effectBuffer(context, effect, event?.voice);
      // Slightly vary repeated inputs and taper overlapping copies of one sound.
      source.playbackRate.value =
        event?.voice?.pitch ?? event?.pitch ?? 0.975 + 0.05 * hashNoise(++this.variation, 0, 37);
      let overlap = 0;
      for (const playing of this.voices.values()) if (playing === effect) overlap++;
      const gain = context.createGain();
      gain.gain.value = volume * 0.64 ** overlap;
      source.connect(gain);
      if (event?.pan && context.createStereoPanner) {
        const stereo = context.createStereoPanner();
        stereo.pan.value = event.pan;
        gain.connect(stereo).connect(this.mix?.input ?? context.destination);
      } else gain.connect(this.mix?.input ?? context.destination);
      this.start(source, effect, when);
    } catch {
      // Device or allocation errors must not interrupt input or the game loop.
      this.dropped++;
    }
  }

  private start(source: AudioBufferSourceNode, effect: Effect, when = 0): void {
    source.addEventListener("ended", () => this.voices.delete(source), { once: true });
    source.start(when);
    this.voices.set(source, effect);
  }
}

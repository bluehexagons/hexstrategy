import { clamp, hashNoise } from "./noise";
import { rainBuffer } from "./rain";
import type { Point } from "./renderer";
import type { WorldEventKind } from "./simulation";
import { effects, synthesize, type Effect, type InterfaceEffect } from "./sound-effects";
import { HEAVY_RAIN } from "./weather";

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

const MAX_VOICES = 8;

interface WorldCue {
  effect: Effect;
  level: number;
  pan: number;
  pitch: number;
  delayMs: number;
}

export class GameSound {
  readonly volume = { world: 1, interface: 1 };
  private context?: AudioContext;
  private readonly buffers = new Map<Effect, AudioBuffer>();
  private readonly voices = new Set<AudioBufferSourceNode>();
  private rainSamples?: AudioBuffer;
  private rain?: { source: AudioBufferSourceNode; level: AudioParam };
  private pending?: WorldCue;
  private nextEvent = 0;
  private readonly cooldowns = new Map<Effect, number>();
  private waiting?: { until: number; play: () => void };
  private active = true;

  // Only create the device in response to input. Returning to a visible tab
  // can resume a previously unlocked context without opening a new one.
  async unlock(): Promise<void> {
    if (!this.active || typeof AudioContext === "undefined") return;
    try {
      if (this.context?.state === "closed") {
        this.silence();
        this.context = undefined;
        this.buffers.clear();
      }
      const context = (this.context ??= new AudioContext());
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
      this.silence();
      void this.context?.suspend().catch(() => {});
    } else if (this.context || confirmation) {
      void this.unlock();
      if (confirmation) this.playUI(confirmation);
    }
  }

  silence(): void {
    this.rain = undefined;
    this.pending = undefined;
    this.waiting = undefined;
    this.cooldowns.clear();
    this.nextEvent = 0;
    for (const voice of this.voices) this.stop(voice);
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

  playUI(effect: InterfaceEffect): void {
    this.onInput((now) => {
      // Small reversals during a pinch or a toggle drag are still one gesture.
      const group = effect === "zoomOut" ? "zoomIn" : effect === "deselect" ? "select" : effect;
      if (now < (this.cooldowns.get(group) ?? 0)) return;
      this.cooldowns.set(group, now + (group === "zoomIn" ? 0.14 : 0.07));
      this.play(effect, 0.14 * this.volume.interface);
    });
  }

  // Keep only the most prominent visible event across all ticks in this frame.
  observe(kind: WorldEventKind, position: Point, delayMs = 0): void {
    const cue = ecology[kind];
    if (!cue || !this.active || !this.volume.world || this.context?.state !== "running") return;
    const [effect, volume] = cue;
    const now = this.context.currentTime;
    if (now < this.nextEvent || now < (this.cooldowns.get(effect) ?? 0)) return;
    const { x, y } = position;
    const level = volume / (1 + x * x + y * y);
    if (this.pending && level <= this.pending.level) return;
    this.pending = {
      effect,
      level,
      delayMs,
      pan: clamp(x, -1, 1) * 0.7,
      pitch: 0.9 + 0.2 * hashNoise(x * 100, y * 100, Math.floor(now * 10)),
    };
  }

  // Player commands take precedence over their side effects, even while paused.
  playWorld(zoomFraction: number, action?: CellAction): void {
    const event = this.pending;
    this.pending = undefined;
    const gain = (0.07 + 0.23 * zoomFraction) * this.volume.world;
    if (action) {
      this.onInput((now) => {
        this.play(action, gain);
        this.nextEvent = now + 0.38;
      });
    } else if (event && this.context?.state === "running") {
      const now = this.context.currentTime;
      this.play(event.effect, gain * event.level, event);
      this.nextEvent = now + 0.38;
      this.cooldowns.set(event.effect, now + 1.08);
    }
  }

  // One stereo loop follows local showers independently of discrete events.
  setRain(rainfall: number, zoomFraction: number): void {
    const context = this.context;
    if (!this.active || context?.state !== "running") return;
    const intensity = Math.sqrt(clamp(rainfall / (2 * HEAVY_RAIN)));
    const level = intensity * (0.005 + 0.035 * zoomFraction) * this.volume.world;
    const now = context.currentTime;
    try {
      if (level === 0) {
        if (this.rain) {
          this.rain.level.setTargetAtTime(0, now, 0.05);
          this.rain.source.stop(now + 0.3);
          this.rain = undefined;
        }
        return;
      }
      if (!this.rain) {
        if (this.voices.size >= MAX_VOICES) return;
        this.rainSamples ??= rainBuffer(context);
        const source = context.createBufferSource();
        source.buffer = this.rainSamples;
        source.loop = true;
        const gain = context.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(context.destination);
        this.start(source);
        this.rain = { source, level: gain.gain };
      }
      this.rain.level.setTargetAtTime(level, now, 0.12);
    } catch {
      // A failed weather effect must leave the world clock running.
      if (this.rain) this.stop(this.rain.source);
      this.rain = undefined;
    }
  }

  private effectBuffer(context: AudioContext, effect: Effect): AudioBuffer {
    const cached = this.buffers.get(effect);
    if (cached) return cached;
    const samples = synthesize(effects[effect], context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    this.buffers.set(effect, buffer);
    return buffer;
  }

  private play(effect: Effect, volume: number, event?: WorldCue): void {
    const context = this.context;
    if (!context || volume <= 0 || this.voices.size >= MAX_VOICES) return;
    try {
      const when = context.currentTime + (event?.delayMs ?? 0) / 1000;
      const source = context.createBufferSource();
      source.buffer = this.effectBuffer(context, effect);
      source.playbackRate.value = event?.pitch ?? 1;
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      if (event?.pan && context.createStereoPanner) {
        const stereo = context.createStereoPanner();
        stereo.pan.value = event.pan;
        gain.connect(stereo).connect(context.destination);
      } else gain.connect(context.destination);
      this.start(source, when);
    } catch {
      // Device or allocation errors must not interrupt input or the game loop.
    }
  }

  private start(source: AudioBufferSourceNode, when = 0): void {
    source.addEventListener("ended", () => this.voices.delete(source), { once: true });
    source.start(when);
    this.voices.add(source);
  }
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { GameSound } from "./sound";
import { effects, synthesize } from "./sound-effects";

function audioFixture() {
  const start = vi.fn();
  const stop = vi.fn();
  const context = {
    currentTime: 0,
    state: "running",
    sampleRate: 44100,
    createBuffer: vi.fn(() => ({ copyToChannel: vi.fn() })),
    createBufferSource: vi.fn(() => ({
      addEventListener: vi.fn(),
      playbackRate: { value: 1 },
      start,
      stop,
      connect: vi.fn(),
    })),
    createGain: vi.fn(() => ({ gain: { value: 0 }, connect: (node: unknown) => node })),
    createStereoPanner: vi.fn(() => ({ pan: { value: 0 }, connect: vi.fn() })),
  };
  const device = vi.fn(function () {
    return context;
  });
  vi.stubGlobal("AudioContext", device);
  const sound = new GameSound();
  return {
    context,
    device,
    sound,
    start,
    stop,
    gains: () => context.createGain.mock.results.map(({ value }) => value.gain.value),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("synthesized effects", () => {
  it("generates short, audible buffers with quiet edges and headroom", () => {
    const rate = 44100;
    for (const [name, layers] of Object.entries(effects)) {
      const samples = synthesize(layers, rate);
      const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      expect(samples.length, name).toBeLessThan(rate * 0.5);
      expect(peak, name).toBeGreaterThan(0.1);
      expect(peak, name).toBeLessThan(1);
      expect(samples[0], name).toBe(0);
      expect(samples.at(-1), name).toBeCloseTo(0);
    }
  });
});

describe("game sound", () => {
  const center = { x: 0, y: 0 };

  it("opens one device on demand and reuses the same effect at increasing zoom levels", () => {
    const { sound, device, start, context, gains } = audioFixture();
    sound.playWorld(0, "seed");
    expect(device).not.toHaveBeenCalled();
    sound.unlock();
    sound.unlock();
    for (const zoom of [0, 0.5, 1]) sound.playWorld(zoom, "seed");
    expect(device).toHaveBeenCalledOnce();
    expect(context.createBuffer).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledTimes(3);
    expect(gains()[0]).toBeGreaterThan(0);
    expect(gains()[0]).toBeLessThan(gains()[1]);
    expect(gains()[1]).toBeLessThan(gains()[2]);
  });

  it("favors prominent events near the center and drops bursts without delaying commands", () => {
    const { sound, context, start, gains } = audioFixture();
    sound.unlock();
    sound.observe("mote-release", center);
    sound.observe("hatch", { x: -0.3, y: 0 });
    sound.observe("hatch", { x: 0.9, y: 1 });
    sound.playWorld(1);
    expect(start).toHaveBeenCalledOnce();
    expect(context.createStereoPanner.mock.results[0]?.value.pan.value).toBeLessThan(0);
    sound.observe("splash", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledOnce();
    sound.observe("seed", center);
    sound.playWorld(1, "collect");
    expect(start).toHaveBeenCalledTimes(2);
    expect(gains()[1]).toBeGreaterThan(gains()[0]);
    context.currentTime = 2;
    sound.playWorld(1);
    expect(start).toHaveBeenCalledTimes(2);
    sound.observe("splash", center);
    sound.playWorld(0);
    context.currentTime = 4;
    sound.observe("splash", center);
    sound.playWorld(1);
    expect(gains()[3]).toBeGreaterThan(gains()[2]);
  });

  it("stops active voices, discards pending events and stays silent when disabled", () => {
    const { sound, start, stop, context } = audioFixture();
    sound.unlock();
    sound.playWorld(1, "pulse");
    sound.observe("mature", center);
    sound.silence();
    expect(stop).toHaveBeenCalledOnce();
    context.currentTime = 1;
    sound.playWorld(1);
    sound.enabled = false;
    sound.playWorld(1, "clear");
    expect(start).toHaveBeenCalledOnce();
  });

  it("keeps working without an audio device", () => {
    const { sound, device, start } = audioFixture();
    device.mockImplementation(() => {
      throw new Error("Unavailable");
    });
    sound.unlock();
    sound.playWorld(1, "pulse");
    vi.stubGlobal("AudioContext", undefined);
    sound.unlock();
    sound.playWorld(1, "pulse");
    expect(start).not.toHaveBeenCalled();
  });
});

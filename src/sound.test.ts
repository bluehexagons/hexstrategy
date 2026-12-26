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
    suspend: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(undefined),
    createBuffer: vi.fn(() => ({ copyToChannel: vi.fn() })),
    createBufferSource: vi.fn(() =>
      Object.assign(new EventTarget(), {
        playbackRate: { value: 1 },
        start,
        stop,
        connect: vi.fn(),
      }),
    ),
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

  it("opens one device on demand and reuses the same effect at increasing zoom levels", async () => {
    const { sound, device, start, context, gains } = audioFixture();
    sound.playWorld(0, "seed");
    expect(device).not.toHaveBeenCalled();
    await sound.unlock();
    await sound.unlock();
    for (const zoom of [0, 0.5, 1]) sound.playWorld(zoom, "seed");
    expect(device).toHaveBeenCalledOnce();
    expect(context.createBuffer).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledTimes(3);
    expect(gains()[0]).toBeGreaterThan(0);
    expect(gains()[0]).toBeLessThan(gains()[1]);
    expect(gains()[1]).toBeLessThan(gains()[2]);
  });

  it("keeps interface feedback at the same level across zooms and limits rapid gestures", async () => {
    const { sound, context, start, gains } = audioFixture();
    await sound.unlock();
    sound.playWorld(0, "pulse");
    sound.playUI("select");
    for (let i = 0; i < 30; i++) sound.playUI("select");
    expect(start).toHaveBeenCalledTimes(2);
    context.currentTime = 0.5;
    sound.playWorld(1, "pulse");
    sound.playUI("select");
    expect(gains()[1]).toBeGreaterThan(0);
    expect(gains()[3]).toBe(gains()[1]);
    expect(gains()[2]).toBeGreaterThan(gains()[0]);
    sound.playUI("zoomIn");
    context.currentTime += 0.05;
    for (let i = 0; i < 12; i++) sound.playUI(i % 2 ? "zoomIn" : "zoomOut");
    expect(start).toHaveBeenCalledTimes(5);
    sound.playWorld(1, "pulse");
    expect(start).toHaveBeenCalledTimes(6);
  });

  it("lets another visible event play while a louder effect is on cooldown", async () => {
    const { sound, context, start } = audioFixture();
    await sound.unlock();
    sound.observe("hatch", center);
    sound.playWorld(1);
    context.currentTime = 0.5;
    sound.observe("hatch", center);
    sound.observe("splash", { x: 0.4, y: 0 });
    sound.playWorld(1);
    expect(start).toHaveBeenCalledTimes(2);
    expect(context.createStereoPanner.mock.results[0]?.value.pan.value).toBeGreaterThan(0);
  });

  it("isolates playback errors and never tries to stop a voice that failed to start", async () => {
    const { sound, start, stop } = audioFixture();
    await sound.unlock();
    start.mockImplementationOnce(() => {
      throw new DOMException("Device lost");
    });
    sound.playUI("select");
    sound.silence();
    expect(stop).not.toHaveBeenCalled();
    sound.playWorld(1, "pulse");
    sound.silence();
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledOnce();
  });

  it("keeps only recent input when the audio device takes time to start", async () => {
    const { sound, context, start } = audioFixture();
    context.state = "suspended";
    const unlocking = sound.unlock();
    sound.playUI("select");
    sound.playWorld(1, "pulse");
    expect(start).not.toHaveBeenCalled();
    context.state = "running";
    await unlocking;
    expect(start).toHaveBeenCalledOnce();

    context.state = "suspended";
    const retry = sound.unlock();
    sound.playUI("move");
    sound.silence();
    context.state = "running";
    await retry;
    expect(start).toHaveBeenCalledOnce();
  });

  it("favors prominent events near the center and drops bursts without delaying commands", async () => {
    const { sound, context, start, gains } = audioFixture();
    await sound.unlock();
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

  it("stops active voices, discards pending events and stays silent when disabled", async () => {
    const { sound, start, stop, context } = audioFixture();
    await sound.unlock();
    sound.playWorld(1, "pulse");
    sound.observe("mature", center);
    sound.silence();
    expect(stop).toHaveBeenCalledOnce();
    context.currentTime = 1;
    sound.playWorld(1);
    sound.setActive(false);
    expect(context.suspend).toHaveBeenCalledOnce();
    sound.playWorld(1, "clear");
    sound.playUI("click");
    expect(start).toHaveBeenCalledOnce();
    context.state = "suspended";
    sound.setActive(true);
    expect(context.resume).toHaveBeenCalledOnce();
    context.state = "running";
    sound.playUI("click");
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("keeps working without an audio device", async () => {
    const { sound, device, start } = audioFixture();
    device.mockImplementation(() => {
      throw new Error("Unavailable");
    });
    await sound.unlock();
    sound.playWorld(1, "pulse");
    vi.stubGlobal("AudioContext", undefined);
    await sound.unlock();
    sound.playWorld(1, "pulse");
    expect(start).not.toHaveBeenCalled();
  });

  it("bounds simultaneous sounds and frees a voice when playback ends", async () => {
    const { sound, context, start } = audioFixture();
    await sound.unlock();
    for (let i = 0; i < 50; i++) sound.playWorld(1, "pulse");
    expect(start).toHaveBeenCalledTimes(8);
    context.createBufferSource.mock.results[0]?.value.dispatchEvent(new Event("ended"));
    sound.playUI("pause");
    expect(start).toHaveBeenCalledTimes(9);
  });

  it("waits for the device before confirming an unmute", async () => {
    const { context, sound, start } = audioFixture();
    await sound.unlock();
    sound.setActive(false);
    context.state = "suspended";
    const ready = Promise.withResolvers<void>();
    context.resume.mockReturnValue(ready.promise);
    sound.setActive(true, "open");
    expect(start).not.toHaveBeenCalled();
    context.state = "running";
    ready.resolve();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  });
});

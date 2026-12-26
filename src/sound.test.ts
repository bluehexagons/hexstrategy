import { afterEach, describe, expect, it, vi } from "vitest";
import { ambienceChannel, layers as ambienceLayers } from "./ambience";
import { GameSound } from "./sound";
import { Simulation, cross } from "./simulation";
import { effects, synthesize, voiceOf, voicedEffect } from "./sound-effects";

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
    createAnalyser: vi.fn(() => ({
      fftSize: 0,
      getFloatTimeDomainData: (values: Float32Array) => values.fill(0.25),
    })),
    createGain: vi.fn(() => ({
      disconnect: vi.fn(),
      gain: { value: 0, setTargetAtTime: vi.fn() },
      connect: (node: unknown) => node,
    })),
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
    gains: () => context.createGain.mock.results.slice(1).map(({ value }) => value.gain.value),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("synthesized effects", () => {
  it.each(ambienceLayers)(
    "builds distinct, bounded %s channels without consuming random draws",
    (layer) => {
      const random = vi.spyOn(Math, "random");
      const left = ambienceChannel(layer, 0);
      const right = ambienceChannel(layer, 1);
      const calls = random.mock.calls.length;
      random.mockRestore();
      expect(calls).toBe(0);
      expect(left.some((sample, index) => sample !== right[index])).toBe(true);
      for (const samples of [left, right]) {
        const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
        expect(peak).toBeGreaterThan(0.2);
        expect(peak).toBeLessThan(1);
      }
    },
  );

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

function voiceFixture() {
  const world = new Simulation(undefined, false, 116);
  const cells = [...world.cells.values()].filter((cell) => cell.buildable).slice(0, 2);
  world.seedCells(cells.map((cell) => cell.key));
  return { world, first: cells[0]!.things[0]!, second: cells[1]!.things[0]! };
}

describe("inherited voices", () => {
  it("keeps family voices stable across saves and changes pitch gently with traits", () => {
    const { world, first } = voiceFixture();
    const original = voiceOf(first);
    const restored = Simulation.restore(world.snapshot());
    expect(voiceOf([...restored.cells.values()].flatMap((cell) => cell.things)[0]!)).toEqual(
      original,
    );
    const relative = voiceOf({
      ...first,
      genome: { ...first.genome, metabolism: first.genome.metabolism + 0.03 },
    });
    expect(relative.family).toBe(original.family);
    expect(relative.pitch).not.toBe(original.pitch);
    expect(Math.abs(relative.pitch - original.pitch)).toBeLessThan(0.02);
    const otherShape = voiceOf({ ...first, shape: [{ x: -0.38, y: 0.21 }] });
    expect(otherShape.pitch).not.toBe(original.pitch);
  });

  it("uses both parents and adds the pollen tone even at zero degrees", () => {
    const { first, second } = voiceFixture();
    const a = { ...first, genome: { ...first.genome, temperament: 0.05, hue: 350 } };
    const b = { ...second, genome: { ...second.genome, temperament: 0.91, hue: 0 } };
    const child = cross(a, b);
    const hybrid = voiceOf({ ...child, pollenHue: b.genome.hue });
    expect([voiceOf(a).family, voiceOf(b).family, hybrid.family]).toEqual([
      "rooted",
      "roaming",
      "flux",
    ]);
    expect(hybrid.pollen).toBeGreaterThan(0);
    expect(voiceOf(child).pollen).toBe(0);
    expect(voicedEffect("hatch", hybrid)).toHaveLength(
      voicedEffect("hatch", voiceOf(child)).length + 1,
    );
    for (const voice of [voiceOf(a), voiceOf(b), hybrid]) {
      for (const effect of [
        "bloom",
        "hatch",
        "shimmer",
        "splash",
        "pulse",
        voice.family,
      ] as const) {
        const samples = synthesize(voicedEffect(effect, voice), 24000);
        expect(samples.every((sample) => Math.abs(sample) < 1)).toBe(true);
      }
    }
  });

  it("voices only the winning event with the same pitch as its archive preview", async () => {
    const { first, second } = voiceFixture();
    const { sound, context } = audioFixture();
    await sound.unlock();
    sound.observe("mature", { x: 0.4, y: 0 }, 0, second);
    sound.observe("hatch", { x: 0, y: 0 }, 0, first);
    sound.playWorld(1);
    sound.playSpecimen(first);
    expect(
      context.createBufferSource.mock.results.map((source) => source.value.playbackRate.value),
    ).toEqual([voiceOf(first).pitch, voiceOf(first).pitch]);
    expect(context.createBuffer).toHaveBeenCalledTimes(2);
    sound.setActive(false);
    expect(sound.canListen).toBe(false);
  });
});

describe("game sound", () => {
  const center = { x: 0, y: 0 };
  const shower = { rain: 0.7, wind: 0, field: 0, water: 0 };

  it("can turn down all three world channels independently of the interface", async () => {
    const { sound, start, gains } = audioFixture();
    await sound.unlock();
    sound.volume.actions = sound.volume.ecology = sound.volume.ambience = 0;
    sound.volume.interface = 0.5;
    sound.observe("hatch", center);
    sound.playWorld(1);
    sound.playWorld(1, "pulse");
    sound.setAmbience(shower, 1);
    sound.playUI("click");
    expect(start).toHaveBeenCalledOnce();
    expect(gains()[0]).toBeCloseTo(0.07);
    sound.volume.interface = 0;
    sound.volume.actions = 0.5;
    sound.playUI("select");
    sound.playWorld(1, "collect");
    expect(start).toHaveBeenCalledTimes(2);
    expect(gains()[1]).toBeCloseTo(0.15);
  });

  it("separates ambience, ecology and actions, including slider samples", async () => {
    const { sound, context, start, stop } = audioFixture();
    await sound.unlock();
    sound.volume.actions = 0;
    sound.volume.ambience = 0;
    sound.volume.ecology = 0.45;
    sound.setAmbience(shower, 1);
    sound.observe("hatch", center);
    sound.playWorld(1);
    sound.playWorld(1, "pulse");
    expect(start).toHaveBeenCalledOnce();
    expect(sound.hearsAmbience).toBe(false);
    sound.volume.ecology = 0;
    expect(sound.canListen).toBe(false);
    sound.previewLevel("ecology");
    expect(start).toHaveBeenCalledOnce();
    sound.volume.ambience = 0.8;
    sound.previewLevel("ambience");
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenLastCalledWith(context.currentTime + 1);
    sound.volume.ambience = 0;
    sound.previewLevel("ambience");
    expect(stop).toHaveBeenLastCalledWith();
  });

  it("keeps commands and milestones audible in quiet mode with more space between them", async () => {
    const { sound, context, start, gains } = audioFixture();
    await sound.unlock();
    sound.quiet = true;
    sound.playUI("move");
    sound.playUI("zoomOut");
    sound.observe("landing", center);
    sound.playWorld(1);
    expect(start).not.toHaveBeenCalled();
    sound.observe("hatch", center);
    sound.playWorld(1);
    context.currentTime = 1;
    sound.observe("mature", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledOnce();
    context.currentTime = 2;
    sound.observe("mature", center);
    sound.playWorld(1);
    sound.playWorld(1, "pulse");
    sound.playUI("click");
    expect(start).toHaveBeenCalledTimes(4);
    expect(gains()[2]).toBeGreaterThan(0);
    expect(gains()[2]).toBeLessThan(0.3);
    expect(gains()[3]).toBeLessThan(0.14);
    expect(sound.volume).toEqual({ actions: 1, ecology: 1, ambience: 1, interface: 1 });
  });

  it("keeps milestone spacing independent of muted and audible commands", async () => {
    const { sound, context, start } = audioFixture();
    await sound.unlock();
    sound.quiet = true;
    sound.volume.actions = 0;
    sound.playWorld(1, "pulse");
    sound.observe("mature", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledOnce();
    sound.volume.actions = 1;
    sound.playWorld(1, "seed");
    context.currentTime = 0.9;
    sound.observe("hatch", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledTimes(2);
    context.currentTime = 1.7;
    sound.observe("hatch", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it("fades one rain loop with weather and zoom, then reuses its buffer after a dry spell", async () => {
    const { sound, context, start, stop } = audioFixture();
    await sound.unlock();
    sound.setAmbience();
    expect(start).not.toHaveBeenCalled();
    sound.setAmbience({ ...shower, rain: 0.5 }, 0);
    sound.setAmbience(shower, 0);
    sound.setAmbience(shower, 1);
    const levels = context.createGain.mock.results[1]!.value.gain.setTargetAtTime.mock.calls;
    expect(levels[0]?.[0]).toBeGreaterThan(0);
    expect(levels[1]?.[0]).toBeGreaterThan(levels[0]?.[0]);
    expect(levels[2]?.[0]).toBeGreaterThan(levels[1]?.[0]);
    expect(start).toHaveBeenCalledOnce();
    sound.setAmbience();
    expect(levels.at(-1)?.[0]).toBe(0);
    expect(stop).toHaveBeenCalledOnce();
    sound.setAmbience(shower, 1);
    expect(start).toHaveBeenCalledTimes(2);
    expect(context.createBuffer).toHaveBeenCalledOnce();
    sound.setActive(false);
    sound.setAmbience(shower, 1);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("reserves independent layers without starving commands or restarting steady loops", async () => {
    const { sound, context, start, stop } = audioFixture();
    await sound.unlock();
    const scene = { rain: 0.3, wind: 1, water: 0.6, field: 0.2 };
    for (let i = 0; i < 10; i++) sound.setAmbience(scene, 1);
    expect(context.createBuffer).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 15; i++) sound.playWorld(1, "pulse");
    expect(start).toHaveBeenCalledTimes(12);
    sound.setAmbience();
    sound.setAmbience();
    expect(stop).toHaveBeenCalledTimes(4);
    sound.silence();
    expect(stop).toHaveBeenCalledTimes(16);
  });

  it("opens one device on demand and reuses the same effect at increasing zoom levels", async () => {
    const { sound, device, start, context, gains } = audioFixture();
    sound.playWorld(0, "seed");
    expect(device).not.toHaveBeenCalled();
    await sound.unlock();
    await sound.unlock();
    for (const zoom of [0, 0.5, 1]) {
      sound.playWorld(zoom, "seed");
      context.createBufferSource.mock.results.at(-1)?.value.dispatchEvent(new Event("ended"));
    }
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
    for (const source of context.createBufferSource.mock.results)
      source.value.dispatchEvent(new Event("ended"));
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

  it("leaves space for a milestone between routine events and ranks it above nearby traffic", async () => {
    const { sound, context, start } = audioFixture();
    await sound.unlock();
    sound.observe("water-flow", center);
    sound.playWorld(1);
    context.currentTime = 0.5;
    sound.observe("landing", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledOnce();
    sound.observe("mature", center);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledTimes(2);
    context.currentTime = 1;
    sound.observe("splash", center);
    sound.observe("pollen", { x: 0.6, y: 0 });
    sound.playWorld(1);
    expect(context.createStereoPanner).toHaveBeenCalledOnce();
  });

  it("varies repeated commands and restores their full gain after the overlap", async () => {
    const { sound, context, gains } = audioFixture();
    await sound.unlock();
    for (let i = 0; i < 3; i++) sound.playWorld(1, "collect");
    expect(gains()[2]).toBeLessThan(gains()[1]);
    const sources = context.createBufferSource.mock.results;
    expect(sources[0]?.value.playbackRate.value).not.toBe(sources[1]?.value.playbackRate.value);
    for (const source of sources) source.value.dispatchEvent(new Event("ended"));
    sound.playWorld(1, "collect");
    expect(gains()[3]).toBe(gains()[0]);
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

  it("schedules impacts on the audio clock and cancels them when the board closes", async () => {
    const { sound, context, start, stop } = audioFixture();
    await sound.unlock();
    context.currentTime = 4;
    sound.observe("landing", center, 180);
    sound.playWorld(1);
    expect(start).toHaveBeenCalledWith(4.18);
    sound.silence();
    expect(stop).toHaveBeenCalledOnce();
    sound.observe("splash", center, 0);
    sound.playWorld(1);
    expect(start).toHaveBeenLastCalledWith(4);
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

  it("fades automatic sounds toward either edge and skips inaudible marks", async () => {
    const { sound, gains, start } = audioFixture();
    await sound.unlock();
    for (const position of [
      center,
      { x: 0, y: 0.75 },
      { x: 0.93, y: 0 },
      { x: 0, y: -1 },
      { x: 1.02, y: 0 },
    ]) {
      sound.silence();
      sound.observe("mature", position);
      sound.playWorld(1);
    }
    expect(start).toHaveBeenCalledTimes(3);
    expect(gains()[0]).toBeGreaterThan(gains()[1]);
    expect(gains()[2]).toBeLessThan(gains()[1]! * 0.2);
  });

  it("pans commands and keeps even offscreen selections audible", async () => {
    const { sound, gains, context } = audioFixture();
    await sound.unlock();
    for (const x of [0, -0.65, 5]) {
      sound.silence();
      sound.playWorld(1, "pulse", { x, y: 0 });
    }
    expect(gains()[0]).toBeGreaterThan(gains()[1]);
    expect(gains()[1]).toBeGreaterThan(gains()[2]);
    expect(gains()[2]).toBeCloseTo(0.15);
    const pans = context.createStereoPanner.mock.results.map((result) => result.value.pan.value);
    expect(pans[0]).toBeLessThan(0);
    expect(pans[1]).toBe(0.7);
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
    context.currentTime = 5;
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
    device.mockImplementation(function () {
      throw new Error("Unavailable");
    });
    await sound.unlock();
    sound.playWorld(1, "pulse");
    vi.stubGlobal("AudioContext", undefined);
    await sound.unlock();
    sound.playWorld(1, "pulse");
    expect(start).not.toHaveBeenCalled();
  });

  it("counts crowded frames separately from exhausted voices and meters only on demand", async () => {
    const { sound, start, context } = audioFixture();
    await sound.unlock();
    sound.setAmbience(shower, 1);
    for (let i = 0; i < 10000; i++) {
      sound.observe(i % 2 ? "hatch" : "mote-feed", center);
    }
    sound.playWorld(1);
    sound.observe("mature", center);
    for (let i = 0; i < 10; i++) sound.playWorld(1, "pulse");
    expect(start).toHaveBeenCalledTimes(9);
    expect(context.createAnalyser).not.toHaveBeenCalled();
    expect(sound.readStats()).toMatchObject({
      voices: 8,
      layers: 1,
      skipped: 10000,
      dropped: 3,
      levels: { peak: 0.25, rms: 0.25 },
    });
    sound.silence();
    expect(sound.readStats()).toMatchObject({ voices: 0, layers: 0, skipped: 10000, dropped: 3 });
    expect(context.createAnalyser).toHaveBeenCalledOnce();
    sound.stopMeter();
    expect(context.createGain.mock.results[0]?.value.disconnect).toHaveBeenCalledOnce();
    sound.resetStats();
    expect(sound.readStats()).toMatchObject({ skipped: 0, dropped: 0 });
  });

  it("continues playing if the analyser is unavailable", async () => {
    const { sound, start, context } = audioFixture();
    await sound.unlock();
    context.createAnalyser.mockImplementationOnce(() => {
      throw new DOMException("No analyser");
    });
    expect(sound.readStats().levels).toBeUndefined();
    sound.playUI("click");
    expect(start).toHaveBeenCalledOnce();
  });

  it("waits for worker samples without starting late sounds after mute", async () => {
    const worker = Object.assign(new EventTarget(), { terminate: vi.fn() });
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        return worker;
      }),
    );
    const { sound, start } = audioFixture();
    await sound.unlock();
    sound.setAmbience(shower, 1);
    expect(start).not.toHaveBeenCalled();
    sound.setActive(false);
    for (const layer of ambienceLayers) {
      worker.dispatchEvent(
        new MessageEvent("message", {
          data: { layer, left: new Float32Array(1), right: new Float32Array(1) },
        }),
      );
    }
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    sound.setActive(true);
    sound.setAmbience(shower, 1);
    expect(start).toHaveBeenCalledOnce();
  });

  it("falls back to local synthesis if the worker fails to load", async () => {
    const worker = Object.assign(new EventTarget(), { terminate: vi.fn() });
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        return worker;
      }),
    );
    const { sound, start } = audioFixture();
    await sound.unlock();
    sound.setAmbience(shower, 1);
    worker.dispatchEvent(new Event("error"));
    expect(worker.terminate).toHaveBeenCalledOnce();
    sound.setAmbience(shower, 1);
    expect(start).toHaveBeenCalledOnce();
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

  it("rebuilds ambience and effect buffers after a closed audio device is replaced", async () => {
    const { context, device, sound, start } = audioFixture();
    await sound.unlock();
    sound.setAmbience(shower, 1);
    sound.playUI("click");
    expect(context.createBuffer).toHaveBeenCalledTimes(2);
    expect(sound.needsUnlock).toBe(false);

    context.state = "closed";
    expect(sound.needsUnlock).toBe(true);
    const recoveredContext = {
      ...context,
      state: "running",
      createBuffer: vi.fn(() => ({ copyToChannel: vi.fn() })),
      createBufferSource: vi.fn(() =>
        Object.assign(new EventTarget(), {
          playbackRate: { value: 1 },
          start,
          stop: vi.fn(),
          connect: vi.fn(),
        }),
      ),
      createGain: vi.fn(() => ({
        disconnect: vi.fn(),
        gain: { value: 0, setTargetAtTime: vi.fn() },
        connect: (node: unknown) => node,
      })),
    };
    device.mockImplementationOnce(function () {
      return recoveredContext;
    });

    await sound.unlock();
    expect(sound.needsUnlock).toBe(false);
    sound.setAmbience(shower, 1);
    sound.playUI("click");
    expect(recoveredContext.createBuffer).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledTimes(4);
  });
});

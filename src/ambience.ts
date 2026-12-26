import { hashNoise } from "./noise";

// A fixed sample rate keeps the filters and memory cost independent of the device.
export const SAMPLE_RATE = 24000;
const WARMUP_SAMPLES = 2048;
const PHASOR_RESYNC_MASK = 4095;
const SILENCE_THRESHOLD = 1e-7;

function rainChannel(channel: number): Float32Array<ArrayBuffer> {
  const length = 4 * SAMPLE_RATE;
  const samples = new Float32Array(length);
  const twoPiOverRate = (2 * Math.PI) / SAMPLE_RATE;
  let mist = 0;
  let low = 0;
  let phase = 0;
  let pitch = 0;
  let impact = 0;
  // Warm up the filters with the end of the same noise stream for a seamless loop.
  for (let index = length - WARMUP_SAMPLES; index < length; index++) {
    const noise = hashNoise(index, channel, 7) * 2 - 1;
    mist += 0.46 * (noise - mist);
    low += 0.075 * (mist - low);
    if (noise > 0.994) {
      phase = 0;
      pitch = twoPiOverRate * (650 + 1400 * hashNoise(index, channel, 31));
      impact = 0.15 * hashNoise(index, channel, 81);
    }
    if (impact > SILENCE_THRESHOLD) {
      phase += pitch;
      impact *= 0.991;
    } else {
      impact = 0;
    }
  }
  for (let i = 0; i < length; i++) {
    const noise = hashNoise(i, channel, 7) * 2 - 1;
    mist += 0.46 * (noise - mist);
    low += 0.075 * (mist - low);
    if (noise > 0.994) {
      phase = 0;
      pitch = twoPiOverRate * (650 + 1400 * hashNoise(i, channel, 31));
      impact = 0.15 * hashNoise(i, channel, 81);
    }
    if (impact > SILENCE_THRESHOLD) {
      phase += pitch;
      impact *= 0.991;
      samples[i] = 0.48 * (mist - low) + Math.sin(phase) * impact;
    } else {
      impact = 0;
      samples[i] = 0.48 * (mist - low);
    }
  }
  return samples;
}

function waterChannel(channel: number): Float32Array<ArrayBuffer> {
  const length = 5 * SAMPLE_RATE;
  const samples = new Float32Array(length);
  const seed = 5 * 97;
  let high = 0;
  let low = 0;
  let phase = 0;
  let pitch = 0;
  let bubble = 0;
  for (let index = length - WARMUP_SAMPLES; index < length; index++) {
    const noise = hashNoise(index, channel, seed) * 2 - 1;
    high += (noise - high) * 0.23;
    low += (high - low) * 0.04;
    if (noise > 0.99945) {
      phase = 0;
      pitch = 0.06 + 0.16 * hashNoise(index, channel, 53);
      bubble = 0.18;
    }
    if (bubble > SILENCE_THRESHOLD) {
      pitch *= 1.0005;
      phase += pitch;
      bubble *= 0.996;
    } else {
      bubble = 0;
    }
  }
  for (let i = 0; i < length; i++) {
    const noise = hashNoise(i, channel, seed) * 2 - 1;
    high += (noise - high) * 0.23;
    low += (high - low) * 0.04;
    if (noise > 0.99945) {
      phase = 0;
      pitch = 0.06 + 0.16 * hashNoise(i, channel, 53);
      bubble = 0.18;
    }
    if (bubble > SILENCE_THRESHOLD) {
      pitch *= 1.0005;
      phase += pitch;
      bubble *= 0.996;
      samples[i] = (high - low) * 0.48 + Math.sin(phase) * bubble;
    } else {
      bubble = 0;
      samples[i] = (high - low) * 0.48;
    }
  }
  return samples;
}

function gustChannel(layer: "wind" | "field", channel: number): Float32Array<ArrayBuffer> {
  const wind = layer === "wind";
  const seconds = wind ? 9 : 7;
  const length = seconds * SAMPLE_RATE;
  const samples = new Float32Array(length);
  const seed = seconds * 97;
  const cutoff = wind ? 0.052 : 0.6;
  const bottom = wind ? 0.018 : 0.21;
  let high = 0;
  let low = 0;
  for (let index = length - WARMUP_SAMPLES; index < length; index++) {
    const noise = hashNoise(index, channel, seed) * 2 - 1;
    high += (noise - high) * cutoff;
    low += (high - low) * bottom;
  }

  // Advance the slow periodic envelopes with unit-circle phasors and resync
  // periodically so cumulative rounding stays well below Float32 precision.
  const step = (2 * Math.PI) / length;
  const dc2 = Math.cos(2 * step);
  const ds2 = Math.sin(2 * step);
  const dc5 = Math.cos(5 * step);
  const ds5 = Math.sin(5 * step);
  const dc31 = Math.cos(31 * step);
  const ds31 = Math.sin(31 * step);
  const offset2 = channel * 0.4;
  let c2 = Math.cos(offset2);
  let s2 = Math.sin(offset2);
  let c5 = 1;
  let s5 = 0;
  let c31 = Math.cos(channel);
  let s31 = Math.sin(channel);

  if (wind) {
    for (let i = 0; i < length; i++) {
      if ((i & PHASOR_RESYNC_MASK) === 0 && i > 0) {
        const t = step * i;
        c2 = Math.cos(2 * t + offset2);
        s2 = Math.sin(2 * t + offset2);
        c5 = Math.cos(5 * t);
        s5 = Math.sin(5 * t);
      }
      const noise = hashNoise(i, channel, seed) * 2 - 1;
      high += (noise - high) * cutoff;
      low += (high - low) * bottom;
      const swell = 0.5 + 0.29 * s2 + 0.21 * s5;
      samples[i] = (high - low) * (1.1 + 1.5 * swell);
      const nextC2 = c2 * dc2 - s2 * ds2;
      s2 = s2 * dc2 + c2 * ds2;
      c2 = nextC2;
      const nextC5 = c5 * dc5 - s5 * ds5;
      s5 = s5 * dc5 + c5 * ds5;
      c5 = nextC5;
    }
  } else {
    for (let i = 0; i < length; i++) {
      if ((i & PHASOR_RESYNC_MASK) === 0 && i > 0) {
        const t = step * i;
        c2 = Math.cos(2 * t + offset2);
        s2 = Math.sin(2 * t + offset2);
        c5 = Math.cos(5 * t);
        s5 = Math.sin(5 * t);
        c31 = Math.cos(31 * t + channel);
        s31 = Math.sin(31 * t + channel);
      }
      const noise = hashNoise(i, channel, seed) * 2 - 1;
      high += (noise - high) * cutoff;
      low += (high - low) * bottom;
      const swell = 0.5 + 0.29 * s2 + 0.21 * s5;
      const envelope = (0.12 + 0.8 * swell * swell * swell) * (0.75 + 0.24 * s31);
      samples[i] = (high - low) * envelope;
      const nextC2 = c2 * dc2 - s2 * ds2;
      s2 = s2 * dc2 + c2 * ds2;
      c2 = nextC2;
      const nextC5 = c5 * dc5 - s5 * ds5;
      s5 = s5 * dc5 + c5 * ds5;
      c5 = nextC5;
      const nextC31 = c31 * dc31 - s31 * ds31;
      s31 = s31 * dc31 + c31 * ds31;
      c31 = nextC31;
    }
  }
  return samples;
}

export const layers = ["rain", "wind", "water", "field"] as const;
export type Layer = (typeof layers)[number];
export type Soundscape = Record<Layer, number>;

export function ambienceChannel(layer: Layer, channel: number): Float32Array<ArrayBuffer> {
  if (layer === "rain") return rainChannel(channel);
  if (layer === "water") return waterChannel(channel);
  return gustChannel(layer, channel);
}

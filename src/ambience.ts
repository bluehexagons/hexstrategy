import { hashNoise } from "./noise";

// A fixed sample rate keeps the filters and memory cost independent of the device.
const SAMPLE_RATE = 24000;

function rainChannel(channel: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(4 * SAMPLE_RATE);
  let mist = 0;
  let low = 0;
  let phase = 0;
  let pitch = 0;
  let impact = 0;
  // Warm up the filters with the end of the same noise stream for a seamless loop.
  for (let i = -2048; i < samples.length; i++) {
    const index = i < 0 ? samples.length + i : i;
    const noise = hashNoise(index, channel, 7) * 2 - 1;
    mist += 0.46 * (noise - mist);
    low += 0.075 * (mist - low);
    if (noise > 0.994) {
      phase = 0;
      pitch = (2 * Math.PI * (650 + 1400 * hashNoise(index, channel, 31))) / SAMPLE_RATE;
      impact = 0.15 * hashNoise(index, channel, 81);
    }
    phase += pitch;
    impact *= 0.991;
    if (i >= 0) samples[i] = 0.48 * (mist - low) + Math.sin(phase) * impact;
  }
  return samples;
}

export const layers = ["rain", "wind", "water", "field"] as const;
export type Layer = (typeof layers)[number];
export type Soundscape = Record<Layer, number>;

export function ambienceChannel(layer: Layer, channel: number): Float32Array<ArrayBuffer> {
  if (layer === "rain") return rainChannel(channel);
  // Different periods keep the layers from repeating in lockstep.
  const seconds = { wind: 9, water: 5, field: 7 }[layer];
  const samples = new Float32Array(seconds * SAMPLE_RATE);
  const cutoff = { wind: 0.052, water: 0.23, field: 0.6 }[layer];
  const bottom = { wind: 0.018, water: 0.04, field: 0.21 }[layer];
  let high = 0;
  let low = 0;
  let phase = 0;
  let pitch = 0;
  let bubble = 0;
  for (let i = -2048; i < samples.length; i++) {
    const index = i < 0 ? samples.length + i : i;
    const noise = hashNoise(index, channel, seconds * 97) * 2 - 1;
    high += (noise - high) * cutoff;
    low += (high - low) * bottom;
    const t = (2 * Math.PI * index) / samples.length;
    if (layer === "water") {
      if (noise > 0.99945) {
        phase = 0;
        pitch = 0.06 + 0.16 * hashNoise(index, channel, 53);
        bubble = 0.18;
      }
      pitch *= 1.0005;
      phase += pitch;
      bubble *= 0.996;
      if (i >= 0) samples[i] = (high - low) * 0.48 + Math.sin(phase) * bubble;
    } else if (i >= 0) {
      // Broad, correlated gusts. Shorter, scattered passes through the grass.
      const swell = 0.5 + 0.29 * Math.sin(2 * t + channel * 0.4) + 0.21 * Math.sin(5 * t);
      const envelope =
        layer === "wind"
          ? 1.1 + 1.5 * swell
          : (0.12 + 0.8 * swell ** 3) * (0.75 + 0.24 * Math.sin(31 * t + channel));
      samples[i] = (high - low) * envelope;
    }
  }
  return samples;
}

export function ambienceBuffer(context: AudioContext, layer: Layer): AudioBuffer {
  const left = ambienceChannel(layer, 0);
  const buffer = context.createBuffer(2, left.length, SAMPLE_RATE);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(ambienceChannel(layer, 1), 1);
  return buffer;
}

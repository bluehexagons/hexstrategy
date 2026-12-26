import { hashNoise } from "./noise";

// A fixed sample rate keeps the filters and memory cost independent of the device.
export const RAIN_SAMPLE_RATE = 24000;

export function rainChannel(channel: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(4 * RAIN_SAMPLE_RATE);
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
      pitch = (2 * Math.PI * (650 + 1400 * hashNoise(index, channel, 31))) / RAIN_SAMPLE_RATE;
      impact = 0.15 * hashNoise(index, channel, 81);
    }
    phase += pitch;
    impact *= 0.991;
    if (i >= 0) samples[i] = 0.48 * (mist - low) + Math.sin(phase) * impact;
  }
  return samples;
}

export function rainBuffer(context: AudioContext): AudioBuffer {
  const left = rainChannel(0);
  const buffer = context.createBuffer(2, left.length, RAIN_SAMPLE_RATE);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(rainChannel(1), 1);
  return buffer;
}

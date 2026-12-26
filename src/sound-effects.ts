import { hashNoise } from "./noise";

// Layers share a millisecond timeline. Pitch settles faster than the sound fades,
// giving a short pluck a pitched tail. Filtered noise adds impacts and rustling.
function tone(from: number, to: number, duration: number, level: number, delay = 0) {
  return { from, to, duration, level, delay, cutoff: 0 };
}

function noise(cutoff: number, duration: number, level: number, delay = 0) {
  return { from: 0, to: 0, duration, level, delay, cutoff };
}

export const effects = {
  seed: [tone(340, 155, 105, 0.56), noise(1800, 72, 0.29), tone(370, 660, 160, 0.36, 44)],
  pulse: [tone(320, 105, 340, 0.62), tone(155, 295, 280, 0.31, 55)],
  collect: [
    tone(520, 523, 320, 0.44),
    tone(784, 784, 370, 0.33, 68),
    tone(1312, 1308, 280, 0.17, 77),
  ],
  clear: [noise(2200, 225, 0.58), tone(390, 102, 190, 0.5)],
  "cache-release": [
    tone(174, 392, 230, 0.46),
    tone(392, 784, 270, 0.33, 60),
    noise(900, 260, 0.21),
  ],

  bloom: [tone(386, 392, 430, 0.46), tone(581, 588, 350, 0.32, 42)],
  hatch: [noise(3200, 72, 0.47), tone(440, 880, 145, 0.39, 25), tone(760, 1120, 142, 0.29, 99)],
  drop: [tone(530, 230, 108, 0.58), noise(1300, 82, 0.32)],
  splash: [noise(1650, 350, 0.62), tone(205, 515, 155, 0.37), tone(430, 925, 111, 0.22, 80)],
  decay: [noise(970, 370, 0.47), tone(242, 140, 265, 0.31)],
  mote: [tone(690, 990, 165, 0.42), tone(1380, 1490, 96, 0.12)],
  shimmer: [tone(784, 786, 300, 0.34), tone(1175, 1170, 290, 0.23, 25)],
  flow: [noise(620, 295, 0.38), tone(205, 293, 260, 0.32)],
};

export type Effect = keyof typeof effects;

export function synthesize(
  layers: readonly ReturnType<typeof tone>[],
  rate: number,
): Float32Array<ArrayBuffer> {
  const end = Math.max(...layers.map((layer) => layer.delay + layer.duration));
  const samples = new Float32Array(Math.ceil((end * rate) / 1000));
  for (const { from, to, duration, level, delay, cutoff } of layers) {
    const start = Math.floor((delay * rate) / 1000);
    const length = Math.floor((duration * rate) / 1000);
    const filter = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
    let phase = 0;
    let sample = 0;
    for (let i = 0; i < length; i++) {
      const remaining = 1 - i / length;
      const attack = Math.min(1, i / (rate * 0.003));
      if (cutoff) {
        const white = hashNoise(i, start, cutoff) * 2 - 1;
        sample += filter * (white - sample);
      } else {
        const frequency = to + (from - to) * remaining ** 6;
        phase += (2 * Math.PI * frequency) / rate;
        sample = Math.sin(phase);
      }
      samples[start + i]! += sample * level * attack * remaining ** 3;
    }
  }
  return samples;
}

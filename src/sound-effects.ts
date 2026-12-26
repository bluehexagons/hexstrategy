import { anatomyTraits } from "./morphology";
import { clamp, hashNoise } from "./noise";
import { formBehavior, type Thing } from "./simulation";

// Layers share a millisecond timeline. Pitch settles faster than the sound fades,
// giving a short pluck a pitched tail. Filtered noise adds impacts and rustling.
function tone(from: number, to: number, duration: number, level: number, delay = 0) {
  return { from, to, duration, level, delay, cutoff: 0 };
}

function noise(cutoff: number, duration: number, level: number, delay = 0) {
  return { from: 0, to: 0, duration, level, delay, cutoff };
}

const interfaceEffects = {
  move: [tone(650, 420, 50, 0.25), noise(2400, 30, 0.16)],
  click: [tone(820, 380, 82, 0.4), noise(2800, 45, 0.25)],
  select: [tone(490, 630, 103, 0.4), tone(1040, 960, 67, 0.16)],
  deselect: [tone(495, 280, 95, 0.35), noise(1200, 62, 0.18)],
  open: [tone(330, 370, 118, 0.4), tone(545, 554, 140, 0.36, 42)],
  back: [tone(554, 490, 100, 0.36), tone(370, 330, 126, 0.39, 38)],
  pause: [tone(440, 330, 117, 0.41), tone(245, 220, 155, 0.49, 64)],
  resume: [tone(275, 330, 122, 0.39), tone(490, 494, 164, 0.41, 58)],
  zoomIn: [tone(350, 525, 85, 0.25)],
  zoomOut: [tone(460, 290, 85, 0.27)],
  blocked: [tone(210, 150, 145, 0.46), noise(870, 90, 0.22)],
};
export type InterfaceEffect = keyof typeof interfaceEffects;

export const effects = {
  ...interfaceEffects,
  rooted: [
    noise(950, 62, 0.38),
    tone(315, 182, 365, 0.58),
    tone(544, 507, 215, 0.25, 12),
    tone(227, 179, 140, 0.22, 103),
  ],
  roaming: [
    noise(3900, 36, 0.51),
    tone(705, 1170, 124, 0.45, 16),
    noise(2800, 78, 0.31, 73),
    noise(3300, 64, 0.28, 104),
    tone(1100, 760, 146, 0.32, 124),
  ],
  flux: [
    tone(416, 508, 438, 0.41),
    tone(580, 517, 424, 0.31, 10),
    tone(1520, 1032, 276, 0.19, 38),
    noise(4200, 109, 0.17, 84),
  ],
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
  bubble: [tone(275, 580, 96, 0.45), tone(380, 690, 85, 0.26, 62)],
  rustle: [noise(1600, 95, 0.6), noise(1100, 144, 0.43, 49), tone(223, 133, 91, 0.2)],
  crystal: [tone(1175, 1175, 200, 0.31), tone(1775, 1760, 137, 0.18, 35), noise(3800, 66, 0.32)],
  exchange: [tone(395, 590, 134, 0.4), tone(594, 392, 160, 0.36, 93)],
  fade: [tone(695, 330, 240, 0.31), noise(1200, 265, 0.38)],
};

export type Effect = keyof typeof effects;

// Inherited proportions change pitch continuously. Hue wraps at the red boundary.
// Only the finite family and pollen variants need distinct sample buffers.
export function voiceOf({
  genome,
  shape,
  pollenHue,
}: Pick<Thing, "genome" | "shape" | "pollenHue">) {
  const family = formBehavior(genome);
  const traits = anatomyTraits(genome, shape);
  const size =
    family === "rooted" ? traits.canopy : family === "flux" ? traits.reservoir : traits.feelers;
  const pitch = clamp(
    1 +
      0.22 * (genome.growthRate - genome.dormancy) +
      0.14 * (genome.metabolism - 1) -
      0.15 * size +
      0.09 * Math.cos((genome.hue * Math.PI) / 180),
    0.7,
    1.38,
  );
  const pollen =
    pollenHue === undefined ? 0 : 950 + 55 * Math.round(6 * Math.cos((pollenHue * Math.PI) / 180));
  return { family, pitch, pollen };
}

export type Voice = ReturnType<typeof voiceOf>;

export function voicedEffect(effect: Effect, { family, pollen }: Voice) {
  const solo = effect === family;
  const layers = effects[family].map((layer) => ({
    ...layer,
    delay: layer.delay + (solo ? 0 : 42),
    level: layer.level * (solo ? 1 : 0.78),
  }));
  if (pollen) layers.push(tone(pollen * 0.88, pollen, 305, 0.29, 88));
  if (!solo) {
    for (const layer of effects[effect]) layers.push({ ...layer, level: layer.level * 0.65 });
  }
  return layers;
}

export function synthesize(
  layers: readonly ReturnType<typeof tone>[],
  rate: number,
): Float32Array<ArrayBuffer> {
  let end = 0;
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i]!;
    const layerEnd = layer.delay + layer.duration;
    if (layerEnd > end) end = layerEnd;
  }
  const samples = new Float32Array(Math.ceil((end * rate) / 1000));
  const attackSamples = rate * 0.003;
  const invAttack = 1 / attackSamples;
  const twoPiOverRate = (2 * Math.PI) / rate;
  for (let l = 0; l < layers.length; l += 1) {
    const { from, to, duration, level, delay, cutoff } = layers[l]!;
    const start = Math.floor((delay * rate) / 1000);
    const length = Math.floor((duration * rate) / 1000);
    if (length <= 0) continue;
    const invLength = 1 / length;
    if (cutoff) {
      const filter = 1 - Math.exp(-twoPiOverRate * cutoff);
      let sample = 0;
      for (let i = 0; i < length; i += 1) {
        const remaining = 1 - i * invLength;
        const attack = i < attackSamples ? i * invAttack : 1;
        const white = hashNoise(i, start, cutoff) * 2 - 1;
        sample += filter * (white - sample);
        samples[start + i]! += sample * level * attack * (remaining * remaining * remaining);
      }
    } else {
      const delta = from - to;
      let phase = 0;
      for (let i = 0; i < length; i += 1) {
        const remaining = 1 - i * invLength;
        const r3 = remaining * remaining * remaining;
        const attack = i < attackSamples ? i * invAttack : 1;
        const frequency = to + delta * (r3 * r3);
        phase += twoPiOverRate * frequency;
        samples[start + i]! += Math.sin(phase) * level * attack * r3;
      }
    }
  }
  return samples;
}

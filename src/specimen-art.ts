import { anatomyTraits } from "./morphology";
import {
  flightRange,
  waterSpecialist,
  formBehavior,
  type Genome,
  type Imprint,
  type ThingPhase,
} from "./simulation";

type SpecimenSource = Pick<Imprint, "genome" | "shape" | "fill" | "stroke"> & {
  readonly pollenHue?: number;
};
type SpecimenState = ThingPhase | "portrait" | "imprint";

interface SpecimenArt {
  readonly outline: Path2D;
  readonly detail?: Path2D;
  readonly anatomy?: ReturnType<typeof anatomy>;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly stroke: string;
  readonly glow?: { readonly base: string; readonly mature: string; readonly edge: string };
  readonly mature?: { readonly fill: string; readonly stroke: string; readonly detail: string };
}

const artCache = new WeakMap<SpecimenSource, SpecimenArt>();
const gradientCache = new WeakMap<
  CanvasRenderingContext2D,
  WeakMap<SpecimenArt, { base?: CanvasGradient; mature?: CanvasGradient }>
>();

function specimenGradient(
  context: CanvasRenderingContext2D,
  art: SpecimenArt,
  mature: boolean,
): CanvasGradient {
  let byArt = gradientCache.get(context);
  if (!byArt) {
    byArt = new WeakMap();
    gradientCache.set(context, byArt);
  }
  let entry = byArt.get(art);
  if (!entry) {
    entry = {};
    byArt.set(art, entry);
  }
  const cached = mature ? entry.mature : entry.base;
  if (cached) return cached;
  const glow = art.glow!;
  const gradient = context.createRadialGradient(-0.065, -0.12, 0.025, 0, 0, 0.51);
  gradient.addColorStop(0, mature ? glow.mature : glow.base);
  gradient.addColorStop(0.53, mature ? art.mature!.fill : art.fill);
  gradient.addColorStop(1, glow.edge);
  if (mature) entry.mature = gradient;
  else entry.base = gradient;
  return gradient;
}

type Traits = ReturnType<typeof anatomyTraits>;
type Vertex = [number, number];

// The same vertices feed the thumbnail, board and imprint paths.
export function silhouette(genome: Genome, traits: Traits): Vertex[] {
  const { pairs, span, depth, curl, taper, roundness, petals } = traits;
  const behavior = formBehavior(genome);
  if (behavior === "flux") {
    const vertices: Vertex[] = [];
    const step = (2 * Math.PI) / petals;
    const valley = 0.135 + 0.155 * (1 - depth);
    const cupped = traits.reservoir >= 0;
    const shoulder = cupped ? 0.29 + 0.08 * roundness : 0.09 + 0.1 * roundness;
    for (let i = 0; i < petals; i++) {
      const a = i * step - Math.PI / 2;
      const reach = Math.max(valley + 0.085, (0.43 + 0.1 * span) * (i % 2 ? 1 - 0.38 * taper : 1));
      const twist = curl * 0.24;
      // Fan the sides around the bent tip without crossing the next petal.
      const polar = (offset: number, r: number) => {
        const angle = a + step * (twist + offset * (1 - Math.sign(offset) * twist * 2));
        vertices.push([r * Math.cos(angle), r * Math.sin(angle)]);
      };
      const neck = valley + (reach - valley) * 0.28;
      const rim = reach * (cupped ? 0.96 : 0.61 + 0.16 * roundness);
      polar(-0.5, valley);
      polar(-0.38, neck);
      polar(-shoulder, rim);
      polar(0, reach);
      polar(shoulder, rim);
      polar(0.38, neck);
    }
    return vertices;
  }
  // Trace one side from crown to tail and reflect it about the spine.
  const half: Vertex[] = [];
  if (behavior === "rooted") {
    const fan = traits.canopy >= 0;
    const reach = fan ? 0.42 + span * 0.08 : 0.24 + span * 0.12;
    const spacing = 0.62 / pairs;
    half.push([0, -0.52], [0.085 + 0.12 * roundness, -0.35], [0.07 + 0.085 * (1 - depth), -0.24]);
    for (let i = 0; i < pairs; i++) {
      const y = -0.24 + spacing * i;
      const spread = reach * (1 - 0.34 * taper * (i / pairs) + 0.07 * Math.sin(i * 3 + curl));
      const tip = y - Math.min(0.19, spacing * (0.08 + 0.49 * taper - curl * 0.11));
      half.push(
        [spread * (0.61 + 0.25 * roundness), tip + spacing * 0.12],
        [spread, tip],
        [spread * (0.65 + 0.32 * roundness), y + spacing * 0.35],
        [0.055 + spread * 0.45 * (1 - depth), y + spacing * 0.86],
      );
    }
    if (fan) half.push([0.22, 0.44], [0, 0.39]);
    else half.push([0.07, 0.39], [0, 0.58]);
  } else if (flightRange(genome)) {
    const reach = 0.43 + 0.095 * (genome.lift ?? 0.5);
    const sweep = -0.44 + 0.36 * depth;
    half.push([0, -0.415], [0.105, -0.35], [0.11, -0.18], [0.31, sweep + 0.035], [reach, sweep]);
    const scallops = 1 + Math.floor(pairs * 0.6);
    for (let i = 1; i <= scallops; i++) {
      const t = i / scallops;
      const y = sweep + (0.08 - sweep) * t;
      half.push([reach - 0.035 * t, y - 0.025], [reach - 0.09 - 0.135 * depth, y]);
    }
    half.push(
      [0.22 + span * 0.22, 0.12],
      [0.12 + span * 0.27, 0.28 + taper * 0.21],
      [0.135, 0.25],
      [0.085, 0.2],
      [0, 0.5],
    );
  } else {
    const shell = 0.24 + span * 0.18;
    const plates = 2 + Math.floor(pairs * 0.72);
    half.push(
      [0, -0.43],
      [0.065, -0.415],
      [0.13 + span * 0.07, -0.39 - 0.12 * taper],
      [0.16, -0.25],
    );
    for (let i = 0; i < plates; i++) {
      const t = i / plates;
      const w = shell * (1 - 0.33 * t * taper + 0.14 * Math.sin(t * Math.PI));
      const y = -0.25 + t * 0.61;
      half.push(
        [w, y + 0.025],
        [w + 0.045 * depth, y + 0.53 / plates],
        [w * (0.88 - 0.25 * depth), y + 0.61 / plates],
      );
    }
    half.push([0.095 + 0.085 * roundness, 0.465], [0, 0.37 + 0.09 * (1 - depth)]);
  }
  return [
    ...half,
    ...half
      .slice(1, -1)
      .toReversed()
      .map(([x, y]): Vertex => [-x, y]),
  ];
}

function traceOutline(path: Path2D, points: Vertex[], roundness: number) {
  const blend = 0.08 + 0.41 * roundness;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i]!;
    const [px, py] = points[(i + points.length - 1) % points.length]!;
    const [nx, ny] = points[(i + 1) % points.length]!;
    const left = x + (px - x) * blend,
      top = y + (py - y) * blend;
    if (i === 0) path.moveTo(left, top);
    else path.lineTo(left, top);
    path.quadraticCurveTo(x, y, x + (nx - x) * blend, y + (ny - y) * blend);
  }
  path.closePath();
}

function anatomy(genome: Genome, traits: Traits, points: Vertex[], detail: Path2D) {
  const { petals, ribs, nucleus, pairs, span, curl, taper } = traits;
  const veins = new Path2D(),
    organs = new Path2D(),
    spots = new Path2D(),
    tendrils = new Path2D();
  const behavior = formBehavior(genome);
  const water = waterSpecialist(behavior, traits);
  const bead = (x: number, y: number, r: number) => {
    organs.moveTo(x + r, y);
    organs.arc(x, y, r, 0, Math.PI * 2);
  };
  const dot = (x: number, y: number, r: number) => {
    spots.moveTo(x + r, y);
    spots.arc(x, y, r, 0, Math.PI * 2);
  };
  if (behavior === "flux") {
    for (let i = 0; i < petals; i++) {
      const [x, y] = points[i * 6 + 3]!;
      detail.moveTo(x * 0.19, y * 0.19);
      detail.quadraticCurveTo(
        x * 0.52 + y * 0.14 * curl,
        y * 0.52 - x * 0.14 * curl,
        x * 0.71,
        y * 0.71,
      );
      if (water) bead(x * 0.73, y * 0.73, 0.026 + 0.013 * span);
      else {
        organs.moveTo(x * 0.46, y * 0.46);
        organs.lineTo(x * 0.83, y * 0.83);
      }
      for (const side of [-1, 1]) {
        veins.moveTo(x * 0.23, y * 0.23);
        veins.quadraticCurveTo(
          x * 0.61 - side * y * 0.24,
          y * 0.61 + side * x * 0.24,
          x * 0.86,
          y * 0.86,
        );
      }
    }
  } else {
    const rooted = behavior === "rooted",
      walker = !rooted && !flightRange(genome);
    detail.moveTo(0, -0.32);
    detail.lineTo(0, 0.34);
    for (const side of [-1, 1]) {
      if (rooted) {
        for (let i = 0; i < pairs; i++) {
          const [x, y] = points[4 + i * 4]!;
          const start = -0.24 + (0.62 * (i + 0.55)) / pairs;
          detail.moveTo(0, start);
          detail.lineTo(side * x * 0.77, y * 0.8 + start * 0.2);
          if (!water) bead(side * x * 0.74, y * 0.8 + start * 0.2, 0.025);
          else dot(side * x * 0.74, y * 0.8 + start * 0.2, 0.021);
          for (let j = 1; j < 4; j++) {
            const t = j * 0.18;
            veins.moveTo(side * x * t, start + (y - start) * t);
            veins.lineTo(side * x * (t + 0.19), start + (y - start) * (t + 0.19) + 0.048);
          }
        }
        if (water) {
          bead(side * 0.035, 0.375, 0.021);
          organs.moveTo(0, 0.45);
          organs.lineTo(side * 0.035, 0.375);
          for (let i = 0; i < 3; i++) {
            tendrils.moveTo(0, 0.32 + i * 0.065);
            tendrils.quadraticCurveTo(
              side * 0.16,
              0.39 + i * 0.065,
              side * (0.19 - i * 0.055),
              0.5 + i * 0.045,
            );
          }
          continue;
        }
        tendrils.moveTo(0, 0.33);
        tendrils.bezierCurveTo(
          0.05 * side,
          0.5,
          0.26 * side,
          0.36,
          side * (0.17 + 0.18 * span),
          0.5,
        );
      } else {
        const [tipX, tipY] = points[4]!;
        if (!walker) {
          detail.moveTo(0, 0.045);
          detail.lineTo(side * tipX * 0.85, tipY * 0.82);
          detail.moveTo(0, 0.05);
          detail.lineTo(side * (0.135 + 0.18 * span), 0.19 + 0.17 * taper);
        }
        for (let i = 0; i < ribs; i++) {
          const t = i / (ribs - 1);
          const y = t * 0.42 - 0.21;
          const x = side * (walker ? 0.145 + 0.09 * span : 0.275 + 0.075 * Math.sin(t * Math.PI));
          veins.moveTo(0, y + 0.075);
          veins.quadraticCurveTo(x * 0.57, y + 0.095, x, y);
          dot(x * 0.87, y + 0.025, 0.012 + genome.spread * 0.023);
          if (walker && i % 2 === 0) {
            tendrils.moveTo(x * 0.7, y);
            tendrils.lineTo(side * (0.34 + 0.11 * span), y - 0.07);
            tendrils.lineTo(side * 0.49, y + 0.055 + 0.06 * taper);
          }
        }
        const tip = side * (0.16 + 0.15 * span);
        organs.moveTo(0.06 * side, -0.34);
        organs.quadraticCurveTo(0.09 * side, -0.48, tip, -0.5);
        if (water) {
          for (const branch of [-1, 1]) {
            organs.moveTo(tip, -0.5);
            organs.lineTo(tip + side * (0.045 + branch * 0.07), -0.59);
          }
        } else bead(tip, -0.5, 0.04 + 0.018 * traits.feelers);
      }
    }
  }
  const accent = Math.round(genome.hue + 32 + genome.spread * 90);
  return {
    veins,
    spots,
    tendrils,
    nucleus,
    accent,
    organs,
    water,
    roaming: behavior === "roaming",
  };
}

function createArt({ genome, shape, fill, stroke }: SpecimenSource): SpecimenArt {
  const outline = new Path2D();
  if (!genome) {
    // Older imprints store only their outline and palette.
    const first = shape[0];
    if (first) {
      outline.moveTo(first.x, first.y);
      for (let index = 1; index < shape.length; index += 1) {
        const { x, y } = shape[index]!;
        outline.lineTo(x, y);
      }
      outline.closePath();
    }
    return { outline, width: 1, height: 1, fill, stroke };
  }

  const detail = new Path2D();
  const traits = anatomyTraits(genome, shape);
  const points = silhouette(genome, traits);
  traceOutline(outline, points, traits.roundness);
  const hue = Math.round(genome.hue);
  const accentHue = hue + Math.round(24 + genome.spread * 70);
  const parts = anatomy(genome, traits, points, detail);
  return {
    outline,
    detail,
    anatomy: parts,
    width: traits.width,
    height: traits.height,
    fill: `hsl(${hue} 46% 29%)`,
    stroke: `hsl(${hue} 73% 75%)`,
    glow: {
      base: `hsl(${parts.accent} 82% 64%)`,
      mature: `hsl(${parts.accent} 82% 79%)`,
      edge: `hsl(${genome.hue} 68% 15%)`,
    },
    mature: {
      fill: `hsl(${hue} 76% 49%)`,
      stroke: `hsl(${accentHue} 88% 84%)`,
      detail: `hsl(${hue} 64% 21%)`,
    },
  };
}

export function paintSpecimen(
  context: CanvasRenderingContext2D,
  source: SpecimenSource,
  center: { readonly x: number; readonly y: number },
  size: number,
  rotation: number,
  state: SpecimenState,
  growth = 1,
  beat = 0,
): void {
  let art = artCache.get(source);
  if (!art) {
    art = createArt(source);
    artCache.set(source, art);
  }
  const mature = state === "ready" || state === "portrait" ? art.mature : undefined;
  const imprint = state === "imprint";
  const opacity = imprint ? 0.19 : state === "waiting" ? 0.62 : 1;

  context.save();
  context.translate(center.x, center.y);
  context.rotate(rotation);
  const unfold = state === "growing" ? 0.65 + 0.35 * growth : 1;
  context.scale(size * art.width * unfold, size * art.height);
  const parts = art.anatomy;
  const close = parts && !imprint && size >= 32;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.globalAlpha = opacity;
  if (close) {
    context.strokeStyle = mature?.stroke ?? art.stroke;
    context.lineWidth = 0.014;
    context.stroke(parts.tendrils);
  }
  if (!imprint && size >= 12) {
    context.strokeStyle = "#050a10a6";
    context.lineWidth = close ? 0.073 : 0.15;
    context.stroke(art.outline);
  }
  context.fillStyle = mature?.fill ?? art.fill;
  context.strokeStyle = mature?.stroke ?? art.stroke;
  context.lineWidth = Math.max(mature ? 1.15 : 0.85, size * (mature ? 0.072 : 0.052)) / size;
  if (close) {
    context.fillStyle = specimenGradient(context, art, Boolean(mature));
    context.lineWidth = Math.max(0.018, 1.35 / size);
  }
  context.fill(art.outline);
  context.stroke(art.outline);
  if (parts && !imprint && size >= 22) {
    context.save();
    if (parts.roaming) context.scale(1 + beat * 0.09, 1);
    context.strokeStyle = context.fillStyle = parts.water ? "#8ef5ff" : "#ffce72";
    context.lineWidth = Math.max(0.022, 1 / size);
    context.globalAlpha = opacity * (0.88 + 0.12 * beat);
    context.stroke(parts.organs);
    context.fill(parts.organs);
    context.restore();
  }
  if (close) context.clip(art.outline);
  if (art.detail && size >= 17 && !imprint) {
    context.globalAlpha = opacity * (mature ? 0.92 : 0.65);
    if (mature) context.strokeStyle = mature.detail;
    context.lineWidth = Math.max(0.8, size * (mature ? 0.025 : 0.019)) / size;
    context.stroke(art.detail);
  }
  if (close) {
    context.globalAlpha = opacity * 0.74;
    context.strokeStyle = "#07141c";
    context.lineWidth = 0.011;
    context.stroke(parts.veins);
    context.fillStyle = "#f1ffcf";
    context.fill(parts.spots);
    context.beginPath();
    context.arc(0, 0, parts.nucleus * (1 + beat * 0.09), 0, Math.PI * 2);
    context.fillStyle = "#092231";
    context.fill();
    context.strokeStyle = mature?.stroke ?? art.stroke;
    context.stroke();
    context.beginPath();
    context.arc(0, 0, parts.nucleus * 0.54, 0, Math.PI * 2);
    context.fillStyle = "#f6ffcc";
    context.fill();
    if (source.pollenHue !== undefined) {
      context.beginPath();
      context.arc(parts.nucleus * 0.7, -parts.nucleus * 0.65, parts.nucleus * 0.52, 0, Math.PI * 2);
      context.fillStyle = `hsl(${source.pollenHue} 95% 72%)`;
      context.fill();
      context.strokeStyle = "#fff0f8";
      context.stroke();
    }
    if (size > 70) {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const r = 0.175 + 0.026 * Math.cos(i * 5 + beat);
        context.beginPath();
        context.arc(Math.cos(a) * r, Math.sin(a) * r, 0.009 + 0.003 * Math.sin(i), 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  context.restore();
}

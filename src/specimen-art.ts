import { clamp } from "./noise";
import {
  flightRange,
  formBehavior,
  type Genome,
  type Imprint,
  type ThingPhase,
} from "./simulation";

type SpecimenSource = Pick<Imprint, "genome" | "shape" | "fill" | "stroke">;
type SpecimenState = ThingPhase | "portrait" | "imprint";

interface SpecimenArt {
  readonly outline: Path2D;
  readonly detail?: Path2D;
  readonly anatomy?: ReturnType<typeof anatomy>;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly stroke: string;
  readonly mature?: { readonly fill: string; readonly stroke: string; readonly detail: string };
}

const artCache = new WeakMap<SpecimenSource, SpecimenArt>();

function traceRooted(outline: Path2D, detail: Path2D, spread: number): void {
  const reach = 0.34 + spread * 0.13;
  outline.moveTo(0, -0.49);
  outline.quadraticCurveTo(reach * 0.38, -0.34, reach * 0.42, -0.18);
  outline.quadraticCurveTo(reach * 0.71, -0.27, reach, -0.21);
  outline.quadraticCurveTo(reach * 0.92, -0.01, reach * 0.49, 0.08);
  outline.quadraticCurveTo(reach * 0.75, 0.09, reach * 0.8, 0.19);
  outline.quadraticCurveTo(reach * 0.62, 0.31, reach * 0.29, 0.32);
  outline.lineTo(0, 0.46);
  outline.lineTo(-reach * 0.29, 0.32);
  outline.quadraticCurveTo(-reach * 0.62, 0.31, -reach * 0.8, 0.19);
  outline.quadraticCurveTo(-reach * 0.75, 0.09, -reach * 0.49, 0.08);
  outline.quadraticCurveTo(-reach * 0.92, -0.01, -reach, -0.21);
  outline.quadraticCurveTo(-reach * 0.71, -0.27, -reach * 0.42, -0.18);
  outline.quadraticCurveTo(-reach * 0.38, -0.34, 0, -0.49);
  outline.closePath();

  detail.moveTo(0, -0.29);
  detail.lineTo(0, 0.3);
  detail.moveTo(-reach * 0.65, -0.13);
  detail.lineTo(0, 0.05);
  detail.lineTo(reach * 0.65, -0.13);
}

function traceWalker(outline: Path2D, detail: Path2D, metabolism: number): void {
  const shoulder = 0.35 + (metabolism - 0.45) * 0.055;
  outline.moveTo(0, -0.46);
  outline.quadraticCurveTo(0.2, -0.46, 0.23, -0.25);
  outline.lineTo(shoulder, -0.17);
  outline.lineTo(shoulder, -0.04);
  outline.lineTo(0.26, 0.04);
  outline.lineTo(shoulder * 0.94, 0.16);
  outline.quadraticCurveTo(shoulder * 0.81, 0.37, 0.17, 0.43);
  outline.lineTo(0.07, 0.32);
  outline.lineTo(-0.07, 0.32);
  outline.lineTo(-0.17, 0.43);
  outline.quadraticCurveTo(-shoulder * 0.81, 0.37, -shoulder * 0.94, 0.16);
  outline.lineTo(-0.26, 0.04);
  outline.lineTo(-shoulder, -0.04);
  outline.lineTo(-shoulder, -0.17);
  outline.lineTo(-0.23, -0.25);
  outline.quadraticCurveTo(-0.2, -0.46, 0, -0.46);
  outline.closePath();

  detail.moveTo(-0.22, -0.11);
  detail.quadraticCurveTo(0, -0.24, 0.22, -0.11);
  detail.moveTo(0, -0.17);
  detail.lineTo(0, 0.21);
}

function traceFlyer(outline: Path2D, detail: Path2D, lift: number): void {
  const wing = 0.43 + (lift - 0.5) * 0.18;
  outline.moveTo(0, -0.42);
  outline.quadraticCurveTo(0.12, -0.42, 0.15, -0.21);
  outline.quadraticCurveTo(wing * 0.61, -0.38, wing, -0.36);
  outline.lineTo(wing * 0.87, 0.06);
  outline.quadraticCurveTo(wing * 0.67, 0.28, 0.14, 0.19);
  outline.lineTo(0, 0.46);
  outline.lineTo(-0.14, 0.19);
  outline.quadraticCurveTo(-wing * 0.67, 0.28, -wing * 0.87, 0.06);
  outline.lineTo(-wing, -0.36);
  outline.quadraticCurveTo(-wing * 0.61, -0.38, -0.15, -0.21);
  outline.quadraticCurveTo(-0.12, -0.42, 0, -0.42);
  outline.closePath();

  detail.moveTo(-wing * 0.63, -0.21);
  detail.lineTo(0, 0.1);
  detail.lineTo(wing * 0.63, -0.21);
  detail.moveTo(0, -0.26);
  detail.lineTo(0, 0.23);
}

// Stable bands keep relatives recognizable through small mutations.
export function anatomyTraits(genome: Genome) {
  return {
    petals: 4 + Math.round(8 * genome.spread),
    ribs: 3 + Math.round((genome.metabolism - 0.45) * 4),
    nucleus: 0.05 + 0.027 * genome.dormancy,
    reach: 0.39 + 0.12 * genome.spread,
  };
}

function traceFlux(outline: Path2D, detail: Path2D, genome: Genome): void {
  const { petals, reach } = anatomyTraits(genome);
  const angle = (2 * Math.PI) / petals;
  const base = 0.22 + genome.growthRate * 0.035;
  for (let i = 0; i < petals; i++) {
    const a = i * angle - Math.PI / 2;
    const left = a - angle * 0.5,
      right = a + angle * 0.5;
    const r = reach * (1 + 0.08 * Math.cos(a * 2));
    if (!i) outline.moveTo(base * Math.cos(left), base * Math.sin(left));
    outline.bezierCurveTo(
      r * Math.cos(left),
      r * Math.sin(left),
      r * Math.cos(right),
      r * Math.sin(right),
      base * Math.cos(right),
      base * Math.sin(right),
    );
    detail.moveTo(0.08 * Math.cos(a), 0.08 * Math.sin(a));
    detail.lineTo(r * 0.69 * Math.cos(a), r * 0.69 * Math.sin(a));
  }
  outline.closePath();
}

function anatomy(genome: Genome) {
  const { petals, ribs, nucleus } = anatomyTraits(genome);
  const veins = new Path2D(),
    spots = new Path2D(),
    tendrils = new Path2D();
  const behavior = formBehavior(genome);
  const dot = (x: number, y: number, r: number) => {
    spots.moveTo(x + r, y);
    spots.arc(x, y, r, 0, Math.PI * 2);
  };
  if (behavior === "flux") {
    for (let i = 0; i < petals; i++) {
      const angle = (i * 2 * Math.PI) / petals - Math.PI / 2;
      const x = Math.cos(angle),
        y = Math.sin(angle);
      dot(x * 0.298, y * 0.298, 0.022);
      for (const side of [-1, 1]) {
        veins.moveTo(0.12 * x, 0.12 * y);
        veins.quadraticCurveTo(
          0.26 * x - side * 0.095 * y,
          0.26 * y + side * 0.095 * x,
          0.34 * x,
          0.34 * y,
        );
      }
    }
  } else {
    const walker = behavior === "roaming" && !flightRange(genome);
    for (const side of [-1, 1]) {
      for (let i = 0; i < ribs; i++) {
        const t = i / (ribs - 1);
        const x = side * (walker ? 0.17 : 0.16 + 0.09 * Math.sin(Math.PI * t)),
          y = t * 0.38 - 0.2;
        veins.moveTo(0, y + 0.07);
        veins.quadraticCurveTo(x * 0.6, y + 0.07, x, y);
        dot(x * 0.82, y + 0.018, 0.012 + genome.spread * 0.024);
        if (walker && i % 2 === 0) {
          tendrils.moveTo(side * 0.2, y);
          tendrils.lineTo(side * 0.36, y - 0.06);
          tendrils.lineTo(side * 0.44, y + 0.05);
        }
      }
      if (behavior === "roaming") {
        tendrils.moveTo(0.06 * side, -0.3);
        tendrils.quadraticCurveTo(0.11 * side, -0.53, side * (0.18 + genome.spread * 0.15), -0.5);
      } else {
        tendrils.moveTo(0, 0.35);
        tendrils.bezierCurveTo(0.05 * side, 0.5, 0.26 * side, 0.36, side * 0.29, 0.49);
      }
    }
  }
  const accent = Math.round(genome.hue + 32 + genome.spread * 90);
  return { veins, spots, tendrils, nucleus, accent };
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
  switch (formBehavior(genome)) {
    case "rooted":
      traceRooted(outline, detail, genome.spread);
      break;
    case "roaming":
      if (flightRange(genome)) traceFlyer(outline, detail, genome.lift ?? 0.5);
      else traceWalker(outline, detail, genome.metabolism);
      break;
    case "flux":
      traceFlux(outline, detail, genome);
      break;
  }

  // Inherited points vary proportions while the outline keeps its symmetry.
  let breadth = 0;
  let length = 0;
  for (const { x, y } of shape) {
    breadth += Math.abs(x);
    length += Math.abs(y);
  }
  const count = Math.max(1, shape.length);
  const hue = Math.round(genome.hue);
  const accentHue = hue + Math.round(24 + genome.spread * 70);
  return {
    outline,
    detail,
    anatomy: anatomy(genome),
    width: clamp(0.86 + (breadth / count) * 0.62, 0.86, 1.1),
    height: clamp(0.86 + (length / count) * 0.62, 0.86, 1.1),
    fill: `hsl(${hue} 46% 29%)`,
    stroke: `hsl(${hue} 73% 75%)`,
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
    const gradient = context.createRadialGradient(-0.065, -0.12, 0.025, 0, 0, 0.51);
    gradient.addColorStop(0, `hsl(${parts.accent} 82% ${mature ? 79 : 64}%)`);
    gradient.addColorStop(0.53, mature?.fill ?? art.fill);
    gradient.addColorStop(1, `hsl(${source.genome!.hue} 68% 15%)`);
    context.fillStyle = gradient;
    context.lineWidth = Math.max(0.018, 1.35 / size);
  }
  context.fill(art.outline);
  context.stroke(art.outline);
  if (art.detail && size >= 12 && !imprint) {
    context.globalAlpha = opacity * (mature ? 0.92 : 0.65);
    if (mature) context.strokeStyle = mature.detail;
    context.lineWidth = Math.max(0.8, size * (mature ? 0.04 : 0.028)) / size;
    context.stroke(art.detail);
  }
  if (close) {
    context.save();
    context.clip(art.outline);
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
    if (size > 70) {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const r = 0.175 + 0.026 * Math.cos(i * 5 + beat);
        context.beginPath();
        context.arc(Math.cos(a) * r, Math.sin(a) * r, 0.009 + 0.003 * Math.sin(i), 0, Math.PI * 2);
        context.fill();
      }
    }
    context.restore();
  }
  context.restore();
}

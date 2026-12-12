import { clamp } from "./noise";
import { flightRange, formBehavior, type Imprint, type ThingPhase } from "./simulation";

type SpecimenSource = Pick<Imprint, "genome" | "shape" | "fill" | "stroke">;
type SpecimenState = ThingPhase | "portrait" | "imprint";

interface SpecimenArt {
  readonly outline: Path2D;
  readonly detail?: Path2D;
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

function traceFlux(outline: Path2D, detail: Path2D, spread: number): void {
  const reach = 0.41 + spread * 0.13;
  outline.moveTo(0, -reach);
  outline.bezierCurveTo(0.15, -reach, 0.16, -0.26, 0.21, -0.21);
  outline.bezierCurveTo(0.26, -0.16, reach, -0.15, reach, 0);
  outline.bezierCurveTo(reach, 0.15, 0.26, 0.16, 0.21, 0.21);
  outline.bezierCurveTo(0.16, 0.26, 0.15, reach, 0, reach);
  outline.bezierCurveTo(-0.15, reach, -0.16, 0.26, -0.21, 0.21);
  outline.bezierCurveTo(-0.26, 0.16, -reach, 0.15, -reach, 0);
  outline.bezierCurveTo(-reach, -0.15, -0.26, -0.16, -0.21, -0.21);
  outline.bezierCurveTo(-0.16, -0.26, -0.15, -reach, 0, -reach);
  outline.closePath();

  detail.moveTo(0, -0.2);
  detail.lineTo(0.2, 0);
  detail.lineTo(0, 0.2);
  detail.lineTo(-0.2, 0);
  detail.closePath();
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
      traceFlux(outline, detail, genome.spread);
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
  context.scale(size * art.width, size * art.height);
  context.lineJoin = "round";
  context.lineCap = "round";
  context.globalAlpha = opacity;
  if (!imprint && size >= 12) {
    context.strokeStyle = "#050a10a6";
    context.lineWidth = 0.15;
    context.stroke(art.outline);
  }
  context.fillStyle = mature?.fill ?? art.fill;
  context.strokeStyle = mature?.stroke ?? art.stroke;
  context.lineWidth = Math.max(mature ? 1.15 : 0.85, size * (mature ? 0.072 : 0.052)) / size;
  context.fill(art.outline);
  context.stroke(art.outline);
  if (art.detail && size >= 12 && !imprint) {
    context.globalAlpha = opacity * (mature ? 0.92 : 0.65);
    if (mature) context.strokeStyle = mature.detail;
    context.lineWidth = Math.max(0.8, size * (mature ? 0.04 : 0.028)) / size;
    context.stroke(art.detail);
  }
  context.restore();
}

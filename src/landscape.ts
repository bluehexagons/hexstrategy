import { clamp, hashNoise } from "./noise";
import type { SimulationCell } from "./simulation";
import type { Point } from "./renderer";

type Tile = { cell: SimulationCell; center: Point };
const shades = {
  field: [19, 40, 36],
  basin: [12, 42, 57],
  ridge: [48, 37, 56],
  void: [7, 10, 18],
} as const;

const contourTiles: (Tile | undefined)[] = [];

// A triangular mesh connects neighboring hex centers. Each shared edge is
// sampled in increasing height order, including exact contour crossings.
export function traceContours(
  ctx: CanvasRenderingContext2D,
  tiles: readonly Tile[],
  columns: number,
  size: number,
): void {
  for (let i = 0; i < tiles.length; i += 1) {
    const tile = tiles[i]!;
    contourTiles[tile.cell.index] = tile;
  }
  const interval = size >= 36 ? 0.035 : 0.06;
  function triangle(a: Tile, b: Tile, c: Tile | undefined) {
    if (!c || !a.cell.buildable || !b.cell.buildable || !c.cell.buildable) return;
    if (a.cell.elevation > b.cell.elevation) [a, b] = [b, a];
    if (b.cell.elevation > c.cell.elevation) [b, c] = [c, b];
    if (a.cell.elevation > b.cell.elevation) [a, b] = [b, a];
    const low = a.cell.elevation,
      high = c.cell.elevation;
    for (let level = Math.ceil(low / interval) * interval; level < high; level += interval) {
      const u = (level - low) / (high - low);
      const [d, e] = level < b.cell.elevation ? [a, b] : [b, c];
      const v = (level - d.cell.elevation) / (e.cell.elevation - d.cell.elevation);
      ctx.moveTo(
        a.center.x + (c.center.x - a.center.x) * u,
        a.center.y + (c.center.y - a.center.y) * u,
      );
      ctx.lineTo(
        d.center.x + (e.center.x - d.center.x) * v,
        d.center.y + (e.center.y - d.center.y) * v,
      );
    }
  }
  ctx.beginPath();
  for (let i = 0; i < tiles.length; i += 1) {
    const a = tiles[i]!;
    const { index, column, row } = a.cell;
    if (column === columns - 1) continue;
    const b = contourTiles[index + 1];
    if (!b) continue;
    const middle = index + (row & 1);
    triangle(a, b, contourTiles[middle - columns]);
    triangle(a, b, contourTiles[middle + columns]);
  }
  ctx.strokeStyle = "#adddce20";
  ctx.lineWidth = Math.max(0.65, size * 0.012);
  ctx.stroke();
  for (let i = 0; i < tiles.length; i += 1) {
    contourTiles[tiles[i]!.cell.index] = undefined;
  }
}

export function terrainInk(cell: SimulationCell, northwest: SimulationCell | undefined): string {
  const [r, g, b] = shades[cell.terrain];
  const slope = cell.elevation - (northwest?.elevation ?? cell.elevation);
  const light = cell.buildable
    ? clamp(1 + slope * 5 + (cell.elevation - 0.5) * 0.55 + (cell.moisture - 0.5) * 0.3, 0.55, 1.65)
    : 1;
  return `rgb(${Math.round(r * light)} ${Math.round(g * light)} ${Math.round(b * light)})`;
}

// Geometry below is painted only when the terrain cache is rebuilt.
export function engrave(
  ctx: CanvasRenderingContext2D,
  cell: SimulationCell,
  center: Point,
  size: number,
  seed: number,
): void {
  const noise = (n: number) => hashNoise(cell.index, n, seed);
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.scale(size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(0.012, 0.8 / size);
  const depth = size >= 70 ? 3 : size >= 34 ? 2 : 1;
  const dry = cell.moisture < 0.32;
  const count = depth * 2 + Math.floor(noise(2) * 3);
  ctx.fillStyle = cell.terrain === "ridge" ? "#e3c2fc38" : "#ccf3cf30";
  for (let i = 0; i < count; i++) {
    const a = noise(30 + i) * Math.PI * 2,
      r = 0.18 + noise(50 + i) * 0.6;
    const dot = 0.009 + noise(90 + i) * 0.017;
    ctx.fillRect(Math.cos(a) * r, Math.sin(a) * r, dot, dot);
  }
  if (depth > 1) {
    // Fine sediment follows the local grain, with fractures and veins in rock.
    ctx.save();
    ctx.rotate(noise(21) * Math.PI);
    ctx.lineWidth = 0.85 / size;
    const total = depth * 5;
    for (let pass = 0; pass < 2; pass += 1) {
      ctx.strokeStyle = pass === 0 ? "#01040942" : "#c3f7df1c";
      ctx.beginPath();
      for (let i = 0; i < total; i += 1) {
        if ((i % 3 === 0 ? 0 : 1) !== pass) continue;
        const y = (noise(200 + i) - 0.5) * 1.27;
        const x = (noise(250 + i) - 0.5) * 0.66;
        const span = 0.08 + noise(300 + i) * 0.19;
        ctx.moveTo(x - span, y);
        ctx.quadraticCurveTo(x, y + noise(350 + i) * 0.16, x + span, y - 0.05);
        if (depth === 3) {
          const rx = 0.012 + noise(390 + i) * 0.024;
          ctx.moveTo(x - span + rx, y);
          ctx.ellipse(x - span, y, rx, 0.012, 0, 0, Math.PI * 2);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  if (!cell.buildable || dry) {
    ctx.strokeStyle = cell.buildable ? "#090d1575" : "#d484f348";
    ctx.beginPath();
    const shift = noise(4) * 6;
    for (let i = 0; i < 3; i++) {
      const a = shift + i * 2.094;
      ctx.moveTo(0.15, -0.18);
      ctx.lineTo(0.15 + 0.25 * Math.cos(a), -0.18 + 0.25 * Math.sin(a));
      ctx.lineTo(0.15 + 0.34 * Math.cos(a + 0.33), -0.18 + 0.34 * Math.sin(a + 0.33));
      ctx.lineTo(0.15 + 0.55 * Math.cos(a), -0.18 + 0.55 * Math.sin(a));
    }
    ctx.stroke();
  }
  if (cell.buildable && noise(3) < 0.66) {
    ctx.translate((noise(1) - 0.5) * 0.8, (noise(5) - 0.5) * 0.78);
    if (cell.terrain === "basin") {
      ctx.strokeStyle = "#81d9ef4d";
      ctx.beginPath();
      for (let i = 0; i < depth + 1; i++) {
        const y = i * 0.068 - 0.1;
        ctx.moveTo(-0.22, y);
        ctx.bezierCurveTo(-0.04, y - 0.095, 0.04, y + 0.09, 0.21, y - 0.02);
      }
      ctx.stroke();
    } else if (cell.terrain === "ridge") {
      const width = 0.12 + noise(6) * 0.14;
      ctx.beginPath();
      ctx.moveTo(-width, 0.1);
      ctx.lineTo(0, -0.17);
      ctx.lineTo(width, 0.1);
      ctx.lineTo(-0.035, 0.015);
      ctx.closePath();
      ctx.fillStyle = "#dcb6ff24";
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-width, 0.1);
      ctx.lineTo(0, -0.17);
      ctx.lineTo(-0.035, 0.015);
      ctx.strokeStyle = "#ebd6ff55";
      ctx.stroke();
      if (depth > 1) {
        ctx.beginPath();
        ctx.moveTo(0.04, -0.06);
        ctx.lineTo(0.146, -0.14);
        ctx.lineTo(0.32, 0.08);
        ctx.stroke();
      }
    } else if (!dry) {
      ctx.fillStyle = "#b5e78a38";
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        const lean = i * 0.13 + noise(6) * 0.09;
        ctx.moveTo(0, 0.12);
        ctx.quadraticCurveTo(lean * 0.35, -0.01, lean, -0.16 + Math.abs(i) * 0.08);
        ctx.quadraticCurveTo(lean * 0.6 + 0.04, 0.01, 0, 0.12);
      }
      ctx.fill();
    }
  }
  ctx.restore();
}

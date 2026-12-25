import { neighbors } from "./hex";
import { hashNoise, clamp } from "./noise";
import {
  formBehavior,
  VISIBLE_SURFACE_WATER,
  type SimulationCell,
  type Simulation,
} from "./simulation";
import type { Point } from "./renderer";

// Diffuse light and fine roots belong to the tick cache. Only energy links
// supplied by the simulation get arrows and moving beads.
export function paintColony(
  ctx: CanvasRenderingContext2D,
  world: Simulation,
  cell: SimulationCell,
  center: Point,
  size: number,
): void {
  const dominant = cell.things.find((t) => t.phase === "ready") ?? cell.things[0];
  if (!dominant) return;
  const { hue, spread } = dominant.genome;
  const mature = dominant.phase === "ready";
  const power = clamp(
    0.09 + cell.energy * 0.23 + (mature ? 0.16 : 0) + cell.things.length * 0.032,
    0,
    0.48,
  );
  const radius = size * (1.45 + spread + (mature ? 0.45 : 0));
  ctx.save();
  ctx.translate(center.x, center.y);
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  light.addColorStop(0, `hsla(${hue} 92% 56% / ${power})`);
  light.addColorStop(1, `hsla(${hue} 78% 44% / 0)`);
  ctx.fillStyle = light;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  if (size >= 14) {
    ctx.scale(size, size);
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(0.009, 0.85 / size);
    ctx.strokeStyle = `hsla(${hue} 80% 72% / .38)`;
    ctx.beginPath();
    for (const point of neighbors(cell)) {
      const adjacent = world.cellAtCoords(point.column, point.row);
      if (!adjacent || adjacent.index <= cell.index || !adjacent.things.length) continue;
      const x =
        Math.sqrt(3) * (point.column - cell.column + ((point.row & 1) - (cell.row & 1)) * 0.5);
      const y = 1.5 * (point.row - cell.row);
      const diff = Math.abs(hue - adjacent.things[0]!.genome.hue);
      if (Math.min(diff, 360 - diff) < 72) {
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(
          x * 0.3 - y * 0.22,
          y * 0.3 + x * 0.22,
          x * 0.7 + y * 0.22,
          y * 0.7 - x * 0.22,
          x,
          y,
        );
        ctx.moveTo(x * 0.5, y * 0.5);
        ctx.quadraticCurveTo(x * 0.62, y * 0.62, x * 0.7 - y * 0.12, y * 0.7 + x * 0.12);
      } else {
        ctx.moveTo(x * 0.5 - y * 0.19, y * 0.5 + x * 0.19);
        ctx.lineTo(x * 0.5 + y * 0.19, y * 0.5 - x * 0.19);
      }
    }
    if (formBehavior(dominant.genome) === "rooted") {
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3 + spread;
        const r = 0.48 + hashNoise(i, cell.index, world.seed) * 0.34;
        const x = Math.cos(angle) * r,
          y = Math.sin(angle) * r;
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(x * 0.4 - y * 0.25, y * 0.4 + x * 0.25, x, y);
        ctx.moveTo(x * 0.45 - y * 0.125, y * 0.45 + x * 0.125);
        ctx.lineTo(x * 0.78 - y * 0.29, y * 0.78 + x * 0.29);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function paintHabitat(
  ctx: CanvasRenderingContext2D,
  cell: SimulationCell,
  center: Point,
  size: number,
  time: number,
  world: Simulation,
): void {
  const { x, y } = center;
  const pool = cell.surfaceWater >= VISIBLE_SURFACE_WATER;
  const wet = pool || cell.terrain === "basin";
  const grass = size >= 30 && (pool || cell.terrain === "field") && cell.hydration > 0.26;
  const wind = pool || grass ? Math.sin(time * 0.0017 - cell.column * 0.76 + cell.row * 0.21) : 0;
  if (wet) {
    const patch = world.weather.at(cell);
    ctx.beginPath();
    const ripple = (time / 1050 + hashNoise(cell.index, 4, world.seed)) % 1;
    const width = size * (0.08 + ripple * 0.37);
    ctx.ellipse(x, y, width, width * 0.36, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(164,225,248,${(1 - ripple) * (patch.rain > 0 ? 0.72 : pool ? 0.42 : 0.19)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (pool) {
      ctx.fillStyle = `rgba(245,255,250,${0.16 + patch.sunlight * 0.44})`;
      ctx.fillRect(x - size * 0.19 + wind * size * 0.06, y - size * 0.11, size * 0.26, 1.25);
      ctx.fillRect(x + size * 0.12, y + size * 0.09, size * 0.13, 1);
    }
  }
  if (grass) {
    ctx.strokeStyle = pool ? "#acce8880" : "#aad58847";
    ctx.lineWidth = Math.max(0.85, size * 0.014);
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      const base = x + size * (0.45 + i * 0.06),
        top = y + size * 0.34;
      ctx.moveTo(base, top);
      ctx.quadraticCurveTo(
        base,
        top - size * 0.1,
        base + size * (wind * 0.08 + i * 0.08),
        top - size * (pool ? 0.32 : 0.19),
      );
    }
    ctx.stroke();
  }
  if (cell.items?.saltCrust) {
    ctx.strokeStyle = "#ffe7bc96";
    ctx.lineWidth = 1;
    ctx.beginPath();
    const growth = clamp(cell.items.saltCrust * 25, 0.25, 1);
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      ctx.moveTo(x - size * 0.38, y - size * 0.18);
      ctx.lineTo(
        x - size * 0.38 + Math.cos(angle) * growth * size * 0.24,
        y - size * 0.18 + Math.sin(angle) * growth * size * 0.24,
      );
    }
    ctx.stroke();
  }
  const form = cell.things[0];
  if (form?.phase === "ready") {
    const phase = cell.index * 2.4 + time * 0.0016;
    const age = (time / 2300 + hashNoise(cell.index, 10, world.seed)) % 1;
    ctx.fillStyle = `hsla(${form.genome.hue} 96% 79% / ${Math.sin(age * Math.PI) * 0.84})`;
    ctx.beginPath();
    ctx.arc(
      x + size * (0.48 + Math.sin(phase) * 0.19),
      y + size * (0.4 - 1.36 * age),
      Math.min(2.3, size * 0.047),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

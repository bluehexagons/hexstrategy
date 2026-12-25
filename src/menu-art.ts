import { sizeCanvas } from "./canvas-size";
import { hashNoise, valueNoise } from "./noise";
import {
  MAP_COLUMNS,
  MAP_ROWS,
  terrainAt,
  thingRotation,
  type Specimen,
  type Imprint,
} from "./simulation";
import { paintSpecimen } from "./specimen-art";

type Context = CanvasRenderingContext2D;
const turn = 2 * Math.PI;
const gardenSeed = 0x90ca78;
function makeCanvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  element.setAttribute("aria-hidden", "true");
  return element;
}

function hex(ctx: Context, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function emblem(ctx: Context, seed: number) {
  const hue = seed % 360;
  ctx.save();
  ctx.translate(23, 23);
  hex(ctx, 0, 0, 21);
  ctx.fillStyle = "#091b20";
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = `hsl(${hue} 83% 74%)`;
  ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  const spokes = 5 + (seed % 6);
  for (let i = 0; i < spokes; i++) {
    ctx.rotate(turn / spokes);
    const r = 10 + hashNoise(i, 1, seed) * 7;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(-2.4, -9);
    ctx.lineTo(0, -r);
    ctx.lineTo(2.4, -9);
    ctx.fill();
  }
  ctx.restore();
}

const THUMBNAIL_COLORS = {
  ridge: [0x99, 0x7d, 0xa0],
  field: [0x47, 0x7d, 0x6a],
  basin: [0x31, 0x7b, 0xa3],
  void: [0x08, 0x12, 0x1b],
} as const;

// Use only the summary key. Never open a save to paint the slot browser.
export function saveThumbnail(seed: number) {
  const width = MAP_COLUMNS * 2;
  const height = MAP_ROWS * 2;
  const thumb = makeCanvas(width, height);
  const ctx = thumb.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const stride = width * 4;
  for (let row = 0; row < MAP_ROWS; row++) {
    const rowOffset = row * 2 * stride;
    for (let column = 0; column < MAP_COLUMNS; column++) {
      const { terrain, elevation } = terrainAt(column, row, seed);
      const [br, bg, bb] = THUMBNAIL_COLORS[terrain];
      const alpha = Math.max(0, Math.min(1, 0.7 - elevation * 0.7));
      const inv = 1 - alpha;
      const r = Math.round(br * inv + 5 * alpha);
      const g = Math.round(bg * inv + 16 * alpha);
      const b = Math.round(bb * inv + 27 * alpha);
      const x = column * 8;
      for (let dy = 0; dy < 2; dy++) {
        const base = rowOffset + dy * stride + x;
        data[base] = r;
        data[base + 1] = g;
        data[base + 2] = b;
        data[base + 3] = 255;
        data[base + 4] = r;
        data[base + 5] = g;
        data[base + 6] = b;
        data[base + 7] = 255;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  emblem(ctx, seed);
  return thumb;
}

function light(ctx: Context, x: number, y: number, r: number, hue: number, strength: number) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, `hsla(${hue} 92% 57% / ${strength})`);
  gradient.addColorStop(1, `hsla(${hue} 86% 38% / 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function gardenForm(i: number, hue: number, temperament: number): Imprint {
  const trait = (n: number) => hashNoise(i, n, gardenSeed);
  return {
    genome: {
      hue,
      temperament,
      spread: 0.16 + trait(3) * 0.4,
      dormancy: 0.6 + trait(6),
      growthRate: 0.8 + trait(5) * 0.5,
      metabolism: 0.6 + trait(9),
      lift: trait(11),
    },
    shape: Array.from({ length: 5 + Math.floor(trait(10) * 9) }, (_, j) => ({
      x: (trait(20 + j) - 0.5) * 0.82,
      y: (trait(40 + j) - 0.5) * 0.82,
    })),
    stroke: "",
    fill: "",
    scale: 1,
    rotation: trait(2) - 0.5,
  };
}

// A separate, seeded garden. The founding bloom sends energy along the
// branches. Buds open at successive distances, release pollen, then fold.
class Garden {
  readonly ground = makeCanvas(0, 0);
  readonly blooms = Array.from({ length: 19 }, (_, i) => {
    const ring = i === 0 ? 0 : i <= 6 ? 1 : 2;
    const angle = (i * turn) / (ring === 1 ? 6 : 12) - (ring === 2 ? Math.PI / 6 : 0);
    const radius = ring === 1 ? Math.sqrt(3) : ring === 0 ? 0 : i % 2 === 0 ? 3 : Math.sqrt(12);
    const hue = i === 0 ? 156 : [86, 173, 43, 154, 193, 108][i % 6]!;
    const form = gardenForm(i, hue, i === 0 ? 0.4 : i % 5 === 2 ? 0.9 : i % 3 === 0 ? 0.6 : 0.1);
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, ring, form, hue };
  });
  private unit = 1;
  private cx = 0;
  private cy = 0;

  resize(width: number, height: number, compact: boolean) {
    sizeCanvas(this.ground, width, height);
    const ctx = this.ground.getContext("2d")!;
    ctx.resetTransform();
    const portrait = compact && width < height * 1.19;
    const u = (this.unit = Math.min(width * (portrait ? 0.165 : 0.103), height * 0.176));
    const cx = (this.cx = width * (portrait ? 0.5 : width < height * 1.19 ? 0.788 : 0.727));
    const cy = (this.cy = height * (portrait ? 0.36 : 0.48));
    ctx.fillStyle = "#071119";
    ctx.fillRect(0, 0, width, height);
    const rows = Math.ceil(height / (1.5 * u)),
      cols = Math.ceil(width / (1.73 * u));
    ctx.translate(cx, cy);
    for (let row = -rows; row <= rows; row++) {
      for (let col = -cols; col <= cols; col++) {
        const x = (col + (row & 1) * 0.5) * Math.sqrt(3) * u,
          y = row * 1.5 * u;
        const n = valueNoise(col, row, 3, gardenSeed);
        hex(ctx, x, y, u * 0.974);
        ctx.fillStyle = `hsl(${212 - n * 53} 44% ${6 + n * 10}%)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(114,228,198,${0.05 + n * 0.22})`;
        ctx.lineWidth = u * 0.009;
        ctx.stroke();
        if (hashNoise(col, row, 37) < 0.45) {
          hex(ctx, x, y, u * 0.9);
          ctx.strokeStyle = "#b3edcc10";
          ctx.stroke();
        }
      }
    }
    for (let i = 0; i < 1300; i++) {
      const x = hashNoise(i, 1, gardenSeed) * width - cx;
      const y = hashNoise(i, 2, gardenSeed) * height - cy;
      ctx.fillStyle = i % 3 ? "#a4ffe127" : "#92cab926";
      ctx.fillRect(x, y, u * 0.009, u * 0.009);
    }
    ctx.scale(u, u);
    for (const [i, b] of this.blooms.entries()) {
      const { x, y, hue, ring } = b;
      light(ctx, x, y, ring === 0 ? 2.2 : 1.28, hue, ring === 0 ? 0.43 : 0.18);
      if (!ring) continue;
      const angle = Math.atan2(y, x);
      ctx.save();
      ctx.rotate(angle);
      const radius = Math.hypot(x, y);
      for (let j = 0; j < 7; j++) {
        const d = (hashNoise(i, j, gardenSeed) - 0.5) * 0.94;
        ctx.beginPath();
        ctx.moveTo(0.17, 0);
        ctx.bezierCurveTo(0.82, d, radius * 0.72, -d, radius, 0);
        ctx.lineWidth = j === 0 ? 0.018 : 0.006;
        ctx.strokeStyle = `hsla(${hue} 82% 73% / ${j === 0 ? 0.67 : 0.23})`;
        ctx.stroke();
      }
      ctx.restore();
      if (ring === 1) {
        hex(ctx, x, y, 0.91);
        ctx.lineWidth = 0.012;
        ctx.strokeStyle = "#9afeda50";
        ctx.stroke();
      }
    }
    hex(ctx, 0, 0, 0.91);
    ctx.strokeStyle = "#b3ffe5bd";
    ctx.lineWidth = 0.016;
    ctx.stroke();
  }

  draw(ctx: Context, time: number) {
    const u = this.unit;
    ctx.drawImage(this.ground, 0, 0);
    ctx.save();
    ctx.translate(this.cx, this.cy);
    for (const [i, { x, y, form, hue, ring }] of this.blooms.entries()) {
      const age = time * 0.00038 - ring * 0.9 + i * 2.4;
      const bloom = 0.5 + 0.5 * Math.sin(age);
      const beat = Math.sin(time * 0.0018 + i);
      const size = u * (ring === 0 ? 1.71 : ring === 1 ? 0.83 + bloom * 0.44 : 0.24 + 0.54 * bloom);
      const px = x * u,
        py = y * u;
      light(ctx, px, py, size * 0.89, hue, 0.31 + beat * 0.07);
      paintSpecimen(
        ctx,
        form,
        { x: px, y: py },
        size * (1 + beat * 0.023),
        form.rotation + beat * 0.09,
        "portrait",
        1,
        beat,
      );
      if (!ring) continue;
      const t = (time * 0.00014 + i * 0.38) % 1;
      ctx.fillStyle = "#ebffcd";
      ctx.beginPath();
      ctx.arc(px * t, py * t, u * 0.016, 0, turn);
      ctx.fill();
    }
    for (let i = 0; i < 85; i++) {
      const phase = (hashNoise(i, 7, gardenSeed) + time * 0.000062) % 1;
      const angle = i * 2.4 + phase * 0.33;
      const radius = u * (0.56 + phase * 3.42);
      const x = radius * Math.cos(angle),
        y = radius * Math.sin(angle);
      const r = u * (0.006 + hashNoise(i, 8, gardenSeed) * 0.018);
      ctx.globalAlpha = Math.sin(phase * Math.PI);
      light(ctx, x, y, r * 5, 95, 0.47);
      ctx.fillStyle = "#efffb1";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, turn);
      ctx.fill();
    }
    ctx.restore();
  }
}

type Mode = "garden" | "portraits" | "off";
export class MenuArt {
  readonly portraits = new Map<HTMLCanvasElement, Specimen>();
  private garden = new Garden();
  private mode: Mode = "off";
  private frame = 0;
  private previous = 0;
  private gardenCompact?: boolean;
  private compact = matchMedia("(max-width:560px)");
  private motion = matchMedia("(prefers-reduced-motion: reduce)");
  constructor(private readonly canvas: HTMLCanvasElement) {
    const refresh = () => this.show(this.mode);
    canvas.addEventListener("contextrestored", refresh);
    this.garden.ground.addEventListener("contextrestored", () => {
      this.garden.ground.width = 0;
      refresh();
    });
    new ResizeObserver(refresh).observe(canvas);
    this.compact.addEventListener("change", refresh);
    this.motion.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  portrait(specimen: Specimen) {
    const thumb = makeCanvas(160, 160);
    thumb.className = "specimen-glyph";
    thumb.addEventListener("contextrestored", () => {
      if (this.mode === "portraits") this.show(this.mode);
    });
    this.portraits.set(thumb, specimen);
    return thumb;
  }
  clearPortraits() {
    for (const thumb of this.portraits.keys()) sizeCanvas(thumb, 0, 0);
    this.portraits.clear();
  }
  show(mode: Mode) {
    this.mode = mode;
    cancelAnimationFrame(this.frame);
    if (mode === "off") {
      // The title owns two full-screen surfaces that aren't used in play.
      sizeCanvas(this.canvas, 0, 0);
      sizeCanvas(this.garden.ground, 0, 0);
      return;
    }
    if (document.hidden) return;
    if (mode === "garden") {
      const ratio = Math.min(
        2,
        window.devicePixelRatio,
        Math.sqrt(2600000 / Math.max(1, this.canvas.clientWidth * this.canvas.clientHeight)),
      );
      const w = Math.round(this.canvas.clientWidth * ratio),
        h = Math.round(this.canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (
        w !== this.garden.ground.width ||
        h !== this.garden.ground.height ||
        this.gardenCompact !== this.compact.matches
      ) {
        this.gardenCompact = this.compact.matches;
        sizeCanvas(this.canvas, w, h);
        this.garden.resize(w, h, this.compact.matches);
      }
    }
    this.draw(this.motion.matches ? 0 : performance.now());
    if (!this.motion.matches && (mode === "garden" || this.portraits.size))
      this.frame = requestAnimationFrame(this.animate);
  }
  private animate = (time: number) => {
    if (time - this.previous >= 1000 / 24) {
      this.previous = time;
      this.draw(time);
    }
    this.frame = requestAnimationFrame(this.animate);
  };
  private draw(time: number) {
    if (this.mode === "garden") this.garden.draw(this.canvas.getContext("2d")!, time);
    else
      for (const [thumb, { form, number }] of this.portraits) {
        const ctx = thumb.getContext("2d")!;
        const beat = Math.sin(time * 0.002 + number);
        ctx.clearRect(0, 0, 160, 160);
        light(ctx, 80, 80, 80, form.genome.hue, 0.42);
        paintSpecimen(
          ctx,
          form,
          { x: 80, y: 80 },
          118 + beat * 4,
          thingRotation(form, 1) + beat * 0.09,
          "portrait",
          1,
          beat,
        );
      }
  }
}

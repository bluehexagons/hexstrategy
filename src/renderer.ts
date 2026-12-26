import type { Soundscape } from "./ambience";
import { sizeCanvas } from "./canvas-size";
import {
  collectibleForm,
  generatorProgress,
  releasableCacheEnergy,
  thingProgress,
  thingRotation,
  thingScale,
  TICK_MS,
  VISIBLE_SURFACE_WATER,
  type Generator,
  type Imprint,
  type Mote,
  type PlantingMatch,
  type Simulation,
  type SimulationCell,
  type Terrain,
  type Thing,
  type WorldEventKind,
} from "./simulation";
import { hexKey, neighbors, type HexCoordinate } from "./hex";
import { clamp, hashNoise } from "./noise";
import { engrave, terrainInk, traceContours } from "./landscape";
import { paintColony, paintHabitat } from "./ecology-art";
import { paintSpecimen } from "./specimen-art";
import {
  HEAVY_RAIN,
  WEATHER_LABELS,
  WEATHER_PATCH_SIZE,
  weatherCondition,
  type WeatherCondition,
} from "./weather";
import { WORLD_ITEM_KINDS } from "./world-items";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface CameraState {
  readonly zoomPercent: number;
  readonly zoomFraction: number;
  readonly hexSize: number;
}

export interface CameraPosition {
  readonly center: Point;
  readonly zoom: number;
}

export interface ViewBounds {
  readonly minimumColumn: number;
  readonly maximumColumn: number;
  readonly minimumRow: number;
  readonly maximumRow: number;
}

const SQRT_THREE = Math.sqrt(3);
const MINIMUM_HEX_SIZE = 7;
const STARTING_HEX_SIZE = 21;
const MAXIMUM_HEX_SIZE = 148;
const STARTING_ZOOM = 3.2;
const MAX_BOARD_PIXELS = 4_200_000;
const MAX_LAYER_SIDE = 4096;
const MAX_TERRAIN_MARGIN = 144;
const ZOOM_SETTLE_MS = 120;
const MAX_CACHED_ZOOM_SCALE = 1.28;
const ENERGIZED_BUCKETS = 24;
const ENERGIZED_MIN_ENERGY = 0.08 + 0.004 / 0.21;
const ENERGIZED_STYLES = Array.from({ length: ENERGIZED_BUCKETS }, (_, index) => {
  const alpha = ((index + 0.5) / ENERGIZED_BUCKETS) * (0.92 * 0.21);
  return `rgba(110, 198, 174, ${alpha.toFixed(4)})`;
});
const HEX_BATCH_SIZE = 64;
const DETAIL_HEX_SIZE = 9;
const SPECIMEN_LAYOUTS = [
  { scale: 1, offsets: [{ x: 0, y: 0 }] },
  {
    scale: 0.55,
    offsets: [
      { x: -0.31, y: 0 },
      { x: 0.31, y: 0 },
    ],
  },
  {
    scale: 0.49,
    offsets: [
      { x: 0, y: -0.34 },
      { x: -0.3, y: 0.23 },
      { x: 0.3, y: 0.23 },
    ],
  },
] as const;
const HEX_CORNERS = Array.from({ length: 6 }, (_, index) => {
  const angle = (Math.PI / 180) * (60 * index - 30);
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
const MOTE_DIRECTIONS = Array.from({ length: 6 }, (_, direction) => {
  const angle = (direction / 6) * Math.PI * 2;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
});
const TERRAIN_COLORS: Readonly<
  Record<Terrain, { readonly stroke: string; readonly overview: string }>
> = {
  field: { stroke: "#2b3836", overview: "#263532" },
  basin: { stroke: "#2a414b", overview: "#28515d" },
  ridge: { stroke: "#3d3547", overview: "#473b52" },
  void: { stroke: "#1b2529", overview: "#0e1417" },
};
const SELECTION_COLOR = "#c1e68a";
const INSPECTION_COLOR = "#91d8d0";
const EVENT_DURATION_MS = 720;
const SELECTION_DURATION_MS = 260;
const MAX_PRIMARY_EFFECTS = 72;
const MAX_DETAIL_EFFECTS = 24;
interface EventStyle {
  readonly color: string;
  readonly shape: "rise" | "sink" | "burst" | "wave" | "flow" | "diamond";
  readonly detail?: true;
  readonly delay?: number;
  readonly lane?: number;
}
const EVENT_STYLES: Record<WorldEventKind, EventStyle> = {
  seed: { color: "#b8df8c", shape: "rise" },
  collect: { color: "#b4def4", shape: "rise" },
  clear: { color: "#d5a899", shape: "sink" },
  "cache-drop": { color: "#f4cc78", shape: "burst" },
  "cache-release": { color: "#f4cc78", shape: "wave" },
  pulse: { color: "#91e8de", shape: "wave" },
  mature: { color: "#dde59c", shape: "burst" },
  "mature-pulse": { color: "#91e8de", shape: "wave" },
  "egg-laid": { color: "#e6bbea", shape: "diamond" },
  hatch: { color: "#e6bbea", shape: "rise" },
  "pod-formed": { color: "#a6d6ed", shape: "diamond" },
  "pod-drift": { color: "#a6d6ed", shape: "flow" },
  pod: { color: "#a6d6ed", shape: "burst" },
  "fruit-grown": { color: "#edad7c", shape: "rise" },
  "fruit-eaten": { color: "#edad7c", shape: "sink" },
  "husk-drop": { color: "#d6b18d", shape: "diamond" },
  decay: { color: "#b39778", shape: "sink" },
  "litter-drift": { color: "#c0a78d", shape: "flow", detail: true },
  landing: { color: "#cce3ed", shape: "burst", delay: 0.25, detail: true },
  splash: { color: "#a6d9f4", shape: "wave", delay: 0.25 },
  "mote-release": { color: "#b1e5df", shape: "diamond" },
  "mote-trait": { color: "#dceca6", shape: "diamond" },
  "mote-feed": { color: "#a3dae0", shape: "rise", detail: true },
  "mote-fade": { color: "#a8c0cf", shape: "sink", detail: true },
  "mote-settle": { color: "#b8df8c", shape: "diamond" },
  "pool-deep": { color: "#8dc2ea", shape: "wave", detail: true },
  "salt-form": { color: "#ddcfad", shape: "diamond", detail: true },
  "salt-wash": { color: "#aec9d5", shape: "sink", detail: true },
  "flux-release": { color: "#a1dce1", shape: "burst" },
  pollen: { color: "#f6b8ed", shape: "flow" },
  exchange: { color: "#ffce72", shape: "flow", lane: 1 },
  "energy-flow": { color: "#a1dce1", shape: "flow", lane: -1 },
  "water-flow": { color: "#8ec4f4", shape: "flow", lane: 1 },
};

interface EventEffect {
  readonly kind: WorldEventKind;
  readonly cell: HexCoordinate;
  readonly target?: HexCoordinate;
  readonly startedAt: number;
}

export const HYDRATION_COLORS = ["#4a3024", "#574638", "#435963", "#386e87", "#549ab0"] as const;
const HYDRATION_RGB: readonly (readonly [number, number, number])[] = [
  [0x4a, 0x30, 0x24],
  [0x57, 0x46, 0x38],
  [0x43, 0x59, 0x63],
  [0x38, 0x6e, 0x87],
  [0x54, 0x9a, 0xb0],
];
export const WEATHER_SWATCHES = {
  "extreme-heat": { label: WEATHER_LABELS["extreme-heat"], color: "#935832" },
  "broken-cloud": { label: WEATHER_LABELS["broken-cloud"], color: "#505447" },
  cloudy: { label: WEATHER_LABELS.cloudy, color: "#364954" },
  "dense-cloud": { label: WEATHER_LABELS["dense-cloud"], color: "#252a35" },
  rain: { label: WEATHER_LABELS.rain, color: "#2b6587" },
  "heavy-rain": { label: WEATHER_LABELS["heavy-rain"], color: "#498fb3" },
} as const satisfies Record<WeatherCondition, { label: string; color: string }>;
const WEATHER_COLORS = [
  WEATHER_SWATCHES["extreme-heat"].color,
  WEATHER_SWATCHES["broken-cloud"].color,
  WEATHER_SWATCHES.cloudy.color,
  WEATHER_SWATCHES["dense-cloud"].color,
  WEATHER_SWATCHES.rain.color,
  WEATHER_SWATCHES["heavy-rain"].color,
] as const;
const WEATHER_CONDITION_INDEX: Readonly<Record<WeatherCondition, number>> = {
  "extreme-heat": 0,
  "broken-cloud": 1,
  cloudy: 2,
  "dense-cloud": 3,
  rain: 4,
  "heavy-rain": 5,
};
export type MapLayer = "terrain" | "hydration" | "weather";

type ObjectMarker =
  | NonNullable<SimulationCell["landmark"]>
  | (typeof WORLD_ITEM_KINDS)[number]
  | "cache";
const OBJECT_MARKERS: Record<
  ObjectMarker,
  {
    color: string;
    offset: readonly [number, number];
    outline: readonly (readonly [number, number])[];
  }
> = {
  outcrop: {
    color: "#b0a69c",
    offset: [-0.43, 0.3],
    outline: [
      [-1, 0.65],
      [-0.55, -0.35],
      [0.25, -1],
      [1, 0.15],
      [0.65, 0.65],
    ],
  },
  "seep-stone": {
    color: "#83d6c9",
    offset: [-0.43, 0.3],
    outline: [
      [0, -1],
      [0.8, 0],
      [0, 1],
      [-0.8, 0],
    ],
  },
  cache: {
    color: "#f3cd70",
    offset: [0.43, 0.3],
    outline: [
      [-1, 0],
      [-0.5, -0.62],
      [0.5, -0.62],
      [1, 0],
      [0.5, 0.62],
      [-0.5, 0.62],
    ],
  },
  fruit: {
    color: "#f39c72",
    offset: [-0.41, -0.37],
    outline: [
      [-1, -0.2],
      [-0.48, -0.76],
      [-0.05, -0.6],
      [0.34, -1],
      [0.38, -0.52],
      [0.94, -0.35],
      [0.85, 0.42],
      [0.38, 0.85],
      [-0.41, 0.82],
      [-0.91, 0.36],
    ],
  },
  egg: {
    color: "#e9caf7",
    offset: [0.41, -0.37],
    outline: [
      [0, -1],
      [0.47, -0.65],
      [0.82, 0.23],
      [0.62, 0.77],
      [0, 1],
      [-0.62, 0.77],
      [-0.82, 0.23],
      [-0.47, -0.65],
    ],
  },
  pod: {
    color: "#9aceff",
    offset: [0, -0.71],
    outline: [
      [-1, -0.08],
      [-0.45, -0.56],
      [0.6, -0.54],
      [1, -0.32],
      [0.63, 0.54],
      [-0.5, 0.65],
    ],
  },
  husk: {
    color: "#c7a069",
    offset: [-0.61, -0.02],
    outline: [
      [-1, -0.64],
      [0, -0.35],
      [1, -0.64],
      [0.7, 0.65],
      [0, 1],
      [-0.7, 0.65],
    ],
  },
  litter: {
    color: "#b4997a",
    offset: [0, 0.66],
    outline: [
      [-1, 0.36],
      [-0.64, -0.52],
      [-0.18, -0.12],
      [0.16, -0.78],
      [0.48, -0.28],
      [0.67, -0.36],
      [1, 0.36],
    ],
  },
  saltCrust: {
    color: "#eef2d0",
    offset: [0.61, -0.02],
    outline: [
      [-1, 0.7],
      [-0.5, -0.6],
      [0.01, -0.18],
      [0.59, -1],
      [1, 0.34],
      [0.45, 0.75],
    ],
  },
};

function hydrationBand(hydration: number): number {
  return Math.min(HYDRATION_COLORS.length - 1, Math.floor(hydration * HYDRATION_COLORS.length));
}

function traceObject(
  paths: Map<ObjectMarker, Path2D>,
  kind: ObjectMarker,
  center: Point,
  hexSize: number,
): void {
  const { offset, outline } = OBJECT_MARKERS[kind];
  let path = paths.get(kind);
  if (!path) {
    path = new Path2D();
    paths.set(kind, path);
  }
  const x = center.x + offset[0] * hexSize;
  const y = center.y + offset[1] * hexSize;
  const size = hexSize * 0.2;
  const [firstX, firstY] = outline[0]!;
  path.moveTo(x + firstX * size, y + firstY * size);
  for (let index = 1; index < outline.length; index += 1) {
    const [dx, dy] = outline[index]!;
    path.lineTo(x + dx * size, y + dy * size);
  }
  path.closePath();
}

interface TerrainView {
  readonly world: Simulation;
  readonly hexSize: number;
  readonly origin: Point;
  readonly surface: TerrainSurface;
  readonly tiles: readonly { cell: SimulationCell; center: Point }[];
}

interface TerrainSurface {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly coversMap: boolean;
}

interface RenderScene {
  readonly terrain: TerrainView;
  readonly tick: number;
  readonly ground: HTMLCanvasElement;
  readonly objectPaths: ReadonlyMap<ObjectMarker, Path2D>;
  readonly features: readonly SimulationCell[];
  readonly habitats: readonly SimulationCell[];
  readonly arrivals: readonly SimulationCell[];
  readonly lean: ReadonlyMap<number, number>;
  readonly links: readonly { source: SimulationCell; target: SimulationCell; amount: number }[];
}

function sameBounds(a: ViewBounds | null, b: ViewBounds): boolean {
  return (
    a?.minimumColumn === b.minimumColumn &&
    a.maximumColumn === b.maximumColumn &&
    a.minimumRow === b.minimumRow &&
    a.maximumRow === b.maximumRow
  );
}

export function calculateHexSize(
  width: number,
  height: number,
  boardWidth: number,
  boardHeight: number,
): number {
  const shortestSide = Math.max(0, Math.min(width, height));
  const padding = Math.min(38, Math.max(14, shortestSide * 0.06));
  const availableWidth = Math.max(1, width - padding * 2);
  const availableHeight = Math.max(1, height - padding * 2);
  return Math.max(1, Math.min(availableWidth / boardWidth, availableHeight / boardHeight));
}

export function isPointInHex(point: Point, center: Point, radius: number): boolean {
  const horizontalDistance = Math.abs(point.x - center.x);
  const verticalDistance = Math.abs(point.y - center.y);
  return (
    horizontalDistance <= (SQRT_THREE / 2) * radius &&
    SQRT_THREE * verticalDistance + horizontalDistance <= SQRT_THREE * radius
  );
}

export class BoardRenderer {
  private readonly context: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private terrainMargin = 0;
  private hexSize = 18;
  private zoomSettleAt = 0;
  private fitSize = 8;
  private mapWidth = 0;
  private mapHeight = 0;
  private origin: Point = { x: 0, y: 0 };
  private initialized = false;
  private readonly terrainLayer = document.createElement("canvas");
  private readonly groundLayer = document.createElement("canvas");
  private mapLayer: MapLayer = "terrain";
  private overlayTerrain: TerrainView | null = null;
  private overlayLayer: MapLayer | null = null;
  private overlayState = new Uint8Array(0);
  private weatherConditionBands = new Uint8Array(0);
  private readonly weatherLayer = document.createElement("canvas");
  private weatherPixels: ImageData | null = null;
  private weatherWorld: Simulation | null = null;
  private weatherTick = -1;
  private terrainView: TerrainView | null = null;
  private scene: RenderScene | null = null;
  private selectionCue?: { key: string; startedAt: number };
  private readonly detailEffects = new Map<string, EventEffect>();
  private readonly primaryEffects = new Map<string, EventEffect>();
  private readonly overviewTerrain = document.createElement("canvas");
  private readonly overviewHydration = document.createElement("canvas");
  private overviewHydrationPixels: ImageData | null = null;
  private readonly lostLayers = new Set<HTMLCanvasElement>();
  private overviewSeed = -1;
  private readonly overviewLayer = document.createElement("canvas");
  private overviewWorld: Simulation | null = null;
  private overviewTick = -1;
  private overviewView: ViewBounds | null = null;
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly requestRedraw: () => void,
  ) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D rendering is unavailable");
    this.context = context;
    for (const layer of [
      canvas,
      this.terrainLayer,
      this.groundLayer,
      this.weatherLayer,
      this.overviewLayer,
      this.overviewTerrain,
      this.overviewHydration,
    ]) {
      layer.addEventListener("contextlost", () => this.lostLayers.add(layer));
      layer.addEventListener("contextrestored", () => {
        this.lostLayers.delete(layer);
        this.restoreGraphics();
      });
    }
  }

  // Restored canvases have empty pixels and default drawing state, even if
  // their dimensions and the simulation tick haven't changed.
  restoreGraphics(): void {
    this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.terrainView = null;
    this.weatherWorld = null;
    this.overviewSeed = -1;
    this.overviewView = null;
    this.invalidateWorld();
    this.requestRedraw();
  }

  get camera(): CameraState {
    return {
      zoomPercent: Math.round((this.hexSize / this.fitSize) * 100),
      zoomFraction:
        Math.log(this.hexSize / MINIMUM_HEX_SIZE) / Math.log(MAXIMUM_HEX_SIZE / MINIMUM_HEX_SIZE),
      hexSize: this.hexSize,
    };
  }

  get position(): CameraPosition {
    return {
      center: {
        x: (this.width / 2 - this.origin.x) / this.hexSize,
        y: (this.height / 2 - this.origin.y) / this.hexSize,
      },
      zoom: this.hexSize / this.fitSize,
    };
  }

  restorePosition({ center, zoom }: CameraPosition): void {
    this.finishZoom();
    this.hexSize = this.clampHexSize(this.fitSize * zoom);
    this.centerAt(center);
  }

  resize(simulation: Simulation): boolean {
    const bounds = this.canvas.getBoundingClientRect();
    const width = Math.max(bounds.width, 1);
    const height = Math.max(bounds.height, 1);
    const margin = Math.min(MAX_TERRAIN_MARGIN, Math.ceil(Math.min(width, height) * 0.2));
    // Include overscan when limiting texture dimensions. Very large windows
    // may need less than one backing pixel per CSS pixel.
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(MAX_BOARD_PIXELS / (width * height)),
      (MAX_LAYER_SIDE - 2) / (Math.max(width, height) + 2 * margin),
    );
    const board = this.boardBounds(simulation);
    const mapWidth = board.width - SQRT_THREE;
    const mapHeight = board.height - 2;
    // Showing the game can notify the observer after startWorld has already sized the canvas.
    if (
      this.initialized &&
      width === this.width &&
      height === this.height &&
      ratio === this.ratio &&
      mapWidth === this.mapWidth &&
      mapHeight === this.mapHeight
    ) {
      return false;
    }

    const previousPosition = this.initialized ? this.position : null;
    this.finishZoom();
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.terrainMargin = margin;
    sizeCanvas(
      this.canvas,
      Math.max(1, Math.round(width * ratio)),
      Math.max(1, Math.round(height * ratio)),
    );
    this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.terrainView = null;
    this.invalidateWorld();

    this.fitSize = calculateHexSize(this.width, this.height, board.width, board.height);
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    if (previousPosition) this.centerAt(previousPosition.center);
    else this.resetCamera();
    this.initialized = true;
    return true;
  }

  invalidateWorld(): void {
    this.scene = null;
    this.overlayTerrain = null;
    this.overlayLayer = null;
    this.overviewWorld = null;
  }

  setMapLayer(layer: MapLayer): void {
    if (this.mapLayer === layer) return;
    this.mapLayer = layer;
    this.invalidateWorld();
  }

  resetCamera(): void {
    this.finishZoom();
    this.hexSize = this.clampHexSize(Math.max(this.fitSize * STARTING_ZOOM, STARTING_HEX_SIZE));
    this.centerAt({ x: this.mapWidth / 2, y: this.mapHeight / 2 });
  }

  centerOn(coordinate: HexCoordinate): void {
    this.finishZoom();
    this.centerAt(this.rawCenter(coordinate));
  }

  private centerAt(center: Point): void {
    this.setOrigin(
      this.width / 2 - center.x * this.hexSize,
      this.height / 2 - center.y * this.hexSize,
    );
  }

  keepCellInView(coordinate: HexCoordinate): void {
    const { x, y } = this.center(coordinate);
    const insetX = Math.min(48, this.width / 3);
    const insetY = Math.min(72, this.height / 3);
    this.panBy(
      Math.max(insetX, Math.min(x, this.width - insetX)) - x,
      Math.max(insetY, Math.min(y, this.height - insetY)) - y,
    );
  }

  panBy(horizontal: number, vertical: number): void {
    this.setOrigin(this.origin.x + horizontal, this.origin.y + vertical);
  }

  private setOrigin(x: number, y: number): void {
    const midX = this.width / 2;
    const midY = this.height / 2;
    this.origin = {
      x: Math.max(midX - this.mapWidth * this.hexSize, Math.min(x, midX)),
      y: Math.max(midY - this.mapHeight * this.hexSize, Math.min(y, midY)),
    };
  }

  zoomAt(factor: number, center: Point, gestureTime?: number): boolean {
    const previousSize = this.hexSize;
    const nextSize = this.clampHexSize(previousSize * factor);
    if (nextSize === previousSize) return false;
    this.zoomSettleAt = gestureTime === undefined ? 0 : gestureTime + ZOOM_SETTLE_MS;
    const worldX = (center.x - this.origin.x) / previousSize;
    const worldY = (center.y - this.origin.y) / previousSize;
    this.hexSize = nextSize;
    this.setOrigin(center.x - worldX * nextSize, center.y - worldY * nextSize);
    return true;
  }

  finishZoom(): void {
    this.zoomSettleAt = 0;
  }

  needsZoomRedraw(time: number): boolean {
    return this.hasPendingZoomRedraw && time >= this.zoomSettleAt;
  }

  private get boardUnavailable(): boolean {
    return (
      this.lostLayers.has(this.canvas) ||
      this.lostLayers.has(this.terrainLayer) ||
      this.lostLayers.has(this.groundLayer) ||
      this.lostLayers.has(this.weatherLayer)
    );
  }

  get hasPendingZoomRedraw(): boolean {
    return (
      !this.boardUnavailable &&
      this.terrainView !== null &&
      this.terrainView.hexSize !== this.hexSize
    );
  }

  relativePosition(cell: HexCoordinate): Point {
    return this.relativePoint(this.center(cell));
  }

  private relativePoint(point: Point): Point {
    return { x: (2 * point.x) / this.width - 1, y: (2 * point.y) / this.height - 1 };
  }

  // Report the visible endpoint (viewport edges at ±1) and the delay before
  // its animated mark appears. Reduced motion shows the mark immediately.
  showEvent(
    kind: WorldEventKind,
    cell: HexCoordinate,
    time: number,
    target?: HexCoordinate,
  ): (Point & { delayMs: number }) | undefined {
    const detail = EVENT_STYLES[kind].detail;
    if (detail && this.hexSize < DETAIL_HEX_SIZE) return undefined;
    let point = this.center(cell);
    if (!this.isVisible(point)) {
      if (!target) return undefined;
      point = this.center(target);
      if (!this.isVisible(point)) return undefined;
    }
    const effects = detail ? this.detailEffects : this.primaryEffects;
    const key = `${kind}:${hexKey(cell)}${target ? `>${hexKey(target)}` : ""}`;
    effects.delete(key);
    if (effects.size >= (detail ? MAX_DETAIL_EFFECTS : MAX_PRIMARY_EFFECTS)) {
      effects.delete(effects.keys().next().value!);
    }
    effects.set(key, { kind, cell, target, startedAt: time });
    return {
      x: (2 * point.x) / this.width - 1,
      y: (2 * point.y) / this.height - 1,
      delayMs: (EVENT_STYLES[kind].delay ?? 0) * EVENT_DURATION_MS,
    };
  }

  highlightSelection(key: string, time: number): void {
    this.selectionCue = { key, startedAt: time };
  }

  clearEvents(): void {
    this.selectionCue = undefined;
    this.detailEffects.clear();
    this.primaryEffects.clear();
  }

  get hasPendingEffects(): boolean {
    return (
      !this.boardUnavailable &&
      (!!this.selectionCue || this.detailEffects.size > 0 || this.primaryEffects.size > 0)
    );
  }

  effectsNeedRedraw(time: number, reducedMotion: boolean): boolean {
    if (!this.hasPendingEffects) return false;
    if (!reducedMotion || this.selectionCue) return true;
    const detail = this.detailEffects.values().next().value?.startedAt ?? Infinity;
    const primary = this.primaryEffects.values().next().value?.startedAt ?? Infinity;
    return time >= Math.min(detail, primary) + EVENT_DURATION_MS;
  }

  draw(
    simulation: Simulation,
    hoveredKey: string | null,
    time: number,
    inspectedKey?: string,
    inspectedUnit?: Thing | Mote,
    reducedMotion = false,
    matches?: ReadonlyMap<number, PlantingMatch>,
  ): void {
    const context = this.context;
    if (this.boardUnavailable) return;
    // Pausing freezes world time. Keep sampling that pose on repaints.
    const animate = !reducedMotion;
    const tickFraction = animate ? simulation.tickFraction : 0;
    const worldTime = (simulation.ticks + tickFraction) * TICK_MS;
    const sourceRate = simulation.sourceRate;
    const scene = this.sceneFor(simulation, time);
    // Keep the last complete frame until the replacement ground is ready.
    context.clearRect(0, 0, this.width, this.height);
    const terrain = scene.terrain;
    const scale = this.hexSize / terrain.hexSize;
    const offset = this.groundOffset(terrain, scale);
    context.drawImage(
      scene.ground,
      (scale === 1 ? Math.round(offset.x) : offset.x) / this.ratio,
      (scale === 1 ? Math.round(offset.y) : offset.y) / this.ratio,
      (scene.ground.width * scale) / this.ratio,
      (scene.ground.height * scale) / this.ratio,
    );

    if (this.mapLayer === "terrain") this.drawRain(simulation, animate ? worldTime : 0);

    for (const cell of scene.habitats) {
      const center = this.center(cell);
      if (this.isVisible(center))
        paintHabitat(context, cell, center, this.hexSize, animate ? worldTime : 0, simulation);
    }

    // Draw marks in layers so each can visit just the cells that need it.
    for (const cell of scene.features) {
      const center = this.center(cell);
      if (this.isVisible(center)) this.drawCellEffects(cell, center);
    }
    if (matches)
      this.drawPlantingMatches(matches, inspectedKey ?? hoveredKey, simulation.selectedKeys);
    const cue = this.selectionCue;
    if (cue) {
      const age = Math.max(0, time - cue.startedAt) / SELECTION_DURATION_MS;
      const cell = simulation.cellAt(cue.key);
      if (reducedMotion || age >= 1 || !cell || !simulation.selectedKeys.has(cue.key)) {
        this.selectionCue = undefined;
      } else {
        context.save();
        context.globalAlpha = 0.72 * (1 - age);
        context.strokeStyle = SELECTION_COLOR;
        context.lineWidth = 1.5;
        this.hexPath(context, this.center(cell), this.hexSize * (0.91 + 0.4 * (1 - age) ** 2));
        context.stroke();
        context.restore();
      }
    }
    for (const key of simulation.selectedKeys) {
      const cell = simulation.cellAt(key);
      if (!cell) continue;
      const center = this.center(cell);
      if (this.isVisible(center)) this.drawCellFocus(center, "selected");
    }
    const focusKey = inspectedKey ?? hoveredKey;
    const focused =
      focusKey &&
      (inspectedKey || !simulation.selectedKeys.has(focusKey)) &&
      simulation.cellAt(focusKey);
    if (focused) {
      const center = this.center(focused);
      if (this.isVisible(center))
        this.drawCellFocus(center, inspectedKey ? "inspected" : "hovered");
    }
    for (const { source, target, amount } of scene.links) {
      const from = this.center(source);
      const to = this.center(target);
      if (this.isVisible(from) || this.isVisible(to))
        this.drawEnergyLink(from, to, amount, animate ? worldTime : 0);
    }

    for (const cell of scene.features) {
      const center = this.center(cell);
      if (!this.isVisible(center)) continue;
      if (cell.generator) {
        const phase = worldTime / 430 + cell.index;
        const pulse = animate ? (Math.sin(phase) + 1) / 2 : 0.5;
        this.drawGenerator(cell.generator, center, tickFraction, sourceRate, pulse);
      }
      for (const imprint of cell.imprints) this.drawImprint(imprint, center);
      if (cell.things.length > 0) {
        this.drawThings(
          cell,
          center,
          tickFraction,
          animate ? simulation.ticks : undefined,
          scene.lean.get(cell.index) ?? 0,
          inspectedUnit,
        );
      }
    }
    if (animate) {
      for (const cell of scene.arrivals) {
        const center = this.center(cell);
        if (!this.isVisible(center))
          this.drawThings(
            cell,
            center,
            tickFraction,
            simulation.ticks,
            scene.lean.get(cell.index) ?? 0,
            inspectedUnit,
          );
      }
    }
    this.drawMotes(simulation, animate ? tickFraction : 1, inspectedUnit);
    if (scene.objectPaths.size > 0) this.drawObjectMarkers(scene, scale);
    this.drawEventEffects(time, reducedMotion);
  }

  drawOverview(
    overview: HTMLCanvasElement,
    simulation: Simulation,
    size?: { readonly width: number; readonly height: number },
  ): void {
    if (
      this.lostLayers.has(this.overviewLayer) ||
      this.lostLayers.has(this.overviewTerrain) ||
      this.lostLayers.has(this.overviewHydration) ||
      this.lostLayers.has(this.weatherLayer)
    )
      return;
    const bounds = size ?? overview.getBoundingClientRect();
    const width = Math.max(1, bounds.width);
    const height = Math.max(1, bounds.height);
    const pixelWidth = Math.max(1, Math.round(width * this.ratio));
    const pixelHeight = Math.max(1, Math.round(height * this.ratio));
    const view = this.viewBounds(simulation);
    const refresh =
      simulation !== this.overviewWorld ||
      simulation.ticks !== this.overviewTick ||
      this.overviewLayer.width !== pixelWidth ||
      this.overviewLayer.height !== pixelHeight;
    const resized = overview.width !== pixelWidth || overview.height !== pixelHeight;
    if (!refresh && !resized && sameBounds(this.overviewView, view)) return;
    if (refresh) {
      sizeCanvas(this.overviewLayer, pixelWidth, pixelHeight);
      this.paintOverviewBase(simulation, width, height);
      this.overviewWorld = simulation;
      this.overviewTick = simulation.ticks;
    }
    if (resized) sizeCanvas(overview, pixelWidth, pixelHeight);
    const context = overview.getContext("2d");
    if (!context) return;
    this.overviewView = view;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.drawImage(this.overviewLayer, 0, 0, pixelWidth / this.ratio, pixelHeight / this.ratio);

    if (view.minimumColumn > view.maximumColumn || view.minimumRow > view.maximumRow) return;
    const cellWidth = width / simulation.columns;
    const cellHeight = height / simulation.rows;
    const x = Math.round(view.minimumColumn * cellWidth);
    const y = Math.round(view.minimumRow * cellHeight);
    const viewWidth = Math.max(1, Math.round((view.maximumColumn + 1) * cellWidth) - x);
    const viewHeight = Math.max(1, Math.round((view.maximumRow + 1) * cellHeight) - y);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect(x, y, viewWidth, viewHeight);
    context.fillStyle = "rgba(6, 10, 12, 0.27)";
    context.fill("evenodd");
    context.strokeStyle = SELECTION_COLOR;
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, Math.max(1, viewWidth - 1), Math.max(1, viewHeight - 1));
  }

  private paintOverviewBase(simulation: Simulation, width: number, height: number): void {
    const context = this.overviewLayer.getContext("2d");
    if (!context) return;
    context.resetTransform();
    context.clearRect(0, 0, this.overviewLayer.width, this.overviewLayer.height);
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.fillStyle = "rgba(5, 9, 10, 0.92)";
    context.fillRect(0, 0, width, height);

    const cellWidth = width / simulation.columns;
    const cellHeight = height / simulation.rows;
    if (this.mapLayer === "hydration") {
      this.paintOverviewHydration(context, simulation, width, height);
    } else if (this.mapLayer === "weather") {
      const { columns, patches } = simulation.weather;
      const patchWidth = cellWidth * WEATHER_PATCH_SIZE;
      const patchHeight = cellHeight * WEATHER_PATCH_SIZE;
      for (const [index, patch] of patches.entries()) {
        context.fillStyle = WEATHER_SWATCHES[weatherCondition(patch)].color;
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = Math.round(column * patchWidth);
        const y = Math.round(row * patchHeight);
        const right = Math.round((column + 1) * patchWidth);
        const bottom = Math.round((row + 1) * patchHeight);
        context.fillRect(x, y, right - x, bottom - y);
      }
    } else {
      this.paintOverviewTerrain(context, simulation, width, height);
    }

    for (const cell of simulation.cells.values()) {
      if (cell.generator) {
        context.fillStyle = "#f0d35f";
        context.fillRect(
          cell.column * cellWidth,
          cell.row * cellHeight,
          Math.max(1, cellWidth),
          Math.max(1, cellHeight),
        );
      }
      if (cell.things.length > 0) {
        context.fillStyle = collectibleForm(cell) ? "#dce8c7" : "#63dfd6";
        context.fillRect(
          cell.column * cellWidth,
          cell.row * cellHeight,
          Math.max(1.2, cellWidth),
          Math.max(1.2, cellHeight),
        );
      }
    }
  }

  private paintOverviewHydration(
    context: CanvasRenderingContext2D,
    simulation: Simulation,
    width: number,
    height: number,
  ): void {
    const layer = this.overviewHydration;
    const { columns, rows } = simulation;
    if (layer.width !== columns) layer.width = columns;
    if (layer.height !== rows) layer.height = rows;
    const layerContext = layer.getContext("2d");
    if (!layerContext) return;
    if (
      this.overviewHydrationPixels?.width !== columns ||
      this.overviewHydrationPixels.height !== rows
    ) {
      this.overviewHydrationPixels = layerContext.createImageData(columns, rows);
    }
    const pixels = this.overviewHydrationPixels;
    const data = pixels.data;
    data.fill(0);
    for (const cell of simulation.cells.values()) {
      if (!cell.buildable) continue;
      const [r, g, b] = HYDRATION_RGB[hydrationBand(cell.hydration)]!;
      const offset = (cell.row * columns + cell.column) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
    layerContext.putImageData(pixels, 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(layer, 0, 0, width, height);
    context.imageSmoothingEnabled = true;
  }

  private paintOverviewTerrain(
    context: CanvasRenderingContext2D,
    simulation: Simulation,
    width: number,
    height: number,
  ): void {
    if (this.overviewSeed !== simulation.seed) {
      const terrain = this.overviewTerrain;
      terrain.width = simulation.columns;
      terrain.height = simulation.rows;
      const terrainContext = terrain.getContext("2d");
      if (terrainContext) {
        for (const cell of simulation.cells.values()) {
          terrainContext.fillStyle = TERRAIN_COLORS[cell.terrain].overview;
          terrainContext.fillRect(cell.column, cell.row, 1, 1);
        }
      }
      this.overviewSeed = simulation.seed;
    }
    context.imageSmoothingEnabled = false;
    context.drawImage(this.overviewTerrain, 0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.drawImage(this.weatherTint(simulation), 0, 0, width, height);
  }

  cellAtPoint(simulation: Simulation, x: number, y: number): SimulationCell | null {
    const { column, row } = this.coordinateAtPoint(x, y);
    const cell = simulation.cellAtCoords(column, row);
    return cell && isPointInHex({ x, y }, this.center(cell), this.hexSize) ? cell : null;
  }

  cellsAlongDrag(simulation: Simulation, start: Point, end: Point): SimulationCell[] {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    // Pointer events can be many hexes apart. Sample in board units so the
    // brush stays continuous even at the smallest zoom.
    const steps = Math.ceil(Math.hypot(dx, dy) / (this.hexSize / 3));
    const cells: SimulationCell[] = [];
    for (let i = 1; i <= steps; i++) {
      const cell = this.cellAtPoint(
        simulation,
        start.x + dx * (i / steps),
        start.y + dy * (i / steps),
      );
      if (cell && cells.at(-1) !== cell) cells.push(cell);
    }
    return cells;
  }

  cellAtCenter(simulation: Simulation): SimulationCell {
    const { column, row } = this.coordinateAtPoint(this.width / 2, this.height / 2);
    return simulation.cellAtCoords(
      Math.max(0, Math.min(simulation.columns - 1, column)),
      Math.max(0, Math.min(simulation.rows - 1, row)),
    )!;
  }

  // Fixed screen samples bound the cost even with the entire map visible.
  soundscape(simulation: Simulation): Soundscape {
    const rain = Math.sqrt(clamp(this.rainAtCamera(simulation) / (2 * HEAVY_RAIN)));
    let wind = 0;
    let water = 0;
    let field = 0;
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 5; column++) {
        const cell = this.cellAtPoint(
          simulation,
          this.width * (0.3 + column / 10),
          this.height * (0.3 + row / 10),
        );
        if (!cell || cell.terrain === "void") continue;
        const { cover, sunlight } = simulation.weather.at(cell);
        const exposed = cell.terrain === "ridge" ? 1 : 0.32;
        wind += exposed * (0.52 + 0.48 * cover);
        const flow = clamp(cell.surfaceWater / (3 * VISIBLE_SURFACE_WATER));
        water += Math.max(flow, cell.terrain === "basin" ? 0.4 * cell.hydration : 0);
        if (cell.terrain === "field") field += (0.35 + 0.65 * sunlight) * (1 - flow);
      }
    }
    return {
      rain,
      wind: wind / 25,
      water: Math.sqrt(water / 25),
      field: (field / 25) * (1 - rain),
    };
  }

  // Average rainfall over the middle half of the viewport. Partial patches
  // enter and leave gradually as the camera crosses a shower's edge.
  rainAtCamera(simulation: Simulation): number {
    const { left, top, patchWidth, patchHeight } = this.rainGrid(simulation);
    const { rows, columns, patches } = simulation.weather;
    const x0 = (this.width * 0.25 - left) / patchWidth;
    const x1 = (this.width * 0.75 - left) / patchWidth;
    const y0 = (this.height * 0.25 - top) / patchHeight;
    const y1 = (this.height * 0.75 - top) / patchHeight;
    let total = 0;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(rows, y1); y++) {
      const height = Math.min(y + 1, y1) - Math.max(y, y0);
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(columns, x1); x++) {
        const width = Math.min(x + 1, x1) - Math.max(x, x0);
        total += patches[y * columns + x]!.rain * width * height;
      }
    }
    return total / ((x1 - x0) * (y1 - y0));
  }

  private coordinateAtPoint(x: number, y: number): HexCoordinate {
    const rawX = (x - this.origin.x) / this.hexSize;
    const rawY = (y - this.origin.y) / this.hexSize;
    const axialColumn = (SQRT_THREE / 3) * rawX - rawY / 3;
    const axialRow = (2 / 3) * rawY;
    const rounded = this.roundAxial(axialColumn, axialRow);
    const column = rounded.column + (rounded.row - (rounded.row & 1)) / 2;
    return { column, row: rounded.row };
  }

  viewBounds(simulation: Simulation, padding = 0): ViewBounds {
    const overdraw = this.hexSize + padding;
    const rawMinimumY = (-overdraw - this.origin.y) / this.hexSize;
    const rawMaximumY = (this.height + overdraw - this.origin.y) / this.hexSize;
    const minimumRow = Math.max(0, Math.floor(rawMinimumY / 1.5));
    const maximumRow = Math.min(simulation.rows - 1, Math.ceil(rawMaximumY / 1.5));
    const rawMinimumX = (-overdraw - this.origin.x) / this.hexSize;
    const rawMaximumX = (this.width + overdraw - this.origin.x) / this.hexSize;
    const minimumColumn = Math.max(0, Math.floor(rawMinimumX / SQRT_THREE - 0.5));
    const maximumColumn = Math.min(simulation.columns - 1, Math.ceil(rawMaximumX / SQRT_THREE));
    return { minimumColumn, maximumColumn, minimumRow, maximumRow };
  }

  private groundOffset(terrain: TerrainView, scale: number): Point {
    return {
      x: (this.origin.x - terrain.origin.x * scale) * this.ratio + terrain.surface.left * scale,
      y: (this.origin.y - terrain.origin.y * scale) * this.ratio + terrain.surface.top * scale,
    };
  }

  private canReuseTerrain(terrain: TerrainView, time: number): boolean {
    const { surface } = terrain;
    if (terrain.hexSize === this.hexSize) {
      return (
        surface.coversMap ||
        (Math.abs(this.origin.x - terrain.origin.x) < this.terrainMargin &&
          Math.abs(this.origin.y - terrain.origin.y) < this.terrainMargin)
      );
    }
    // Change the void markers and link visibility at the same zoom level.
    const cachedDetail = terrain.hexSize >= DETAIL_HEX_SIZE;
    const currentDetail = this.hexSize >= DETAIL_HEX_SIZE;
    if (time >= this.zoomSettleAt || cachedDetail !== currentDetail) return false;
    const scale = this.hexSize / terrain.hexSize;
    if (scale > MAX_CACHED_ZOOM_SCALE || scale < 1 / MAX_CACHED_ZOOM_SCALE) return false;
    if (surface.coversMap) return true;

    const needed = this.terrainSurface(terrain.world, 0);
    const offset = this.groundOffset(terrain, scale);
    return (
      offset.x <= needed.left &&
      offset.y <= needed.top &&
      offset.x + surface.width * scale >= needed.left + needed.width &&
      offset.y + surface.height * scale >= needed.top + needed.height
    );
  }

  private terrainFor(world: Simulation, time: number): TerrainView {
    const previous = this.terrainView;
    const margin = this.terrainMargin;
    if (previous?.world === world && this.canReuseTerrain(previous, time)) return previous;
    const surface = this.terrainSurface(world);
    const context = this.prepareGround(this.terrainLayer, surface);
    const tiles: TerrainView["tiles"][number][] = [];
    const view = this.viewBounds(world, margin + this.hexSize);
    for (let row = view.minimumRow; row <= view.maximumRow; row += 1) {
      for (let column = view.minimumColumn; column <= view.maximumColumn; column += 1) {
        const cell = world.cellAtCoords(column, row);
        if (!cell) continue;
        const center = this.center(cell);
        this.drawTerrain(context, cell, center, world);
        tiles.push({ cell, center });
      }
    }
    if (this.hexSize >= 13) traceContours(context, tiles, world.columns, this.hexSize);
    this.terrainView = { world, hexSize: this.hexSize, origin: this.origin, surface, tiles };
    return this.terrainView;
  }

  private terrainSurface(world: Simulation, margin = this.terrainMargin): TerrainSurface {
    const board = this.boardBounds(world);
    const ratio = this.ratio;
    const mapLeft = this.origin.x + board.minimumX * this.hexSize;
    const mapTop = this.origin.y + board.minimumY * this.hexSize;
    // Capture one extra pixel for the outer strokes and their antialiasing.
    const boardLeft = Math.floor(mapLeft * ratio) - 1;
    const boardTop = Math.floor(mapTop * ratio) - 1;
    const boardRight = Math.ceil((mapLeft + board.width * this.hexSize) * ratio) + 1;
    const boardBottom = Math.ceil((mapTop + board.height * this.hexSize) * ratio) + 1;
    const left = Math.max(boardLeft, Math.floor(-margin * ratio));
    const top = Math.max(boardTop, Math.floor(-margin * ratio));
    const right = Math.min(boardRight, Math.ceil((this.width + margin) * ratio));
    const bottom = Math.min(boardBottom, Math.ceil((this.height + margin) * ratio));
    return {
      left,
      top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
      coversMap:
        left === boardLeft && top === boardTop && right === boardRight && bottom === boardBottom,
    };
  }

  private prepareGround(
    layer: HTMLCanvasElement,
    { left, top, width, height }: TerrainSurface,
  ): CanvasRenderingContext2D {
    sizeCanvas(layer, width, height);
    const context = layer.getContext("2d")!;
    context.resetTransform();
    context.clearRect(0, 0, width, height);
    context.setTransform(this.ratio, 0, 0, this.ratio, -left, -top);
    return context;
  }

  private sceneFor(world: Simulation, time: number): RenderScene {
    const terrain = this.terrainFor(world, time);
    const previous = this.scene;
    if (previous?.terrain === terrain && previous.tick === world.ticks) return previous;

    const energized: TerrainView["tiles"][number][] = [];
    const objectPaths = new Map<ObjectMarker, Path2D>();
    let pools: Path2D | undefined;
    const features: SimulationCell[] = [];
    const habitats: SimulationCell[] = [];
    const lean = new Map<number, number>();
    const links: RenderScene["links"][number][] = [];
    for (const tile of terrain.tiles) {
      const { cell, center } = tile;
      if (this.mapLayer === "terrain" && cell.buildable && cell.energy >= ENERGIZED_MIN_ENERGY)
        energized.push(tile);
      if (cell.surfaceWater >= VISIBLE_SURFACE_WATER) {
        const radius = terrain.hexSize * 0.58;
        pools ??= new Path2D();
        pools.moveTo(center.x + radius, center.y);
        pools.ellipse(center.x, center.y, radius, radius * 0.61, 0, 0, Math.PI * 2);
      }
      if (
        this.mapLayer === "terrain" &&
        terrain.hexSize >= 16 &&
        cell.buildable &&
        (cell.surfaceWater >= VISIBLE_SURFACE_WATER ||
          cell.items?.saltCrust ||
          cell.things[0]?.phase === "ready" ||
          (hashNoise(cell.index, 42, world.seed) < 0.3 &&
            (cell.terrain === "basin" ||
              (terrain.hexSize >= 28 && cell.terrain === "field" && cell.hydration > 0.26))))
      )
        habitats.push(cell);
      if (cell.landmark) traceObject(objectPaths, cell.landmark, center, terrain.hexSize);
      const hasCache = cell.cachedEnergy > 0;
      if (hasCache) traceObject(objectPaths, "cache", center, terrain.hexSize);
      if (cell.items) {
        for (const kind of WORLD_ITEM_KINDS) {
          if (cell.items[kind]) traceObject(objectPaths, kind, center, terrain.hexSize);
        }
      }
      if (
        cell.generator ||
        cell.resonance > 0.02 ||
        cell.things.length ||
        cell.imprints.length ||
        (hasCache && releasableCacheEnergy(cell) > 0)
      ) {
        features.push(cell);
      }
      if (this.hexSize >= DETAIL_HEX_SIZE && cell.things.length > 0) {
        if (terrain.hexSize >= 24) {
          let pull = 0;
          for (const point of neighbors(cell)) {
            const adjacent = world.cellAtCoords(point.column, point.row);
            if (!adjacent?.buildable) continue;
            const difference = adjacent.energy - cell.energy;
            const side = point.column - cell.column + ((point.row & 1) - (cell.row & 1)) * 0.5;
            pull += difference * side;
          }
          lean.set(cell.index, Math.tanh(pull) * 0.32);
        }
        for (const link of world.energyLinksFrom(cell)) links.push({ source: cell, ...link });
      }
    }
    // A flight can span six hexes and arc above the cached terrain. Keep
    // current arrivals independent of the camera until the next tick.
    const arrivals =
      previous?.terrain.world === world && previous.tick === world.ticks
        ? previous.arrivals
        : this.movingCells(world);
    this.scene = {
      arrivals,
      terrain,
      tick: world.ticks,
      ground: this.paintGround(terrain, energized, pools),
      objectPaths,
      features,
      habitats,
      lean,
      links,
    };
    return this.scene;
  }

  private movingCells(world: Simulation): SimulationCell[] {
    const arrivals: SimulationCell[] = [];
    for (const cell of world.cells.values()) {
      if (cell.things.length && cell.things.some((form) => form.lastMove?.tick === world.ticks))
        arrivals.push(cell);
    }
    return arrivals;
  }

  private paintGround(
    terrain: TerrainView,
    energized: TerrainView["tiles"],
    pools: Path2D | undefined,
  ): HTMLCanvasElement {
    // Inset the tint by half a stroke at the hex edge to leave the grid lines clear.
    const radius = terrain.hexSize * 0.98 - terrainLineWidth(terrain.hexSize) / SQRT_THREE;
    if (this.mapLayer === "hydration" || this.mapLayer === "weather") {
      return this.paintOverlayGround(terrain, radius, pools);
    }
    this.overlayTerrain = null;
    this.overlayLayer = null;
    const context = this.prepareGround(this.groundLayer, terrain.surface);
    context.save();
    context.resetTransform();
    context.drawImage(this.terrainLayer, 0, 0);
    context.restore();

    if (energized.length > 0) {
      const buckets: TerrainView["tiles"][number][][] = Array.from(
        { length: ENERGIZED_BUCKETS },
        () => [],
      );
      const scale = ENERGIZED_BUCKETS / 0.92;
      for (let i = 0; i < energized.length; i += 1) {
        const tile = energized[i]!;
        const bucket = Math.min(
          ENERGIZED_BUCKETS - 1,
          Math.floor((tile.cell.energy - 0.08) * scale),
        );
        buckets[bucket]!.push(tile);
      }
      for (let bucket = 0; bucket < ENERGIZED_BUCKETS; bucket += 1) {
        const group = buckets[bucket]!;
        if (group.length === 0) continue;
        context.fillStyle = ENERGIZED_STYLES[bucket]!;
        this.fillHexTiles(context, group, radius);
      }
    }
    this.paintWeather(context, terrain);
    context.save();
    context.globalCompositeOperation = "source-atop";
    const lowEnergy: TerrainView["tiles"][number][] = [];
    for (const tile of terrain.tiles) {
      const { cell, center } = tile;
      if (cell.buildable && cell.energy < 0.04 && terrain.hexSize >= 13) {
        lowEnergy.push(tile);
      }
      if (cell.surfaceWater >= VISIBLE_SURFACE_WATER && terrain.hexSize >= 20) {
        context.beginPath();
        for (const point of neighbors(cell)) {
          const adjacent = terrain.world.cellAtCoords(point.column, point.row);
          if (
            !adjacent ||
            adjacent.index <= cell.index ||
            adjacent.surfaceWater < VISIBLE_SURFACE_WATER
          )
            continue;
          const dx =
            (point.column - cell.column + ((point.row & 1) - (cell.row & 1)) * 0.5) *
            SQRT_THREE *
            terrain.hexSize;
          const dy = (point.row - cell.row) * 1.5 * terrain.hexSize;
          context.moveTo(center.x, center.y);
          context.quadraticCurveTo(
            center.x + dx * 0.5 - dy * 0.13,
            center.y + dy * 0.5 + dx * 0.13,
            center.x + dx,
            center.y + dy,
          );
        }
        context.strokeStyle = "#76c7ed4d";
        context.lineWidth = terrain.hexSize * 0.09;
        context.stroke();
      }
      if (cell.things.length) paintColony(context, terrain.world, cell, center, terrain.hexSize);
      if (terrain.hexSize >= 24 && cell.items?.litter) {
        context.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = i * 1.257 + cell.index;
          context.moveTo(center.x, center.y);
          context.lineTo(
            center.x + Math.cos(a) * radius * 0.62,
            center.y + Math.sin(a) * radius * 0.62,
          );
        }
        context.lineWidth = 1;
        context.strokeStyle = `rgba(233,185,117,${Math.min(0.45, cell.items.litter.energy * 2)})`;
        context.stroke();
      }
    }
    if (lowEnergy.length > 0) {
      context.fillStyle = "rgba(26,30,34,0.38)";
      this.fillHexTiles(context, lowEnergy, radius);
    }
    context.restore();
    if (pools) {
      context.fillStyle = "rgba(74, 163, 213, 0.19)";
      context.strokeStyle = "rgba(145, 216, 245, 0.66)";
      context.lineWidth = 1;
      context.fill(pools);
      context.stroke(pools);
    }
    return this.groundLayer;
  }

  private paintOverlayGround(
    terrain: TerrainView,
    radius: number,
    pools: Path2D | undefined,
  ): HTMLCanvasElement {
    const world = terrain.world;
    const totalCells = world.columns * world.rows;
    if (this.overlayState.length !== totalCells) this.overlayState = new Uint8Array(totalCells);
    const state = this.overlayState;
    const hydration = this.mapLayer === "hydration";
    const colors = hydration ? HYDRATION_COLORS : WEATHER_COLORS;
    let patchBands: Uint8Array | undefined;
    if (!hydration) {
      const patches = world.weather.patches;
      if (this.weatherConditionBands.length !== patches.length) {
        this.weatherConditionBands = new Uint8Array(patches.length);
      }
      patchBands = this.weatherConditionBands;
      for (let i = 0; i < patches.length; i += 1) {
        patchBands[i] = WEATHER_CONDITION_INDEX[weatherCondition(patches[i]!)];
      }
    }
    const incremental =
      this.overlayTerrain === terrain &&
      this.overlayLayer === this.mapLayer &&
      this.groundLayer.width === terrain.surface.width &&
      this.groundLayer.height === terrain.surface.height;

    if (!incremental) {
      const context = this.prepareGround(this.groundLayer, terrain.surface);
      context.save();
      context.resetTransform();
      context.drawImage(this.terrainLayer, 0, 0);
      context.restore();
      // A single hex is cheap to fill. Large compound paths stall canvas rasterization.
      for (const { cell, center } of terrain.tiles) {
        if (!cell.buildable) continue;
        const band = hydration
          ? hydrationBand(cell.hydration)
          : patchBands![world.weather.patchIndex(cell)]!;
        const hasPool = cell.surfaceWater >= VISIBLE_SURFACE_WATER ? 8 : 0;
        state[cell.index] = band | hasPool;
        this.hexPath(context, center, radius);
        context.fillStyle = colors[band]!;
        context.fill();
      }
      if (pools) {
        context.fillStyle = "rgba(74, 163, 213, 0.19)";
        context.strokeStyle = "rgba(145, 216, 245, 0.66)";
        context.lineWidth = 1;
        context.fill(pools);
        context.stroke(pools);
      }
      this.overlayTerrain = terrain;
      this.overlayLayer = this.mapLayer;
      return this.groundLayer;
    }

    // Update only the hexes whose overlay band or pool state changed since the last tick.
    let context: CanvasRenderingContext2D | null = null;
    let updatedPools: Path2D | undefined;
    const poolRadius = terrain.hexSize * 0.58;
    for (const { cell, center } of terrain.tiles) {
      if (!cell.buildable) continue;
      const band = hydration
        ? hydrationBand(cell.hydration)
        : patchBands![world.weather.patchIndex(cell)]!;
      const hasPool = cell.surfaceWater >= VISIBLE_SURFACE_WATER ? 8 : 0;
      const next = band | hasPool;
      if (state[cell.index] === next) continue;
      state[cell.index] = next;
      if (!context) {
        context = this.groundLayer.getContext("2d")!;
        context.setTransform(
          this.ratio,
          0,
          0,
          this.ratio,
          -terrain.surface.left,
          -terrain.surface.top,
        );
      }
      this.hexPath(context, center, radius);
      context.fillStyle = colors[band]!;
      context.fill();
      if (hasPool) {
        updatedPools ??= new Path2D();
        updatedPools.moveTo(center.x + poolRadius, center.y);
        updatedPools.ellipse(center.x, center.y, poolRadius, poolRadius * 0.61, 0, 0, Math.PI * 2);
      }
    }
    if (context && updatedPools) {
      context.fillStyle = "rgba(74, 163, 213, 0.19)";
      context.strokeStyle = "rgba(145, 216, 245, 0.66)";
      context.lineWidth = 1;
      context.fill(updatedPools);
      context.stroke(updatedPools);
    }
    return this.groundLayer;
  }

  private drawObjectMarkers({ terrain, objectPaths }: RenderScene, scale: number): void {
    const context = this.context;
    context.save();
    context.translate(
      this.origin.x - terrain.origin.x * scale,
      this.origin.y - terrain.origin.y * scale,
    );
    context.scale(scale, scale);
    context.lineWidth = Math.max(0.7, this.hexSize * 0.042) / scale;
    context.strokeStyle = "#18201f";
    for (const [kind, path] of objectPaths) {
      context.fillStyle = OBJECT_MARKERS[kind].color;
      context.stroke(path);
      context.fill(path, "nonzero");
    }
    context.restore();
  }

  private weatherTint(world: Simulation): HTMLCanvasElement {
    const layer = this.weatherLayer;
    if (this.weatherWorld === world && this.weatherTick === world.ticks) return layer;
    const { columns, rows, patches } = world.weather;
    if (layer.width !== columns) layer.width = columns;
    if (layer.height !== rows) layer.height = rows;
    const context = layer.getContext("2d")!;
    if (this.weatherPixels?.width !== columns || this.weatherPixels.height !== rows) {
      this.weatherPixels = context.createImageData(columns, rows);
    }
    const pixels = this.weatherPixels;
    for (const [index, { sunlight, rain }] of patches.entries()) {
      const offset = index * 4;
      const sunny = sunlight > 0.62;
      // Heavily shaded rain remains darker than rain under thinner clouds.
      const rainLight = rain > 0 ? Math.min(1, sunlight / 0.38) : 0;
      pixels.data[offset] = sunny ? 244 : 8 + rainLight * 36;
      pixels.data[offset + 1] = sunny ? 158 : 15 + (rain > 0 ? 10 + rainLight * 74 : 0);
      pixels.data[offset + 2] = sunny ? 74 : 37 + (rain > 0 ? 16 + rainLight * 88 : 0);
      pixels.data[offset + 3] = sunny
        ? ((sunlight - 0.62) / 0.38) * 70
        : Math.max(rain ? 106 : 0, ((0.62 - sunlight) / 0.62) * 133);
    }
    context.putImageData(pixels, 0, 0);
    this.weatherWorld = world;
    this.weatherTick = world.ticks;
    return layer;
  }

  private paintWeather(context: CanvasRenderingContext2D, terrain: TerrainView): void {
    const { world, origin, hexSize } = terrain;
    const board = this.boardBounds(world);
    const left = origin.x + board.minimumX * hexSize;
    const top = origin.y + board.minimumY * hexSize;
    const width = board.width * hexSize;
    const height = board.height * hexSize;
    context.save();
    context.globalCompositeOperation = "source-atop";
    context.drawImage(this.weatherTint(world), left, top, width, height);
    context.restore();
  }

  private rainGrid(world: Simulation) {
    const { hexSize, origin } = this;
    const board = this.boardBounds(world);
    return {
      left: origin.x + board.minimumX * hexSize,
      top: origin.y + board.minimumY * hexSize,
      patchWidth: WEATHER_PATCH_SIZE * SQRT_THREE * hexSize,
      patchHeight: WEATHER_PATCH_SIZE * 1.5 * hexSize,
    };
  }

  private drawRain(world: Simulation, time: number): void {
    const { context, hexSize } = this;
    const { left, top, patchWidth, patchHeight } = this.rainGrid(world);
    context.save();
    context.globalCompositeOperation = "source-atop";
    const { columns, rows, patches } = world.weather;
    context.beginPath();
    for (let row = 0; row < rows; row += 1) {
      const y = top + row * patchHeight;
      if (y + patchHeight < 0 || y > this.height) continue;
      for (let column = 0; column < columns; column += 1) {
        const x = left + column * patchWidth;
        if (x + patchWidth < 0 || x > this.width) continue;
        const index = row * columns + column;
        const { rain } = patches[index]!;
        if (rain <= 0) continue;
        const marks = Math.min(13, 3 + Math.floor(rain * 730));
        const length = Math.min(7, hexSize * 0.33);
        for (let mark = 0; mark < marks; mark += 1) {
          // Stagger short falls within each patch and taper the streaks at both ends.
          const phase = (hashNoise(index, mark, world.seed + 73) + time / (640 + mark * 23)) % 1;
          const fall = phase * (patchHeight - length);
          const drift = hashNoise(index, mark, world.seed + 41) * patchWidth + fall * 0.42;
          const dropX = x + (drift % patchWidth);
          const dropY = y + fall;
          const streak = length * Math.min(1, phase * 6, (1 - phase) * 6);
          context.moveTo(dropX, dropY);
          context.lineTo(dropX + streak * 0.42, dropY + streak);
        }
      }
    }
    context.strokeStyle = "rgba(156, 210, 234, 0.53)";
    context.lineWidth = 1;
    context.stroke();
    context.restore();
  }

  private drawTerrain(
    context: CanvasRenderingContext2D,
    cell: SimulationCell,
    center: Point,
    world: Simulation,
  ): void {
    const palette = TERRAIN_COLORS[cell.terrain];
    this.hexPath(context, center, this.hexSize * 0.98);
    const northwest = world.cellAtCoords(cell.column - 1 + (cell.row & 1), cell.row - 1);
    context.fillStyle = terrainInk(cell, northwest);
    context.fill();

    context.strokeStyle = palette.stroke;
    context.lineWidth = terrainLineWidth(this.hexSize);
    context.stroke();

    if (this.hexSize >= 16) {
      const edge = this.hexSize * 0.92;
      context.beginPath();
      context.moveTo(center.x - edge * 0.866, center.y - edge * 0.5);
      context.lineTo(center.x, center.y - edge);
      context.lineTo(center.x + edge * 0.866, center.y - edge * 0.5);
      context.strokeStyle = "#e1fff617";
      context.lineWidth = Math.max(0.75, edge * 0.022);
      context.stroke();
      engrave(context, cell, center, this.hexSize, world.seed);
    }

    if (!cell.buildable && this.hexSize >= DETAIL_HEX_SIZE) {
      context.strokeStyle = "rgba(235, 92, 91, 0.2)";
      context.lineWidth = Math.max(0.8, this.hexSize * 0.035);
      context.beginPath();
      context.moveTo(center.x - this.hexSize * 0.22, center.y - this.hexSize * 0.22);
      context.lineTo(center.x + this.hexSize * 0.22, center.y + this.hexSize * 0.22);
      context.moveTo(center.x + this.hexSize * 0.22, center.y - this.hexSize * 0.22);
      context.lineTo(center.x - this.hexSize * 0.22, center.y + this.hexSize * 0.22);
      context.stroke();
    }
  }

  private drawCellEffects(cell: SimulationCell, center: Point): void {
    const context = this.context;
    if (cell.resonance > 0.02) {
      this.hexPath(context, center, this.hexSize * (0.66 + (1 - cell.resonance) * 0.25));
      context.fillStyle = `rgba(99, 223, 214, ${cell.resonance * 0.16})`;
      context.fill();
      context.strokeStyle = `rgba(99, 223, 214, ${cell.resonance * 0.86})`;
      context.lineWidth = Math.max(1, this.hexSize * 0.065);
      context.stroke();
    }
    if (collectibleForm(cell) || releasableCacheEnergy(cell) > 0) {
      this.hexPath(context, center, this.hexSize * 0.78);
      context.strokeStyle = "rgba(220, 232, 199, 0.48)";
      context.lineWidth = Math.min(1.5, Math.max(0.85, this.hexSize * 0.035));
      context.stroke();
    }
  }

  private drawEventEffects(time: number, reducedMotion: boolean): void {
    if (!this.hasPendingEffects) return;
    const context = this.context;
    const size = Math.max(7, this.hexSize);
    context.save();
    context.lineCap = "round";
    context.lineWidth = Math.min(2, Math.max(1.15, size * 0.07));
    this.drawEventLayer(this.detailEffects, time, reducedMotion, size);
    this.drawEventLayer(this.primaryEffects, time, reducedMotion, size);
    context.restore();
  }

  private drawEventLayer(
    effects: Map<string, EventEffect>,
    time: number,
    reducedMotion: boolean,
    size: number,
  ): void {
    const context = this.context;
    for (const [key, { kind, cell, target, startedAt }] of effects) {
      const age = (time - startedAt) / EVENT_DURATION_MS;
      if (age >= 1) {
        effects.delete(key);
        continue;
      }
      const { color, shape, detail, delay = 0, lane = 0 } = EVENT_STYLES[kind];
      if (
        (detail && this.hexSize < DETAIL_HEX_SIZE) ||
        (!reducedMotion && delay > 0 && age < delay)
      )
        continue;
      const position = this.center(cell);
      const to = target && this.center(target);
      if (!this.isVisible(position) && !(to && this.isVisible(to))) continue;
      const elapsed = Math.max(0, (age - delay) / (1 - delay));
      const progress = reducedMotion ? 0.4 : 1 - (1 - elapsed) ** 2;
      const opacity = reducedMotion ? 0.72 : 0.92 * (1 - elapsed);
      context.globalAlpha = detail ? opacity * 0.68 : opacity;
      context.strokeStyle = color;
      if (shape === "flow" && to) {
        this.drawEventFlow(position, to, progress, reducedMotion, size, lane);
        if (kind === "exchange") {
          context.strokeStyle = "#8ef5ff";
          this.drawEventFlow(to, position, progress, reducedMotion, size, lane);
        }
      } else if (shape === "wave") {
        this.hexPath(context, position, size * (0.45 + progress * 0.9));
        context.stroke();
        if (!reducedMotion && !detail) {
          context.globalAlpha = opacity * 0.45;
          this.hexPath(context, position, size * (0.2 + progress * 0.73));
          context.stroke();
          context.globalAlpha = opacity * 0.16;
          context.fillStyle = color;
          context.fill();
        }
      } else if (shape === "diamond") {
        const { x, y } = position;
        const radius = size * (0.3 + progress * 0.38);
        context.beginPath();
        context.moveTo(x, y - radius);
        context.lineTo(x + radius * 0.72, y);
        context.lineTo(x, y + radius);
        context.lineTo(x - radius * 0.72, y);
        context.closePath();
        context.stroke();
      } else if (
        !reducedMotion &&
        size >= 12 &&
        (kind === "seed" || kind === "collect" || kind === "mature" || kind === "hatch")
      ) {
        this.drawSparks(position, size, progress, color, kind === "collect");
      } else {
        const { x, y } = position;
        const lift = shape === "rise" ? -progress * 0.64 : shape === "sink" ? progress * 0.44 : 0;
        const spread = size * (shape === "sink" ? 0.48 - progress * 0.26 : 0.22 + progress * 0.57);
        const length = size * (0.18 - progress * 0.07);
        context.beginPath();
        for (let index = 0; index < HEX_CORNERS.length; index += 2) {
          const direction = HEX_CORNERS[index]!;
          const sx = x + direction.x * spread;
          const sy = y + direction.y * spread + size * lift;
          context.moveTo(sx, sy);
          context.lineTo(sx + direction.x * length, sy + direction.y * length);
        }
        context.stroke();
      }
    }
  }

  private drawSparks(
    center: Point,
    size: number,
    progress: number,
    color: string,
    collect: boolean,
  ): void {
    const context = this.context;
    context.fillStyle = color;
    const lift = size * progress * (collect ? 1.65 : 0.48);
    const radius = size * (collect ? 0.8 - progress * 0.65 : 0.22 + progress * 0.85);
    const sparkle = Math.max(1.5, size * 0.14) * (1 - progress * 0.65);
    context.beginPath();
    for (const [index, direction] of HEX_CORNERS.entries()) {
      const distance = index % 2 ? radius : radius * 0.72;
      const x = center.x + direction.x * distance;
      const y = center.y + direction.y * distance - lift;
      context.moveTo(x, y - sparkle * 1.6);
      context.lineTo(x + sparkle, y);
      context.lineTo(x, y + sparkle * 1.6);
      context.lineTo(x - sparkle, y);
      context.closePath();
    }
    context.fill();
  }

  private drawEventFlow(
    from: Point,
    to: Point,
    progress: number,
    reducedMotion: boolean,
    size: number,
    lane: number,
  ): void {
    const context = this.context;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const nx = -dy / length;
    const ny = dx / length;
    const startX = from.x + nx * lane * size * 0.12;
    const startY = from.y + ny * lane * size * 0.12;
    const head = 0.22 + progress * 0.56;
    const tail = reducedMotion ? 0.18 : head - 0.21;
    const x = startX + dx * head;
    const y = startY + dy * head;
    const wing = Math.min(3.5, size * 0.22);
    context.beginPath();
    context.moveTo(startX + dx * tail, startY + dy * tail);
    context.lineTo(x, y);
    context.moveTo(x - dx * 0.075 + nx * wing, y - dy * 0.075 + ny * wing);
    context.lineTo(x, y);
    context.lineTo(x - dx * 0.075 - nx * wing, y - dy * 0.075 - ny * wing);
    context.stroke();
  }

  private drawPlantingMatches(
    matches: ReadonlyMap<number, PlantingMatch>,
    hoveredKey: string | null,
    selectedKeys: ReadonlySet<string>,
  ): void {
    const context = this.context;
    context.save();
    for (const { site, pollen, trade } of matches.values()) {
      const center = this.center(site);
      if (!this.isVisible(center)) continue;
      const { x, y } = center;
      const r = Math.min(10, Math.max(2, this.hexSize * 0.23));
      const focused = hoveredKey === site.key || selectedKeys.has(site.key);
      context.globalAlpha = focused ? 1 : 0.76;
      context.lineWidth = focused ? 2 : 1.4;
      if (focused && this.hexSize >= 12) {
        context.setLineDash([3, 4]);
        for (const partner of new Set([pollen?.site, trade])) {
          if (!partner) continue;
          const to = this.center(partner);
          context.strokeStyle = partner === pollen?.site ? "#f6b8ed" : "#8ef5ff";
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(to.x, to.y);
          context.stroke();
        }
        context.setLineDash([]);
      }
      context.fillStyle = "#0a1722";
      if (trade) {
        context.strokeStyle = "#8ef5ff";
        context.beginPath();
        context.arc(x, y, r, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
      }
      if (pollen) {
        const d = trade ? r * 0.56 : r;
        context.fillStyle = "#f6b8ed";
        context.beginPath();
        context.moveTo(x, y - d);
        context.lineTo(x + d * 0.8, y);
        context.lineTo(x, y + d);
        context.lineTo(x - d * 0.8, y);
        context.closePath();
        context.fill();
      }
    }
    context.restore();
  }

  private drawCellFocus(center: Point, kind: "selected" | "inspected" | "hovered"): void {
    const context = this.context;
    if (kind === "selected") {
      this.hexPath(context, center, this.hexSize * 0.91);
      context.fillStyle = "rgba(193, 230, 138, 0.1)";
      context.fill();
      context.strokeStyle = SELECTION_COLOR;
      context.lineWidth = Math.min(3, Math.max(1.5, this.hexSize * 0.08));
      context.stroke();
    } else {
      this.hexPath(context, center, this.hexSize * 0.86);
      context.strokeStyle = kind === "inspected" ? INSPECTION_COLOR : "rgba(236, 245, 242, 0.64)";
      context.lineWidth =
        kind === "inspected" ? 2 : Math.min(2, Math.max(0.8, this.hexSize * 0.04));
      context.stroke();
    }
  }

  private drawGenerator(
    generator: Generator,
    center: Point,
    tickFraction: number,
    rate: number,
    pulse: number,
  ): void {
    const context = this.context;
    const radius = Math.max(2.6, this.hexSize * 0.26);
    const progress = generatorProgress(generator, tickFraction, rate);
    context.save();
    context.translate(center.x, center.y);
    context.rotate(Math.PI / 4);
    if (this.hexSize >= 16) {
      const glow = context.createRadialGradient(0, 0, 0, 0, 0, radius * (2.1 + pulse * 0.9));
      glow.addColorStop(0, `hsla(${generator.hue} 95% 65% / 0.45)`);
      glow.addColorStop(1, `hsla(${generator.hue} 95% 65% / 0)`);
      context.fillStyle = glow;
      context.fillRect(-radius * 3, -radius * 3, radius * 6, radius * 6);
      if (this.hexSize >= 32 && this.mapLayer === "terrain") {
        // Bend the light around the source without distorting the picking grid.
        context.save();
        context.rotate(pulse * 0.55);
        context.lineWidth = Math.max(0.75, radius * 0.026);
        context.strokeStyle = `hsla(${generator.hue} 90% 76% / ${0.22 + pulse * 0.29})`;
        context.beginPath();
        for (let i = 0; i < 6; i++) {
          context.rotate(Math.PI / 3);
          context.moveTo(radius * 1.88, 0);
          context.bezierCurveTo(
            radius * 2.6,
            radius * 0.25,
            radius * 2.7,
            radius * 1.2,
            radius * 2.1,
            radius * 1.83,
          );
        }
        context.stroke();
        context.restore();
      }
      context.fillStyle = "#eeffff";
      const core = radius * (0.22 + pulse * 0.24);
      context.fillRect(-core, -core, core * 2, core * 2);
    }
    context.fillStyle = `hsla(${generator.hue} 78% 46% / ${0.18 + pulse * 0.08})`;
    context.strokeStyle = `hsl(${generator.hue} 88% 72%)`;
    context.lineWidth = Math.max(0.75, this.hexSize * 0.045);
    context.fillRect(-radius, -radius, radius * 2, radius * 2);
    context.strokeRect(-radius, -radius, radius * 2, radius * 2);
    context.restore();

    if (this.hexSize >= DETAIL_HEX_SIZE) {
      context.save();
      context.beginPath();
      context.arc(
        center.x,
        center.y,
        this.hexSize * 0.43,
        -Math.PI / 2,
        -Math.PI / 2 + progress * Math.PI * 2,
      );
      context.strokeStyle = `hsla(${generator.hue} 90% 68% / 0.72)`;
      context.lineWidth = Math.max(1, this.hexSize * 0.055);
      context.stroke();
      context.restore();
    }
  }

  private drawEnergyLink(from: Point, to: Point, amount: number, time: number): void {
    const context = this.context;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const tipX = from.x + dx * 0.67;
    const tipY = from.y + dy * 0.67;
    context.save();
    context.strokeStyle = `rgba(134, 222, 253, ${0.4 + Math.min(0.48, amount * 48)})`;
    context.lineWidth = Math.max(1, this.hexSize * 0.045);
    context.beginPath();
    context.moveTo(from.x + dx * 0.33, from.y + dy * 0.33);
    context.lineTo(tipX, tipY);
    context.moveTo(tipX - dx * 0.1 - dy * 0.06, tipY - dy * 0.1 + dx * 0.06);
    context.lineTo(tipX, tipY);
    context.lineTo(tipX - dx * 0.1 + dy * 0.06, tipY - dy * 0.1 - dx * 0.06);
    context.stroke();
    const t = 0.26 + 0.48 * ((time % 900) / 900);
    context.beginPath();
    context.arc(
      from.x + dx * t,
      from.y + dy * t,
      Math.min(3, this.hexSize * 0.055),
      0,
      Math.PI * 2,
    );
    context.fillStyle = "#dcffff";
    context.fill();
    context.restore();
  }

  private drawImprint(imprint: Imprint, center: Point): void {
    paintSpecimen(
      this.context,
      imprint,
      center,
      this.hexSize * 1.08 * imprint.scale,
      imprint.rotation,
      "imprint",
    );
  }

  private drawThings(
    cell: SimulationCell,
    center: Point,
    tickFraction: number,
    animatedTick: number | undefined,
    lean: number,
    inspectedUnit?: Thing | Mote,
  ): void {
    const context = this.context;
    const thingCount = cell.things.length;
    const layout = SPECIMEN_LAYOUTS[Math.min(thingCount, SPECIMEN_LAYOUTS.length) - 1]!;
    let leadingProgress = -1;

    for (const [index, thing] of cell.things.entries()) {
      const progress = thingProgress(thing, tickFraction);
      if (thing.phase === "growing") leadingProgress = Math.max(leadingProgress, progress);
      const offset = layout.offsets[index % layout.offsets.length]!;
      const position = {
        x: center.x + offset.x * this.hexSize,
        y: center.y + offset.y * this.hexSize,
      };
      let rotation = thingRotation(thing, animatedTick === undefined ? 1 : progress) + lean;
      if (animatedTick !== undefined && this.hexSize >= 16 && thing.phase !== "waiting") {
        const sway = ((animatedTick + tickFraction) * TICK_MS) / 580 + cell.index + index;
        rotation += Math.sin(sway) * 0.085;
      }
      const move = thing.lastMove;
      if (move) {
        const from = this.center(move.from);
        const trailAge = (animatedTick ?? move.tick + 6) - move.tick + tickFraction;
        if (trailAge < 6 && this.hexSize >= 16) {
          context.save();
          context.strokeStyle = `hsla(${thing.genome.hue} 84% 75% / ${0.55 * (1 - trailAge / 6)})`;
          context.lineWidth = Math.min(2, this.hexSize * 0.04);
          context.setLineDash([2, 4]);
          context.beginPath();
          context.moveTo(from.x, from.y);
          context.lineTo(center.x, center.y);
          context.stroke();
          context.restore();
        }
        rotation += Math.atan2(center.y - from.y, center.x - from.x) + Math.PI / 2;
        if (move.tick === animatedTick) {
          const remaining = 1 - tickFraction;
          position.x += (from.x - position.x) * remaining;
          position.y += (from.y - position.y) * remaining;
          if (move.mode === "flight") {
            position.y -= this.hexSize * 2.8 * Math.sin(tickFraction * Math.PI);
            context.save();
            context.strokeStyle = `rgba(158, 217, 249, ${remaining * 0.6})`;
            context.lineWidth = Math.max(0.8, this.hexSize * 0.045);
            context.beginPath();
            context.moveTo(from.x, from.y);
            context.lineTo(position.x, position.y);
            context.stroke();
            context.restore();
          }
        }
      }
      if (!this.isVisible(position)) continue;
      const size = this.hexSize * 1.08 * thingScale(thing, progress) * layout.scale;
      if (thing === inspectedUnit) this.drawUnitFocus(position, Math.max(5, size * 0.65));
      const beat =
        animatedTick === undefined
          ? 0
          : Math.sin((animatedTick + tickFraction) * 0.52 + cell.index);
      paintSpecimen(
        context,
        thing,
        position,
        size * (1 + beat * 0.024),
        rotation,
        thing.phase,
        progress,
        beat,
      );
    }

    if (this.hexSize >= 8 && leadingProgress >= 0 && this.isVisible(center)) {
      const barWidth = Math.min(82, this.hexSize * 0.86);
      const barHeight = Math.min(4, Math.max(1.5, this.hexSize * 0.07));
      const startX = center.x - barWidth / 2;
      const startY = center.y + this.hexSize * 0.62;
      context.save();
      context.fillStyle = "rgba(3, 8, 9, 0.88)";
      context.fillRect(startX, startY, barWidth, barHeight);
      context.fillStyle = "#7fc943";
      context.fillRect(startX, startY, barWidth * leadingProgress, barHeight);
      context.strokeStyle = "rgba(226, 240, 234, 0.7)";
      context.lineWidth = Math.min(1, Math.max(0.5, this.hexSize * 0.022));
      context.strokeRect(startX, startY, barWidth, barHeight);
      context.restore();
    }
  }

  private drawUnitFocus(point: Point, radius: number): void {
    const context = this.context;
    context.save();
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.strokeStyle = INSPECTION_COLOR;
    context.lineWidth = 1.5;
    context.stroke();
    context.restore();
  }

  private drawMotes(simulation: Simulation, fraction: number, inspectedUnit?: Thing | Mote): void {
    const eased = 1 - (1 - fraction) ** 3;
    const context = this.context;
    const showTrails = fraction < 1 && this.hexSize >= 12;
    for (let i = 0; i < simulation.motes.length; i += 1) {
      const mote = simulation.motes[i]!;
      const current = simulation.cellAt(mote.key);
      if (!current) continue;
      let point: Point;
      if (mote.previousKey === mote.key) {
        point = this.center(current);
        if (!this.isVisible(point)) continue;
      } else {
        const previous = simulation.cellAt(mote.previousKey) ?? current;
        const from = this.center(previous);
        const to = this.center(current);
        point = {
          x: from.x + (to.x - from.x) * eased,
          y: from.y + (to.y - from.y) * eased,
        };
        if (!this.isVisible(point)) continue;
        if (showTrails && previous !== current) {
          const tail = Math.max(0, fraction - 0.32);
          const start = 1 - (1 - tail) ** 3;
          context.save();
          context.strokeStyle = `hsla(${mote.hue} 92% 73% / 0.54)`;
          context.lineWidth = Math.min(3, this.hexSize * 0.075);
          context.lineCap = "round";
          context.beginPath();
          context.moveTo(from.x + (to.x - from.x) * start, from.y + (to.y - from.y) * start);
          context.lineTo(point.x, point.y);
          context.stroke();
          context.restore();
        }
      }
      if (mote === inspectedUnit) this.drawUnitFocus(point, Math.max(5, this.hexSize * 0.25));
      this.drawMote(mote, point);
    }
  }

  private drawMote(mote: Mote, point: Point): void {
    const context = this.context;
    const radius = Math.max(1.3, Math.min(3.8, this.hexSize * 0.13));
    const { cos, sin } = MOTE_DIRECTIONS[mote.direction % 6]!;
    const { x, y } = point;
    context.beginPath();
    context.arc(x, y, radius * 2.1, 0, Math.PI * 2);
    context.fillStyle = `hsla(${mote.hue} 90% 68% / 0.24)`;
    context.fill();
    context.beginPath();
    context.moveTo(x + cos * radius * 1.8, y + sin * radius * 1.8);
    context.lineTo(x - cos * radius - sin * radius * 0.8, y - sin * radius + cos * radius * 0.8);
    context.lineTo(x - cos * radius * 0.55, y - sin * radius * 0.55);
    context.lineTo(x - cos * radius + sin * radius * 0.8, y - sin * radius - cos * radius * 0.8);
    context.closePath();
    context.fillStyle = `hsl(${mote.hue} 90% 68%)`;
    context.fill();
    if (mote.carriedDormancy !== undefined) {
      const tailX = x - cos * radius * 1.59;
      const tailY = y - sin * radius * 1.59;
      const half = radius * 0.26;
      context.fillStyle = "#eafdb2";
      context.fillRect(tailX - half, tailY - half, half * 2, half * 2);
    }
  }

  private rawCenter({ column, row }: HexCoordinate): Point {
    return { x: SQRT_THREE * (column + 0.5 * (row & 1)), y: 1.5 * row };
  }

  private center({ column, row }: HexCoordinate): Point {
    return {
      x: this.origin.x + SQRT_THREE * (column + 0.5 * (row & 1)) * this.hexSize,
      y: this.origin.y + 1.5 * row * this.hexSize,
    };
  }

  private boardBounds(simulation: Simulation): {
    readonly minimumX: number;
    readonly minimumY: number;
    readonly width: number;
    readonly height: number;
  } {
    const minimumX = -SQRT_THREE / 2;
    const maximumCenterX = SQRT_THREE * (simulation.columns - 1 + (simulation.rows > 1 ? 0.5 : 0));
    const maximumX = maximumCenterX + SQRT_THREE / 2;
    const minimumY = -1;
    const maximumY = 1.5 * (simulation.rows - 1) + 1;
    return { minimumX, minimumY, width: maximumX - minimumX, height: maximumY - minimumY };
  }

  private roundAxial(column: number, row: number): HexCoordinate {
    let x = column;
    let z = row;
    let y = -x - z;
    let roundedX = Math.round(x);
    let roundedY = Math.round(y);
    let roundedZ = Math.round(z);
    const xDifference = Math.abs(roundedX - x);
    const yDifference = Math.abs(roundedY - y);
    const zDifference = Math.abs(roundedZ - z);
    if (xDifference > yDifference && xDifference > zDifference) roundedX = -roundedY - roundedZ;
    else if (yDifference > zDifference) roundedY = -roundedX - roundedZ;
    else roundedZ = -roundedX - roundedY;
    x = roundedX;
    y = roundedY;
    z = roundedZ;
    return { column: x, row: z };
  }

  private isVisible(center: Point): boolean {
    return (
      center.x > -this.hexSize &&
      center.y > -this.hexSize &&
      center.x < this.width + this.hexSize &&
      center.y < this.height + this.hexSize
    );
  }

  private clampHexSize(size: number): number {
    return Math.max(MINIMUM_HEX_SIZE, Math.min(MAXIMUM_HEX_SIZE, size));
  }

  private fillHexTiles(
    context: CanvasRenderingContext2D,
    tiles: readonly { readonly center: Point }[],
    radius: number,
  ): void {
    for (let start = 0; start < tiles.length; start += HEX_BATCH_SIZE) {
      const end = Math.min(tiles.length, start + HEX_BATCH_SIZE);
      context.beginPath();
      for (let i = start; i < end; i += 1) {
        const { x: cx, y: cy } = tiles[i]!.center;
        for (let corner = 0; corner < 6; corner += 1) {
          const offset = HEX_CORNERS[corner]!;
          const x = cx + radius * offset.x;
          const y = cy + radius * offset.y;
          if (corner === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.closePath();
      }
      context.fill();
    }
  }

  private hexPath(context: CanvasRenderingContext2D, center: Point, radius: number): void {
    context.beginPath();
    for (let index = 0; index < 6; index += 1) {
      const corner = HEX_CORNERS[index]!;
      const x = center.x + radius * corner.x;
      const y = center.y + radius * corner.y;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
  }
}

function terrainLineWidth(hexSize: number): number {
  return Math.min(1.25, Math.max(0.6, hexSize * 0.032));
}

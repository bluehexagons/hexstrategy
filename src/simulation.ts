import { anatomyTraits } from "./morphology";
import { hexDistance, hexKey, neighbors, type HexCoordinate } from "./hex";
import { clamp, hashNoise, valueNoise } from "./noise";
import {
  HEAVY_RAIN,
  WEATHER_PATCH_SIZE,
  Weather,
  weatherCondition,
  type CloudState,
  type WeatherFindCondition,
} from "./weather";
import {
  HUSK_WATER_CAPACITY,
  WORLD_ITEM_KINDS,
  WORLD_ITEM_NAMES,
  type Egg,
  type FloatingPod,
  type Husk,
  type OrganicLitter,
  type WorldItems,
} from "./world-items";

export const TICK_MS = 250;
export const MAP_COLUMNS = 96;
export const MAP_ROWS = 64;
export const MAX_THINGS_PER_CELL = 3;
export const MAX_MOTES = 360;
export const SPECIMEN_LIMIT = 12;
export const ENERGY_PHASE_TICKS = 64;
const LEGACY_MATURE_PULSE_TICKS = 48;
const MAX_IMPRINTS_PER_CELL = 6;
export const MAX_WORLD_THINGS = 720;
const MATURE_OUTPUT = 0.01;
const BASE_LIFT = 0.3;
const MAX_CACHE_ENERGY = 0.22;
export const MAX_SURFACE_WATER = 0.24;
export const VISIBLE_SURFACE_WATER = 0.008;
const POD_RUNOFF = 0.003;
const POD_ENERGY = 0.016;
const POD_WATER = 0.012;
const LITTER_RUNOFF = 0.003;
const EGG_MEAL_ENERGY = 0.025;
const EGG_GROUND_ENERGY = 0.035;
const EGG_GROUND_WATER = 0.012;
const DEEP_POOL_WATER = 0.024;
const EGG_COLD_TEMPERATURE = 18;
const SALT_DRYNESS = 0.6;
const FRESH_SALT_CRUST = 0.04;
const MAP_CELLS = MAP_COLUMNS * MAP_ROWS;
const WEATHER_COLUMNS = Math.ceil(MAP_COLUMNS / WEATHER_PATCH_SIZE);
const CELL_KEYS: string[] = [];
const NEIGHBOR_KEYS: string[][] = [];
const NEIGHBOR_TABLE = new Int16Array(MAP_CELLS * 6);
const NEIGHBOR_COUNTS = new Uint8Array(MAP_CELLS);
const DIRECTION_INDICES = new Int16Array(MAP_CELLS * 6);
const PATCH_INDEX = new Uint16Array(MAP_CELLS);
const LINK_AMOUNTS = new Float64Array(6);
const LINK_MATCHES = new Float64Array(6);
for (let row = 0; row < MAP_ROWS; row += 1) {
  const patchRow = Math.floor(row / WEATHER_PATCH_SIZE) * WEATHER_COLUMNS;
  for (let column = 0; column < MAP_COLUMNS; column += 1) {
    const cellIndex = row * MAP_COLUMNS + column;
    CELL_KEYS.push(`${column},${row}`);
    PATCH_INDEX[cellIndex] = patchRow + Math.floor(column / WEATHER_PATCH_SIZE);
    const adjacent = neighbors({ column, row });
    NEIGHBOR_KEYS.push(adjacent.map(hexKey));
    const base = cellIndex * 6;
    let count = 0;
    for (let direction = 0; direction < adjacent.length; direction += 1) {
      const neighbor = adjacent[direction]!;
      if (
        neighbor.column >= 0 &&
        neighbor.column < MAP_COLUMNS &&
        neighbor.row >= 0 &&
        neighbor.row < MAP_ROWS
      ) {
        const neighborIndex = neighbor.row * MAP_COLUMNS + neighbor.column;
        DIRECTION_INDICES[base + direction] = neighborIndex;
        NEIGHBOR_TABLE[base + count] = neighborIndex;
        count += 1;
      } else {
        DIRECTION_INDICES[base + direction] = -1;
      }
    }
    NEIGHBOR_COUNTS[cellIndex] = count;
  }
}

export type ThingPhase = "waiting" | "growing" | "ready";
export type ThingAnimation =
  | "shrink"
  | "shrink-alt"
  | "spin-clockwise"
  | "spin-counterclockwise"
  | "spin-and-shrink-clockwise"
  | "spin-and-shrink-counterclockwise";
export type SelectionMode = "replace" | "add" | "toggle";
export type Terrain = "field" | "basin" | "ridge" | "void";
export const LANDMARK_NAMES = {
  outcrop: "Stone outcrop",
  "seep-stone": "Seep stone",
} as const;
type Landmark = keyof typeof LANDMARK_NAMES;
export const WORLD_OBJECT_NAMES = {
  ...WORLD_ITEM_NAMES,
  cache: "Energy cache",
  pool: "Surface pool",
  ...LANDMARK_NAMES,
} as const;
export type WorldObjectKind = keyof typeof WORLD_OBJECT_NAMES;
export type EnergyPhase = "surge" | "lull";
type FormBehavior = "rooted" | "roaming" | "flux";
const HABITATS = ["basin", "ridge", "field"] as const;

export interface ShapePoint {
  readonly x: number;
  readonly y: number;
}

export interface Genome {
  readonly hue: number;
  readonly growthRate: number;
  readonly dormancy: number;
  readonly metabolism: number;
  readonly spread: number;
  readonly temperament?: number;
  readonly lift?: number;
}

export interface FormMove {
  readonly from: HexCoordinate;
  readonly tick: number;
  readonly mode: "walk" | "flight";
  readonly distance: number;
  readonly cost: number;
  readonly droppedEnergy?: number;
}

export interface Thing {
  readonly id: string;
  readonly generation: number;
  readonly genome: Genome;
  readonly shape: readonly ShapePoint[];
  readonly stroke: string;
  readonly fill: string;
  readonly animation: ThingAnimation;
  readonly baseRotation: number;
  readonly waitTicks: number;
  readonly growthTicks: number;
  readonly lineageNumber?: number;
  phase: ThingPhase;
  waitedTicks: number;
  progressTicks: number;
  readySinceTick?: number;
  maturePulseAt?: number;
  nextBehaviorTick?: number;
  decaysAt?: number;
  storedEnergy?: number;
  storedHydration?: number;
  lastMove?: FormMove;
  pollenHue?: number;
}

function temperament(genome: Genome): number {
  return genome.temperament ?? genome.hue / 360;
}

export function formBehavior(genome: Genome): FormBehavior {
  const trait = temperament(genome);
  return trait < 0.22 ? "rooted" : trait > 0.78 ? "roaming" : "flux";
}

export function flightRange(genome: Genome): number {
  const lift = genome.lift ?? BASE_LIFT;
  return formBehavior(genome) !== "roaming" || lift < 0.5
    ? 0
    : 2 + Math.min(4, Math.floor((lift - 0.5) * 10));
}

function fluxChargePhase(genome: Genome): EnergyPhase {
  return temperament(genome) < 0.5 ? "surge" : "lull";
}

export function waterSpecialist(
  behavior: FormBehavior,
  traits: ReturnType<typeof anatomyTraits>,
): boolean {
  return behavior === "rooted"
    ? traits.canopy < 0
    : behavior === "flux"
      ? traits.reservoir >= 0
      : traits.feelers < 0;
}

function prefersWater(form: Thing): boolean {
  return waterSpecialist(formBehavior(form.genome), anatomyTraits(form.genome, form.shape));
}

export function specialization({ genome, shape }: Pick<Thing, "genome" | "shape">): string {
  const traits = anatomyTraits(genome, shape);
  switch (formBehavior(genome)) {
    case "rooted":
      return traits.canopy >= 0 ? "Fan leaves · Draws more energy" : "Taproot · Draws more water";
    case "flux":
      return traits.reservoir >= 0
        ? "Cup petals · Favors dry soil"
        : "Star petals · Favors low energy";
    default:
      return traits.feelers >= 0 ? "Club antennae · Seeks fruit" : "Forked antennae · Seeks water";
  }
}

export function formBehaviorLabel(genome: Genome): string {
  switch (formBehavior(genome)) {
    case "rooted":
      return "Rooted";
    case "roaming":
      return "Roaming";
    default:
      return fluxChargePhase(genome) === "surge" ? "Surge flux" : "Lull flux";
  }
}

export function maturePulseRemaining(thing: Thing, tick: number): number | undefined {
  if (thing.phase !== "ready") return undefined;
  if (thing.maturePulseAt !== undefined) return thing.maturePulseAt - tick;
  if (thing.readySinceTick !== undefined)
    return thing.readySinceTick + LEGACY_MATURE_PULSE_TICKS - tick;
  return undefined;
}

export function collectibleForm({ things }: SimulationCell): Thing | undefined {
  return things.find(({ phase }) => phase === "ready");
}

export function canSeedCell(cell: SimulationCell): boolean {
  return cell.buildable && cell.things.length < MAX_THINGS_PER_CELL;
}

export function canClearCell(cell: SimulationCell): boolean {
  return Boolean(cell.things.length || cell.imprints.length || cell.items?.egg);
}

export function releasableCacheEnergy(cell: SimulationCell): number {
  return cell.buildable ? Math.min(cell.cachedEnergy, Math.max(0, 1 - cell.energy)) : 0;
}

interface MatureAction {
  readonly cell: SimulationCell;
  readonly thing: Thing;
  readonly pulse: boolean;
  readonly act: boolean;
}

export interface Imprint {
  readonly shape: readonly ShapePoint[];
  readonly genome?: Genome;
  readonly stroke: string;
  readonly fill: string;
  readonly rotation: number;
  readonly scale: number;
}

export interface Specimen {
  readonly number: number;
  readonly origin: HexCoordinate;
  readonly terrain: Terrain;
  readonly form: Readonly<Thing>;
}

export interface PlantingMatch {
  readonly site: SimulationCell;
  pollen?: { site: SimulationCell; donor: Thing; distance: number };
  trade?: SimulationCell;
}

export interface LineageHabitat {
  readonly terrain: (typeof HABITATS)[number];
  readonly forms: number;
  readonly highestGeneration: number;
  readonly meanDormancy: number | null;
  readonly example: HexCoordinate | null;
}

interface ParentTraits {
  readonly genome: Genome;
  readonly shape?: readonly ShapePoint[];
  readonly carriedDormancy?: number;
  readonly lineageNumber?: number;
}

export function specimenLineage(specimen: Specimen): number {
  return specimen.form.lineageNumber ?? specimen.number;
}

export interface Generator {
  readonly id: string;
  readonly hue: number;
  readonly cycleTicks: number;
  readonly output: number;
  progressTicks: number;
}

export interface Mote {
  readonly id: string;
  readonly hue: number;
  readonly payload: number;
  readonly moveEvery: number;
  readonly lifespan: number;
  key: string;
  previousKey: string;
  direction: number;
  moveTimer: number;
  age: number;
  carriedDormancy?: number;
}

export interface SimulationCell extends HexCoordinate {
  readonly index: number;
  readonly key: string;
  readonly buildable: boolean;
  readonly terrain: Terrain;
  readonly elevation: number;
  readonly moisture: number;
  readonly landmark: Landmark | null;
  readonly things: Thing[];
  readonly imprints: Imprint[];
  items: WorldItems | undefined;
  energy: number;
  cachedEnergy: number;
  hydration: number;
  surfaceWater: number;
  resonance: number;
  generator: Generator | null;
}

export type WorldEventKind =
  | "seed"
  | "clear"
  | "collect"
  | "cache-drop"
  | "cache-release"
  | "pulse"
  | "mature"
  | "mature-pulse"
  | "egg-laid"
  | "hatch"
  | "pod-formed"
  | "pod-drift"
  | "pod"
  | "fruit-grown"
  | "fruit-eaten"
  | "husk-drop"
  | "decay"
  | "litter-drift"
  | "landing"
  | "splash"
  | "mote-release"
  | "mote-trait"
  | "mote-feed"
  | "mote-fade"
  | "mote-settle"
  | "pool-deep"
  | "salt-form"
  | "salt-wash"
  | "flux-release"
  | "pollen"
  | "exchange"
  | "energy-flow"
  | "water-flow";

interface EnergyLink {
  readonly target: SimulationCell;
  readonly amount: number;
}

type CellSnapshot = Pick<
  SimulationCell,
  "energy" | "resonance" | "generator" | "things" | "imprints"
> & { hydration?: number; surfaceWater?: number; cachedEnergy?: number; items?: WorldItems };

export interface SimulationSnapshot {
  readonly seed: number;
  readonly randomState: number;
  readonly ticks: number;
  readonly samples: number;
  readonly paused: boolean;
  readonly accumulatorMs: number;
  readonly nextThingId: number;
  readonly nextMoteId: number;
  readonly cells: CellSnapshot[];
  readonly motes: Mote[];
  readonly selectedKeys: string[];
  readonly activity: string[];
  readonly specimens?: Specimen[];
  readonly weather?: CloudState[];
}

const ANIMATIONS: readonly ThingAnimation[] = [
  "shrink",
  "shrink-alt",
  "spin-clockwise",
  "spin-counterclockwise",
  "spin-and-shrink-clockwise",
  "spin-and-shrink-counterclockwise",
];

const TERRAIN_HYDRATION = { basin: 0.75, field: 0.48, ridge: 0.24, void: 0 } as const;
const TERRAIN_EVAPORATION = { basin: 0.006, field: 0.009, ridge: 0.014, void: 0 } as const;
const TERRAIN_INFILTRATION = { basin: 0.014, field: 0.014, ridge: 0.0055, void: 0 } as const;
const TERRAIN_POOL_DEPTH = { basin: 0.036, field: 0.009, ridge: 0.002, void: 0 } as const;
const OUTCROP_EXPOSURE = 0.65;

function terrainHydration(terrain: Terrain, moisture: number, landmark: Landmark | null): number {
  if (terrain === "void") return 0;
  return (
    TERRAIN_HYDRATION[terrain] + (moisture - 0.5) * 0.14 + (landmark === "seep-stone" ? 0.12 : 0)
  );
}

function terrainLandmark(terrain: Terrain, roll: number): Landmark | null {
  if (terrain === "ridge" && roll < 0.05) return "outcrop";
  if (terrain === "basin" && roll < 0.06) return "seep-stone";
  if (terrain === "field") {
    if (roll < 0.008) return "outcrop";
    if (roll < 0.016) return "seep-stone";
  }
  return null;
}

const INITIAL_OFFSETS: readonly HexCoordinate[] = [
  { column: -8, row: -6 },
  { column: -3, row: -7 },
  { column: 4, row: -6 },
  { column: 8, row: -2 },
  { column: -9, row: 0 },
  { column: -4, row: 2 },
  { column: 3, row: 1 },
  { column: 9, row: 5 },
  { column: -6, row: 7 },
  { column: 1, row: 8 },
  { column: 6, row: 7 },
];

function fractalNoise(column: number, row: number, seed: number): number {
  return (
    valueNoise(column, row, 28, seed) * 0.55 +
    valueNoise(column, row, 13, seed + 1_019) * 0.3 +
    valueNoise(column, row, 6, seed + 7_919) * 0.15
  );
}

// Save thumbnails and world generation share this pure seed projection.
export function terrainAt(column: number, row: number, seed: number) {
  const elevation = fractalNoise(column, row, seed + 17);
  const moisture = fractalNoise(column + 31, row - 19, seed + 9_973);
  const isOriginalVoid = column === 2 && row === 2;
  const isProceduralVoid =
    elevation < 0.16 ||
    (elevation > 0.84 && moisture < 0.38) ||
    (Math.abs(elevation - 0.49) < 0.012 && moisture < 0.24);
  const terrain: Terrain =
    isOriginalVoid || isProceduralVoid
      ? "void"
      : elevation > 0.66
        ? "ridge"
        : moisture > 0.64
          ? "basin"
          : "field";
  return { elevation, moisture, terrain };
}

function mutateValue(
  random: () => number,
  value: number,
  range: number,
  minimum: number,
  maximum: number,
): number {
  return clamp(value + (random() - 0.5) * range, minimum, maximum);
}

function hueDistance(first: number, second: number): number {
  const distance = Math.abs(first - second);
  return Math.min(distance, 360 - distance);
}

function affinity(first: number, second: number): number {
  return clamp(1 - hueDistance(first, second) / 72);
}

// Recombine before the usual mutation. Retaining the seed parent's point count
// keeps the mutation draws aligned with a single-parent sprout.
export function cross(parent: Thing, partner: Thing) {
  const a = parent.genome,
    b = partner.genome;
  const arc = ((b.hue - a.hue + 540) % 360) - 180;
  return {
    lineageNumber: parent.lineageNumber,
    genome: {
      hue: (a.hue + arc / 2 + 360) % 360,
      growthRate: a.growthRate,
      metabolism: b.metabolism,
      dormancy: (a.dormancy + b.dormancy) / 2,
      spread: a.spread,
      temperament: (temperament(a) + temperament(b)) / 2,
      lift: b.lift ?? BASE_LIFT,
    },
    shape: parent.shape.map((point, i) =>
      i % 2 ? (partner.shape[i % partner.shape.length] ?? point) : point,
    ),
  };
}

function pollenDistance(first: Thing, second: Thing): number {
  const distance = hueDistance(first.genome.hue, second.genome.hue);
  return distance > 0 && distance < 72 ? distance : Infinity;
}

function dormancyLevel(dormancy: number): number {
  return clamp((dormancy - 0.4) / 1.4);
}

function saltStrength(cell: SimulationCell): number {
  return clamp((cell.items?.saltCrust ?? 0) / FRESH_SALT_CRUST);
}

function seedbedQuality(cell: SimulationCell, dormancy: number): number {
  const tolerance = dormancyLevel(dormancy);
  const waterNeed = 0.45 - tolerance * 0.22;
  const water = cell.hydration + Math.min(cell.surfaceWater, DEEP_POOL_WATER);
  const dry = 1 - clamp(water / waterNeed);
  const flooded = clamp((cell.surfaceWater - DEEP_POOL_WATER) / 0.085);
  const salt = saltStrength(cell) * 0.28 * (1 - tolerance);
  return (1 - dry * 0.65) * (1 - flooded * 0.65) * (1 - salt);
}

function eggNeeds(cell: SimulationCell, egg: Egg): string | undefined {
  if (cell.things.length >= MAX_THINGS_PER_CELL) return "Waiting for room";
  if (cell.surfaceWater >= DEEP_POOL_WATER) return "Waiting for pool to drain";
  const tolerance = dormancyLevel(egg.offspring.genome.dormancy);
  const water = cell.hydration + cell.surfaceWater;
  const waterNeed = 0.39 - tolerance * 0.19;
  if (water < waterNeed) return "Waiting for water";
  if (water < waterNeed + saltStrength(cell) * 0.08 * (1 - tolerance)) {
    return "Needs more water in salty soil";
  }
  if (cell.energy < 0.11) return "Waiting for energy";
  return undefined;
}

function eggIncubation(cell: SimulationCell, egg: Egg, temperature: number) {
  if (temperature < EGG_COLD_TEMPERATURE) return { rate: 0.5, note: "Slower in the cold" };
  const exposure = cell.landmark === "outcrop" ? OUTCROP_EXPOSURE : 1;
  const heat = (temperature - 38) * exposure;
  const tolerance = 8 + dormancyLevel(egg.offspring.genome.dormancy) * 5;
  if (heat >= tolerance + 4) return { rate: 0, note: "Waiting for the ground to cool" };
  if (heat >= tolerance) return { rate: 0.5, note: "Slower in the heat" };
  return { rate: 1, note: "" };
}

const DECOMPOSITION = {
  flooded: { rate: 0.01, description: "Waterlogged soil slows decay" },
  dry: { rate: 0.007, description: "Dry soil slows decay" },
  cold: { rate: 0.012, description: "Cold slows decay" },
  damp: { rate: 0.044, description: "Decays quickly in warm, damp soil" },
  mild: { rate: 0.024, description: "Slowly releases energy and water" },
} as const;

function decompositionAt(cell: SimulationCell, temperature: number) {
  if (cell.surfaceWater >= DEEP_POOL_WATER || cell.hydration >= 0.88) return DECOMPOSITION.flooded;
  if (cell.hydration < 0.28) return DECOMPOSITION.dry;
  if (temperature < 18) return DECOMPOSITION.cold;
  if (cell.hydration >= 0.45 && temperature >= 24 && temperature <= 42) return DECOMPOSITION.damp;
  return DECOMPOSITION.mild;
}

function cloneThing(thing: Thing): Thing {
  const copy: Thing = {
    ...thing,
    genome: { ...thing.genome },
    shape: thing.shape.map(({ x, y }) => ({ x, y })),
  };
  if (thing.lastMove) {
    copy.lastMove = {
      ...thing.lastMove,
      from: { column: thing.lastMove.from.column, row: thing.lastMove.from.row },
    };
  }
  return copy;
}

function cloneImprint(imprint: Imprint): Imprint {
  return {
    ...imprint,
    shape: imprint.shape.map(({ x, y }) => ({ x, y })),
    ...(imprint.genome ? { genome: { ...imprint.genome } } : {}),
  };
}

function cloneItems(items: WorldItems): WorldItems {
  const copy: WorldItems = {};
  if (items.fruit) copy.fruit = { ...items.fruit };
  if (items.egg) copy.egg = { ...items.egg, offspring: cloneThing(items.egg.offspring) };
  if (items.pod) copy.pod = { ...items.pod };
  if (items.husk) copy.husk = { ...items.husk };
  if (items.litter) copy.litter = { ...items.litter };
  if (items.saltCrust !== undefined) copy.saltCrust = items.saltCrust;
  return copy;
}

function cloneSpecimen(specimen: Specimen): Specimen {
  return {
    number: specimen.number,
    origin: { column: specimen.origin.column, row: specimen.origin.row },
    terrain: specimen.terrain,
    form: cloneThing(specimen.form),
  };
}

function addLitter(cell: SimulationCell, energy: number, water: number): void {
  const items = (cell.items ??= {});
  const litter = (items.litter ??= { energy: 0, water: 0 });
  litter.energy += energy;
  litter.water += water;
}

function pruneItems(cell: SimulationCell): void {
  const items = cell.items;
  if (
    items &&
    !items.fruit &&
    !items.egg &&
    !items.pod &&
    !items.husk &&
    !items.saltCrust &&
    !items.litter
  ) {
    cell.items = undefined;
  }
}

function returnGroundWater(cell: SimulationCell, amount: number): void {
  const soilWater = Math.min(amount, 1 - cell.hydration);
  cell.hydration += soilWater;
  cell.surfaceWater = Math.min(MAX_SURFACE_WATER, cell.surfaceWater + (amount - soilWater));
}

function drawWater(cell: SimulationCell, amount: number): void {
  const surface = Math.min(cell.surfaceWater, amount);
  cell.surfaceWater -= surface;
  cell.hydration -= amount - surface;
}

function growthDemand(cell: SimulationCell): number {
  return cell.things.reduce(
    (demand, thing) =>
      thing.phase === "growing"
        ? demand +
          thing.genome.metabolism * 0.006 * (1 - dormancyLevel(thing.genome.dormancy) * 0.5)
        : demand,
    0,
  );
}

function growthCoverage(energy: number, demand: number): number {
  const budget = Math.min(energy, 0.006 + energy * 0.045);
  return demand > 0 ? clamp(budget / demand) : 1;
}

function nearestFormByHue(
  cell: SimulationCell,
  hue: number,
  phase?: ThingPhase,
): Thing | undefined {
  let nearest: Thing | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const thing of cell.things) {
    if (phase && thing.phase !== phase) continue;
    const candidateDistance = hueDistance(thing.genome.hue, hue);
    if (candidateDistance >= distance) continue;
    nearest = thing;
    distance = candidateDistance;
  }
  return nearest;
}

export function thingProgress(thing: Thing, tickFraction = 0): number {
  if (thing.phase === "ready") return 1;
  if (thing.phase === "waiting") return 0;
  const interpolatedGrowth = tickFraction * thing.genome.growthRate;
  return Math.min(1, (thing.progressTicks + interpolatedGrowth) / thing.growthTicks);
}

export function thingRotation(thing: Thing, progress: number): number {
  const tilt = (thing.baseRotation / (Math.PI * 2) - 0.5) * 0.42;
  const sway = Math.sin(progress * Math.PI) * 0.24;
  if (thing.animation === "spin-clockwise" || thing.animation === "spin-and-shrink-clockwise") {
    return tilt + sway;
  }
  if (
    thing.animation === "spin-counterclockwise" ||
    thing.animation === "spin-and-shrink-counterclockwise"
  ) {
    return tilt - sway;
  }
  return tilt;
}

export function thingScale(thing: Thing, progress: number): number {
  const start =
    thing.animation === "shrink" ||
    thing.animation === "shrink-alt" ||
    thing.animation === "spin-and-shrink-clockwise" ||
    thing.animation === "spin-and-shrink-counterclockwise"
      ? 0.68
      : 0.8;
  return start + progress * (1 - start);
}

export function generatorProgress(generator: Generator, tickFraction = 0, rate = 1): number {
  return Math.min(1, (generator.progressTicks + clamp(tickFraction) * rate) / generator.cycleTicks);
}

export class Simulation {
  readonly columns = MAP_COLUMNS;
  readonly rows = MAP_ROWS;
  readonly seed: number;
  readonly weather: Weather;
  readonly cells = new Map<string, SimulationCell>();
  readonly selectedKeys = new Set<string>();
  readonly motes: Mote[] = [];
  readonly specimens: Specimen[] = [];
  onEvent?: (
    kind: WorldEventKind,
    cell: SimulationCell,
    target?: SimulationCell,
    form?: Readonly<Thing>,
  ) => void;
  activity: string[];
  samples = 0;
  ticks = 0;
  paused = false;
  private readonly random: () => number;
  private readonly hasCustomRandom: boolean;
  private randomState: number;
  private readonly nextEnergy = new Float32Array(MAP_CELLS);
  private readonly nextHydration = new Float32Array(MAP_CELLS);
  private readonly nextSurfaceWater = new Float64Array(MAP_CELLS);
  private readonly cellEnergy = new Float64Array(MAP_CELLS);
  private readonly cellHydration = new Float64Array(MAP_CELLS);
  private readonly cellElevation = new Float64Array(MAP_CELLS);
  private readonly cellActive = new Uint8Array(MAP_CELLS);
  private readonly runoff = new Float32Array(MAP_CELLS);
  private readonly runoffTarget = new Int16Array(MAP_CELLS);
  private readonly liveCells: SimulationCell[] = [];
  private readonly litterTransfers: {
    origin: SimulationCell;
    target: SimulationCell;
    energy: number;
    water: number;
  }[] = [];
  private readonly podDrifts = new Map<
    SimulationCell,
    { origin: SimulationCell; pod: FloatingPod }
  >();
  private readonly itemCells: SimulationCell[] = [];
  private readonly generatorCells: SimulationCell[] = [];
  private readonly populatedCells: SimulationCell[] = [];
  private readonly resourceCells: (SimulationCell | undefined)[] = Array.from(
    { length: MAP_COLUMNS * MAP_ROWS },
    () => undefined,
  );
  private accumulatorMs = 0;
  private nextThingId = 1;
  private nextMoteId = 1;

  constructor(random?: () => number, populate = true, seed?: number) {
    const seedSource = random ?? Math.random;
    this.seed = (seed ?? Math.floor(seedSource() * 4_294_967_295)) >>> 0;
    this.weather = new Weather(this.columns, this.rows, this.seed);
    this.randomState = this.seed;
    this.hasCustomRandom = random !== undefined;
    this.random =
      random ??
      (() => {
        this.randomState = (this.randomState + 0x6d2b79f5) >>> 0;
        let value = this.randomState;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
      });
    this.activity = [
      `Procedural lattice ${this.seedLabel} online: ${MAP_COLUMNS} × ${MAP_ROWS} cells.`,
      "Sources diffuse energy and release autonomous motes.",
      "Collect mature forms from Cell Actions. Pulse to energize nearby cells.",
    ];

    this.generateCells();
    if (populate) {
      this.installGenerators();
      this.seedInitialEcology();
    }
  }

  snapshot(): SimulationSnapshot {
    if (this.hasCustomRandom) throw new Error("Custom random sources cannot be saved");
    const cells: CellSnapshot[] = [];
    for (const cell of this.cells.values()) {
      cells.push({
        energy: cell.energy,
        cachedEnergy: cell.cachedEnergy || undefined,
        hydration: cell.hydration,
        surfaceWater: cell.surfaceWater || undefined,
        resonance: cell.resonance,
        generator: cell.generator ? { ...cell.generator } : null,
        things: cell.things.length > 0 ? cell.things.map(cloneThing) : [],
        imprints: cell.imprints.length > 0 ? cell.imprints.map(cloneImprint) : [],
        items: cell.items ? cloneItems(cell.items) : undefined,
      });
    }
    return {
      seed: this.seed,
      randomState: this.randomState,
      ticks: this.ticks,
      samples: this.samples,
      paused: this.paused,
      accumulatorMs: this.accumulatorMs,
      nextThingId: this.nextThingId,
      nextMoteId: this.nextMoteId,
      cells,
      motes: this.motes.map((mote) => ({ ...mote })),
      selectedKeys: [...this.selectedKeys],
      activity: [...this.activity],
      specimens: this.specimens.map(cloneSpecimen),
      weather: this.weather.snapshot(),
    };
  }

  static restore(snapshot: SimulationSnapshot): Simulation {
    if (snapshot.cells.length !== MAP_COLUMNS * MAP_ROWS) {
      throw new Error("Saved world has an invalid map size");
    }
    const { accumulatorMs, ticks, samples, nextThingId, nextMoteId, seed, randomState } = snapshot;
    if (
      !Number.isFinite(accumulatorMs) ||
      accumulatorMs < 0 ||
      accumulatorMs >= TICK_MS ||
      ![ticks, samples, nextThingId, nextMoteId, seed, randomState].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      )
    ) {
      throw new Error("Saved world has invalid timing or counters");
    }
    const simulation = new Simulation(undefined, false, seed);
    simulation.randomState = randomState;
    simulation.ticks = ticks;
    simulation.weather.restore(snapshot.weather, ticks);
    simulation.samples = samples;
    simulation.paused = snapshot.paused;
    simulation.accumulatorMs = accumulatorMs;
    simulation.nextThingId = nextThingId;
    simulation.nextMoteId = nextMoteId;
    for (const mote of snapshot.motes) simulation.motes.push({ ...mote });
    if (snapshot.specimens) {
      for (const specimen of snapshot.specimens) {
        simulation.specimens.push(cloneSpecimen(specimen));
      }
    }
    simulation.activity = [...snapshot.activity];
    for (const key of snapshot.selectedKeys) simulation.selectCell(key, "add");
    for (const cell of simulation.cells.values()) {
      const saved = snapshot.cells[cell.index]!;
      if (Number.isFinite(saved.energy)) cell.energy = clamp(saved.energy);
      if (cell.buildable && saved.hydration !== undefined && Number.isFinite(saved.hydration)) {
        cell.hydration = clamp(saved.hydration);
      }
      if (
        cell.buildable &&
        saved.surfaceWater !== undefined &&
        Number.isFinite(saved.surfaceWater)
      ) {
        cell.surfaceWater = clamp(saved.surfaceWater, 0, MAX_SURFACE_WATER);
      }
      if (
        cell.buildable &&
        saved.cachedEnergy !== undefined &&
        Number.isFinite(saved.cachedEnergy)
      ) {
        cell.cachedEnergy = clamp(saved.cachedEnergy, 0, MAX_CACHE_ENERGY);
      }
      if (Number.isFinite(saved.resonance)) cell.resonance = clamp(saved.resonance);
      cell.generator = saved.generator ? { ...saved.generator } : null;
      if (cell.buildable) {
        cell.items = saved.items ? cloneItems(saved.items) : undefined;
        const { husk, litter } = cell.items ?? {};
        if (husk?.water !== undefined) {
          husk.water = Number.isFinite(husk.water) ? clamp(husk.water, 0, HUSK_WATER_CAPACITY) : 0;
        }
        if (litter) {
          litter.energy = Number.isFinite(litter.energy) ? Math.max(0, litter.energy) : 0;
          litter.water = Number.isFinite(litter.water) ? Math.max(0, litter.water) : 0;
          if (!litter.energy && !litter.water) delete cell.items?.litter;
        }
        pruneItems(cell);
      }
      for (const thing of saved.things) cell.things.push(cloneThing(thing));
      for (const imprint of saved.imprints) cell.imprints.push(cloneImprint(imprint));
    }
    return simulation;
  }

  get seedLabel(): string {
    return this.seed.toString(16).padStart(8, "0").toUpperCase();
  }

  decompositionStatus(cell: SimulationCell): string {
    return decompositionAt(cell, this.weather.at(cell).temperature).description;
  }

  eggStatus(cell: SimulationCell): string {
    const egg = cell.items?.egg;
    if (!egg) return "";
    const needs = eggNeeds(cell, egg);
    if (needs) return needs;
    const { rate, note } = eggIncubation(cell, egg, this.weather.at(cell).temperature);
    if (rate === 0) return note;
    if (egg.remaining === 0) {
      return this.thingCount >= MAX_WORLD_THINGS
        ? "Waiting for room in the world"
        : "Ready to hatch";
    }
    const progress = Math.floor((1 - egg.remaining / egg.incubationTicks) * 100);
    return `Incubating · ${progress}%${note ? ` · ${note}` : ""}`;
  }

  get thingCount(): number {
    let forms = 0;
    for (const cell of this.cells.values()) forms += cell.things.length;
    return forms;
  }

  get readyCount(): number {
    return this.worldStats.ready;
  }

  get growingCount(): number {
    let growing = 0;
    for (const cell of this.cells.values()) {
      for (const thing of cell.things) if (thing.phase === "growing") growing += 1;
    }
    return growing;
  }

  get waitingCount(): number {
    return this.thingCount - this.readyCount - this.growingCount;
  }

  get generatorCount(): number {
    return this.worldStats.sources;
  }

  get averageEnergy(): number {
    return this.worldStats.averageEnergy;
  }

  get worldStats(): {
    readonly forms: number;
    readonly ready: number;
    readonly sources: number;
    readonly averageEnergy: number;
  } {
    let forms = 0;
    let ready = 0;
    let sources = 0;
    let energy = 0;
    let buildable = 0;
    for (const cell of this.cells.values()) {
      forms += cell.things.length;
      for (const thing of cell.things) if (thing.phase === "ready") ready += 1;
      if (cell.generator) sources += 1;
      if (cell.buildable) {
        energy += cell.energy;
        buildable += 1;
      }
    }
    return { forms, ready, sources, averageEnergy: buildable > 0 ? energy / buildable : 0 };
  }

  get tickFraction(): number {
    return this.accumulatorMs / TICK_MS;
  }

  get energyPhase(): EnergyPhase {
    return Math.floor(this.ticks / ENERGY_PHASE_TICKS) % 2 === 0 ? "surge" : "lull";
  }

  get energyPhaseRemaining(): number {
    return (ENERGY_PHASE_TICKS - (this.ticks % ENERGY_PHASE_TICKS)) * TICK_MS;
  }

  get sourceRate(): number {
    return this.energyPhase === "surge" ? 1.25 : 0.65;
  }

  cellAt(coordinate: HexCoordinate | string): SimulationCell | undefined {
    return this.cells.get(typeof coordinate === "string" ? coordinate : hexKey(coordinate));
  }

  cellAtCoords(column: number, row: number): SimulationCell | undefined {
    if (column < 0 || column >= MAP_COLUMNS || row < 0 || row >= MAP_ROWS) return undefined;
    return this.cells.get(CELL_KEYS[row * MAP_COLUMNS + column]!);
  }

  nextReadyCell(afterIndex: number): SimulationCell | undefined {
    return this.nextMatchingCell(afterIndex, (cell) => Boolean(collectibleForm(cell)));
  }

  locateForm(form: Thing, previous: SimulationCell): SimulationCell | undefined {
    if (this.cells.get(previous.key) === previous && previous.things.includes(form))
      return previous;
    for (const cell of this.cells.values()) {
      if (cell.things.includes(form)) return cell;
    }
    return undefined;
  }

  nextRoamingForm(
    origin: SimulationCell,
    after?: Thing,
  ): { cell: SimulationCell; form: Thing } | undefined {
    const isRoaming = (form: Thing): boolean => formBehavior(form.genome) === "roaming";
    const start = after ? origin.things.indexOf(after) : -1;
    const local = origin.things.find((form, index) => index > start && isRoaming(form));
    if (local) return { cell: origin, form: local };
    const cell = this.nextMatchingCell(origin.index, (candidate) =>
      candidate.things.some(isRoaming),
    );
    const form = cell?.things.find(isRoaming);
    return cell && form ? { cell, form } : undefined;
  }

  nextObjectCell(afterIndex: number, kind?: WorldObjectKind): SimulationCell | undefined {
    return this.nextMatchingCell(afterIndex, (cell) => {
      switch (kind) {
        case undefined:
          return Boolean(
            cell.landmark ||
            cell.cachedEnergy > 0 ||
            cell.surfaceWater >= VISIBLE_SURFACE_WATER ||
            (cell.items && WORLD_ITEM_KINDS.some((key) => cell.items?.[key])),
          );
        case "cache":
          return cell.cachedEnergy > 0;
        case "pool":
          return cell.surfaceWater >= VISIBLE_SURFACE_WATER;
        case "outcrop":
        case "seep-stone":
          return cell.landmark === kind;
        default:
          return Boolean(cell.items?.[kind]);
      }
    });
  }

  nextWeatherCell(after: HexCoordinate, kind: WeatherFindCondition): SimulationCell | undefined {
    const { columns, patches } = this.weather;
    const start = this.weather.patchIndex(after);
    for (let offset = 1; offset <= patches.length; offset += 1) {
      const index = (start + offset) % patches.length;
      const condition = weatherCondition(patches[index]!);
      if (kind !== condition && !(kind === "rain" && condition === "heavy-rain")) continue;

      const left = (index % columns) * WEATHER_PATCH_SIZE;
      const top = Math.floor(index / columns) * WEATHER_PATCH_SIZE;
      const middle = Math.floor(WEATHER_PATCH_SIZE / 2);
      const center = this.cellAt({ column: left + middle, row: top + middle });
      if (center?.buildable) return center;

      for (let row = top; row < top + WEATHER_PATCH_SIZE; row += 1) {
        for (let column = left; column < left + WEATHER_PATCH_SIZE; column += 1) {
          const cell = this.cellAtCoords(column, row);
          if (cell?.buildable) return cell;
        }
      }
    }
    return undefined;
  }

  private nextMatchingCell(
    afterIndex: number,
    matches: (cell: SimulationCell) => boolean,
  ): SimulationCell | undefined {
    let first: SimulationCell | undefined;
    for (const cell of this.cells.values()) {
      if (!matches(cell)) continue;
      if (cell.index > afterIndex) return cell;
      first ??= cell;
    }
    return first;
  }

  energyLinksFrom(cell: SimulationCell): EnergyLink[] {
    return this.energyLinksFor(cell, false);
  }

  private energyLinksFor(cell: SimulationCell, useTickIndex: boolean): EnergyLink[] {
    let hasDonor = false;
    const cellThings = cell.things;
    for (let i = 0; i < cellThings.length; i += 1) {
      if (cellThings[i]!.phase === "ready") {
        hasDonor = true;
        break;
      }
    }
    if (!hasDonor) return [];

    const targets: SimulationCell[] = [];
    if (useTickIndex) {
      const base = cell.index * 6;
      const count = NEIGHBOR_COUNTS[cell.index]!;
      for (let i = 0; i < count; i += 1) {
        const target = this.resourceCells[NEIGHBOR_TABLE[base + i]!];
        if (!target || target.things.length === 0) continue;
        for (let j = 0; j < target.things.length; j += 1) {
          if (target.things[j]!.phase === "growing") {
            targets.push(target);
            break;
          }
        }
      }
    } else {
      const keys = NEIGHBOR_KEYS[cell.index]!;
      for (let i = 0; i < keys.length; i += 1) {
        const target = this.cells.get(keys[i]!);
        if (!target || target.things.length === 0) continue;
        for (let j = 0; j < target.things.length; j += 1) {
          if (target.things[j]!.phase === "growing") {
            targets.push(target);
            break;
          }
        }
      }
    }
    const targetCount = targets.length;
    if (targetCount === 0) return [];

    LINK_AMOUNTS.fill(0, 0, targetCount);
    for (let d = 0; d < cellThings.length; d += 1) {
      const donor = cellThings[d]!;
      if (donor.phase !== "ready") continue;
      let totalMatch = 0;
      let bestMatch = 0;
      for (let t = 0; t < targetCount; t += 1) {
        let best = 0;
        const things = targets[t]!.things;
        for (let j = 0; j < things.length; j += 1) {
          const thing = things[j]!;
          if (thing.phase === "growing") {
            const match = affinity(donor.genome.hue, thing.genome.hue);
            if (match > best) best = match;
          }
        }
        LINK_MATCHES[t] = best;
        totalMatch += best;
        if (best > bestMatch) bestMatch = best;
      }
      if (totalMatch === 0) continue;
      // More neighbors split the surplus. The best match limits how much leaves the source hex.
      const surplus = MATURE_OUTPUT * donor.genome.metabolism * (0.25 + donor.genome.spread);
      const shared = surplus * bestMatch;
      for (let t = 0; t < targetCount; t += 1) {
        LINK_AMOUNTS[t] = LINK_AMOUNTS[t]! + (shared * LINK_MATCHES[t]!) / totalMatch;
      }
    }

    const links: EnergyLink[] = [];
    for (let t = 0; t < targetCount; t += 1) {
      const amount = LINK_AMOUNTS[t]!;
      if (amount > 0) links.push({ target: targets[t]!, amount });
    }
    return links;
  }

  inspectInteractions(cell: SimulationCell): {
    readonly sending: number;
    readonly receiving: number;
    readonly contested: boolean;
    readonly waterlogged: boolean;
  } {
    return {
      sending: this.energyLinksFrom(cell).length,
      receiving: NEIGHBOR_KEYS[cell.index]!.filter((key) => {
        const neighbor = this.cells.get(key);
        return neighbor && this.energyLinksFrom(neighbor).some(({ target }) => target === cell);
      }).length,
      contested:
        cell.things.filter(({ phase }) => phase === "growing").length > 1 &&
        growthCoverage(cell.energy, growthDemand(cell)) < 1,
      waterlogged:
        cell.surfaceWater > DEEP_POOL_WATER && cell.things.some(({ phase }) => phase === "growing"),
    };
  }

  selectCell(key: string, mode: SelectionMode = "replace"): boolean {
    const cell = this.cellAt(key);
    if (!cell) return false;

    if (mode === "replace") this.selectedKeys.clear();
    if (mode === "toggle" && this.selectedKeys.has(key)) {
      this.selectedKeys.delete(key);
      return false;
    }

    this.selectedKeys.add(key);
    return true;
  }

  clearSelection(): void {
    this.selectedKeys.clear();
  }

  lineageHabitats(lineageNumber: number): LineageHabitat[] {
    const habitats = {
      basin: { forms: 0, highestGeneration: 0, dormancy: 0, example: null as HexCoordinate | null },
      ridge: { forms: 0, highestGeneration: 0, dormancy: 0, example: null as HexCoordinate | null },
      field: { forms: 0, highestGeneration: 0, dormancy: 0, example: null as HexCoordinate | null },
    };
    for (const cell of this.cells.values()) {
      if (cell.terrain === "void") continue;
      const habitat = habitats[cell.terrain];
      for (const thing of cell.things) {
        if (thing.lineageNumber !== lineageNumber) continue;
        habitat.forms += 1;
        habitat.dormancy += thing.genome.dormancy;
        if (thing.generation > habitat.highestGeneration) {
          habitat.highestGeneration = thing.generation;
          habitat.example = { column: cell.column, row: cell.row };
        }
      }
    }
    return HABITATS.map((terrain) => {
      const { forms, highestGeneration, dormancy, example } = habitats[terrain];
      return {
        terrain,
        forms,
        highestGeneration,
        meanDormancy: forms ? dormancy / forms : null,
        example,
      };
    });
  }

  seedCells(keys: Iterable<string>, specimenNumber?: number): number {
    const specimen = this.specimens.find(({ number }) => number === specimenNumber);
    if (specimenNumber !== undefined && !specimen) return 0;
    const available = MAX_WORLD_THINGS - this.thingCount;
    if (available <= 0) return 0;
    let seeded = 0;
    for (const key of new Set(keys)) {
      if (seeded >= available) break;
      const cell = this.cellAt(key);
      if (!specimen) {
        if (cell && this.addThing(cell, 1)) {
          seeded += 1;
          this.onEvent?.("seed", cell);
        }
        continue;
      }
      if (!cell || !canSeedCell(cell)) continue;
      cell.things.push({
        ...specimen.form,
        id: `thing-${this.nextThingId++}`,
        lineageNumber: specimenLineage(specimen),
        phase: "waiting",
        waitedTicks: 0,
        progressTicks: 0,
        readySinceTick: undefined,
        maturePulseAt: undefined,
        nextBehaviorTick: undefined,
        decaysAt: undefined,
        storedEnergy: undefined,
        storedHydration: undefined,
        lastMove: undefined,
      });
      seeded += 1;
      this.onEvent?.("seed", cell);
    }
    if (seeded > 0) {
      this.log(
        specimen
          ? `Planted specimen ${specimen.number} in ${seeded} cells.`
          : `Seeded ${seeded} new ${seeded === 1 ? "thing" : "things"}.`,
      );
    }
    return seeded;
  }

  clearCells(keys: Iterable<string>): number {
    let cleared = 0;
    for (const key of new Set(keys)) {
      const cell = this.cellAt(key);
      if (!cell || !canClearCell(cell)) continue;
      for (const thing of cell.things) {
        cell.energy += thing.storedEnergy ?? 0;
        if (thing.storedHydration) returnGroundWater(cell, thing.storedHydration);
      }
      cell.energy = clamp(cell.energy);
      cell.things.length = 0;
      cell.imprints.length = 0;
      if (cell.items?.egg) {
        delete cell.items.egg;
        pruneItems(cell);
      }
      this.selectedKeys.delete(key);
      cleared += 1;
      this.onEvent?.("clear", cell);
    }
    if (cleared > 0) this.log(`Cleared ${cleared} ${cleared === 1 ? "cell" : "cells"}.`);
    return cleared;
  }

  collectCells(keys: Iterable<string>): number {
    let population = this.thingCount;
    let collected = 0;
    for (const key of new Set(keys)) {
      const cell = this.cellAt(key);
      if (!cell) continue;
      const form = collectibleForm(cell);
      if (!form) continue;
      population += this.pickThing(cell, form, population < MAX_WORLD_THINGS);
      collected += 1;
      this.onEvent?.("collect", cell);
    }
    return collected;
  }

  releaseCaches(keys: Iterable<string>): number {
    let released = 0;
    for (const key of new Set(keys)) {
      const cell = this.cellAt(key);
      if (!cell) continue;
      const energy = releasableCacheEnergy(cell);
      if (energy <= 0) continue;
      cell.cachedEnergy -= energy;
      cell.energy += energy;
      released += 1;
      this.onEvent?.("cache-release", cell);
    }
    return released;
  }

  pulseCells(keys: Iterable<string>): number {
    let pulsed = 0;
    for (const key of new Set(keys)) {
      const cell = this.cellAt(key);
      if (!cell?.buildable) continue;
      pulsed += 1;
      cell.energy = clamp(cell.energy + 0.32);
      cell.resonance = 1;
      for (const neighborKey of NEIGHBOR_KEYS[cell.index]!) {
        const neighbor = this.cells.get(neighborKey);
        if (!neighbor?.buildable) continue;
        neighbor.energy = clamp(neighbor.energy + 0.16);
        neighbor.resonance = Math.max(neighbor.resonance, 0.6);
      }
      const mote = cell.generator && this.addMote(cell, cell.generator.hue);
      this.onEvent?.("pulse", cell);
      if (mote) this.onEvent?.("mote-release", cell);
    }
    if (pulsed > 0)
      this.log(`Pulsed ${pulsed} ${pulsed === 1 ? "cell" : "cells"}; adjacent cells echoed.`);
    return pulsed;
  }

  advance(elapsedMs: number): number {
    if (this.paused || elapsedMs <= 0) return 0;
    this.accumulatorMs += elapsedMs;
    let processed = 0;
    while (this.accumulatorMs >= TICK_MS) {
      this.accumulatorMs -= TICK_MS;
      this.tick();
      processed += 1;
    }
    return processed;
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.log(paused ? "World clock paused." : "World clock resumed.");
  }

  private generateCells(): void {
    let index = 0;
    for (let row = 0; row < this.rows; row += 1) {
      for (let column = 0; column < this.columns; column += 1) {
        const key = CELL_KEYS[index]!;
        const { elevation, moisture, terrain } = terrainAt(column, row, this.seed);
        const buildable = terrain !== "void";
        const landmark = terrainLandmark(terrain, hashNoise(column, row, this.seed + 97_043));
        this.cells.set(key, {
          column,
          row,
          index,
          key,
          buildable,
          terrain,
          elevation,
          moisture,
          landmark,
          energy: buildable ? clamp(moisture * 0.12 + (terrain === "basin" ? 0.06 : 0)) : 0,
          cachedEnergy: 0,
          hydration: terrainHydration(terrain, moisture, landmark),
          surfaceWater: 0,
          resonance: 0,
          generator: null,
          things: [],
          imprints: [],
          items: undefined,
        });
        index += 1;
      }
    }
  }

  private installGenerators(): void {
    let nextGeneratorId = 1;
    for (let row = 7; row < this.rows; row += 14) {
      for (let column = 9; column < this.columns; column += 18) {
        const jittered = {
          column: column + Math.floor(hashNoise(column, row, this.seed + 401) * 9) - 4,
          row: row + Math.floor(hashNoise(column, row, this.seed + 809) * 7) - 3,
        };
        const cell = this.nearestBuildable(jittered, 6);
        if (!cell || cell.generator) continue;
        const variation = hashNoise(cell.column, cell.row, this.seed + 2_003);
        cell.generator = {
          id: `source-${nextGeneratorId++}`,
          hue: Math.floor(150 + variation * 90),
          cycleTicks: 14 + Math.floor(variation * 18),
          output: 0.022 + variation * 0.026,
          progressTicks: Math.floor(variation * 10),
        };
        cell.energy = Math.max(cell.energy, 0.38);
      }
    }
  }

  private seedInitialEcology(): void {
    const center = { column: Math.floor(this.columns / 2), row: Math.floor(this.rows / 2) };
    for (const [index, offset] of INITIAL_OFFSETS.entries()) {
      const cell = this.nearestBuildable(
        {
          column: center.column + offset.column,
          row: center.row + offset.row,
        },
        5,
      );
      const thing = this.addThing(cell, 1);
      if (!cell || !thing) continue;
      thing.phase = "growing";
      thing.waitedTicks = thing.waitTicks;
      thing.progressTicks = thing.growthTicks * (0.12 + this.random() * 0.62);

      if (index % 2 !== 0) continue;
      const nearby = NEIGHBOR_KEYS[cell.index]!.map((key) => this.cells.get(key)).filter(
        (candidate) => candidate?.buildable && candidate.things.length === 0,
      );
      const companion = this.addThing(
        nearby[Math.floor(this.random() * nearby.length)],
        thing.generation + 1,
        thing,
      );
      if (companion) {
        companion.phase = "growing";
        companion.waitedTicks = companion.waitTicks;
      }
    }

    let sourceIndex = 0;
    for (const cell of this.cells.values()) {
      if (!cell.generator) continue;
      if (sourceIndex % 4 === 0 && cell.things.length === 0) {
        const thing = this.addThing(cell, 1);
        if (thing) {
          thing.phase = "growing";
          thing.waitedTicks = thing.waitTicks;
          thing.progressTicks = thing.growthTicks * 0.2;
        }
      }
      if (sourceIndex % 2 === 0) this.addMote(cell, cell.generator.hue);
      sourceIndex += 1;
    }
  }

  private tick(): void {
    this.ticks += 1;
    this.weather.advance(this.ticks);
    this.balanceResources();
    this.tickGenerators();
    this.distributeMatureEnergy();
    const { matureActions, population } = this.tickThings();
    const afterItems = this.tickWorldItems(population);
    this.runMatureActions(matureActions, this.tickMotes(afterItems));
  }

  private balanceResources(): void {
    const sourceOutput = this.energyPhase === "surge" ? 1.45 : 0.46;
    const activeCells = this.resourceCells;
    const nextEnergy = this.nextEnergy;
    const nextHydration = this.nextHydration;
    const nextSurfaceWater = this.nextSurfaceWater;
    const cellEnergy = this.cellEnergy;
    const cellHydration = this.cellHydration;
    const cellElevation = this.cellElevation;
    const cellActive = this.cellActive;
    const runoffBuffer = this.runoff;
    const runoffTarget = this.runoffTarget;
    const liveCells = this.liveCells;
    const weatherPatches = this.weather.patches;
    nextSurfaceWater.fill(0);
    runoffBuffer.fill(0);
    runoffTarget.fill(-1);
    this.itemCells.length = 0;
    this.generatorCells.length = 0;
    this.populatedCells.length = 0;
    // Index the live map before reading any neighbors, including after cells are removed.
    const partialMap = this.cells.size !== MAP_CELLS;
    if (partialMap) {
      activeCells.fill(undefined);
      cellActive.fill(0);
    }
    let liveCount = 0;
    for (const cell of this.cells.values()) {
      liveCells[liveCount++] = cell;
      if (cell.resonance > 0) cell.resonance = cell.resonance < 0.02 ? 0 : cell.resonance * 0.78;
      const idx = cell.index;
      if (cell.buildable) {
        activeCells[idx] = cell;
        cellActive[idx] = 1;
        cellEnergy[idx] = cell.energy;
        cellHydration[idx] = cell.hydration;
        cellElevation[idx] = cell.elevation;
      } else if (!partialMap) {
        activeCells[idx] = undefined;
        cellActive[idx] = 0;
      }
    }
    liveCells.length = liveCount;

    for (let i = 0; i < liveCount; i += 1) {
      const cell = liveCells[i]!;
      const idx = cell.index;
      if (!cell.buildable) {
        nextEnergy[idx] = 0;
        nextHydration[idx] = 0;
        continue;
      }
      let adjacentEnergy = 0;
      let adjacentHydration = 0;
      let adjacentCount = 0;
      const weather = weatherPatches[PATCH_INDEX[idx]!]!;
      const surfaceWater = cell.surfaceWater + weather.rain;
      let downhillIndex = -1;
      const base = idx * 6;
      const end = base + NEIGHBOR_COUNTS[idx]!;
      if (surfaceWater > 0) {
        let downhillElevation = cell.elevation;
        for (let n = base; n < end; n += 1) {
          const neighborIdx = NEIGHBOR_TABLE[n]!;
          if (!cellActive[neighborIdx]) continue;
          adjacentEnergy += cellEnergy[neighborIdx]!;
          adjacentHydration += cellHydration[neighborIdx]!;
          adjacentCount += 1;
          const elevation = cellElevation[neighborIdx]!;
          if (elevation < downhillElevation) {
            downhillElevation = elevation;
            downhillIndex = neighborIdx;
          }
        }
      } else {
        for (let n = base; n < end; n += 1) {
          const neighborIdx = NEIGHBOR_TABLE[n]!;
          if (!cellActive[neighborIdx]) continue;
          adjacentEnergy += cellEnergy[neighborIdx]!;
          adjacentHydration += cellHydration[neighborIdx]!;
          adjacentCount += 1;
        }
      }
      const neighboringEnergy = adjacentCount > 0 ? adjacentEnergy / adjacentCount : cell.energy;
      let retention: number;
      let diffusion: number;
      let ambient: number;
      let baseHydration: number;
      let evaporationRate: number;
      let infiltrationRate: number;
      let poolDepth: number;
      if (cell.terrain === "field") {
        retention = 0.9;
        diffusion = 0.975 - 0.9;
        ambient = cell.moisture * 0.003;
        baseHydration = TERRAIN_HYDRATION.field;
        evaporationRate = TERRAIN_EVAPORATION.field;
        infiltrationRate = TERRAIN_INFILTRATION.field;
        poolDepth = TERRAIN_POOL_DEPTH.field;
      } else if (cell.terrain === "basin") {
        retention = 0.94;
        diffusion = 0.975 - 0.94;
        ambient = cell.moisture * 0.003 + 0.002;
        baseHydration = TERRAIN_HYDRATION.basin;
        evaporationRate = TERRAIN_EVAPORATION.basin;
        infiltrationRate = TERRAIN_INFILTRATION.basin;
        poolDepth = TERRAIN_POOL_DEPTH.basin;
      } else {
        retention = 0.85;
        diffusion = 0.115;
        ambient = cell.moisture * 0.003;
        baseHydration = TERRAIN_HYDRATION.ridge;
        evaporationRate = TERRAIN_EVAPORATION.ridge;
        infiltrationRate = TERRAIN_INFILTRATION.ridge;
        poolDepth = TERRAIN_POOL_DEPTH.ridge;
      }
      const generated = cell.generator ? cell.generator.output * sourceOutput : 0;
      let energy = clamp(
        cell.energy * retention + neighboringEnergy * diffusion + ambient + generated,
      );
      if (cell.cachedEnergy > 0) {
        const release = Math.min(
          cell.cachedEnergy,
          Math.max(0.00016, cell.cachedEnergy * 0.025),
          1 - energy,
        );
        cell.cachedEnergy -= release;
        energy += release;
      }
      nextEnergy[idx] = energy;
      const terrainTarget =
        baseHydration + (cell.moisture - 0.5) * 0.14 + (cell.landmark === "seep-stone" ? 0.12 : 0);
      const seepage = (adjacentHydration - cell.hydration * adjacentCount) * 0.003;
      const soil = cell.hydration + (terrainTarget - cell.hydration) * 0.018 + seepage;
      const shelter =
        (cell.landmark === "outcrop" ? OUTCROP_EXPOSURE : 1) * (cell.items?.husk ? 0.72 : 1);
      const hydration = this.weather.evaporate(weather, soil, evaporationRate * shelter);
      const infiltration = Math.min(surfaceWater, infiltrationRate * (1 - hydration));
      nextHydration[idx] = hydration + infiltration;
      if (surfaceWater > infiltration) {
        const remaining = this.weather.evaporate(
          weather,
          surfaceWater - infiltration,
          0.12 * shelter,
        );
        let runoff = 0;
        if (downhillIndex >= 0) {
          runoff = Math.max(0, remaining - poolDepth) * 0.32;
          nextSurfaceWater[downhillIndex] = nextSurfaceWater[downhillIndex]! + runoff;
          runoffBuffer[idx] = runoff;
        }
        // Incoming runoff soaks in or flows on the following tick, independent of map order.
        nextSurfaceWater[idx] = nextSurfaceWater[idx]! + remaining - runoff;
      }
      if (downhillIndex >= 0) runoffTarget[idx] = downhillIndex;
    }

    const onEvent = this.onEvent;
    for (let i = 0; i < liveCount; i += 1) {
      const cell = liveCells[i]!;
      const idx = cell.index;
      cell.energy = nextEnergy[idx]!;
      const hydration = nextHydration[idx]!;
      const previousWater = cell.surfaceWater;
      // The deepest pools drain excess water below the simulated soil layer.
      cell.surfaceWater = Math.min(nextSurfaceWater[idx]!, MAX_SURFACE_WATER);
      if (
        onEvent &&
        previousWater < DEEP_POOL_WATER &&
        cell.surfaceWater >= DEEP_POOL_WATER &&
        (cell.things.length || cell.items?.egg)
      ) {
        onEvent("pool-deep", cell);
      }
      if (
        cell.terrain === "basin" &&
        cell.hydration >= SALT_DRYNESS &&
        hydration < SALT_DRYNESS &&
        !cell.items?.saltCrust &&
        cell.surfaceWater < VISIBLE_SURFACE_WATER
      ) {
        const { rain, temperature } = weatherPatches[PATCH_INDEX[idx]!]!;
        if (rain === 0 && temperature >= 46) {
          (cell.items ??= {}).saltCrust = FRESH_SALT_CRUST;
          onEvent?.("salt-form", cell);
        }
      }
      cell.hydration = hydration;
      if (cell.items) this.itemCells.push(cell);
      if (cell.generator) this.generatorCells.push(cell);
      if (cell.things.length > 0) this.populatedCells.push(cell);
    }
  }

  private tickWorldItems(totalThings: number): number {
    this.litterTransfers.length = 0;
    this.podDrifts.clear();
    for (const cell of this.itemCells) {
      const items = cell.items!;
      const { fruit, egg, pod, husk, saltCrust, litter } = items;
      if (litter) {
        if (this.advanceLitter(cell, litter)) delete items.litter;
        else this.washLitter(cell, litter);
      }
      if (fruit) {
        if (this.ticks >= fruit.expiresAt) {
          addLitter(cell, fruit.energy * 0.6, fruit.hydration * 0.8);
          delete items.fruit;
          this.onEvent?.("decay", cell);
        } else {
          const exposure = cell.landmark === "outcrop" ? OUTCROP_EXPOSURE : 1;
          fruit.hydration = this.weather.evaporate(
            this.weather.at(cell),
            fruit.hydration,
            0.035 * exposure,
          );
        }
      }
      if (saltCrust) {
        const rain = this.weather.at(cell).rain;
        const wash = cell.surfaceWater >= VISIBLE_SURFACE_WATER ? cell.surfaceWater * 0.25 : 0;
        const dissolved = Math.max(rain, wash);
        if (dissolved >= saltCrust) {
          delete items.saltCrust;
          this.onEvent?.("salt-wash", cell);
        } else if (dissolved > 0) {
          items.saltCrust = saltCrust - dissolved;
        }
      }
      const podEvent = pod && this.advancePod(cell, pod);
      if (podEvent) {
        delete items.pod;
        this.onEvent?.(podEvent, cell);
      }
      if (egg) {
        if (this.ticks >= egg.expiresAt) {
          addLitter(cell, EGG_MEAL_ENERGY, 0);
          delete items.egg;
          this.onEvent?.("decay", cell);
        } else if (!eggNeeds(cell, egg)) {
          const { rate } = eggIncubation(cell, egg, this.weather.at(cell).temperature);
          egg.remaining = Math.max(0, egg.remaining - rate);
          if (rate > 0 && egg.remaining === 0 && totalThings < MAX_WORLD_THINGS) {
            totalThings += 1;
            cell.energy -= EGG_GROUND_ENERGY;
            drawWater(cell, EGG_GROUND_WATER);
            cell.things.push(egg.offspring);
            cell.resonance = Math.max(cell.resonance, 0.52);
            delete items.egg;
            this.onEvent?.("hatch", cell, undefined, egg.offspring);
          }
        }
      }
      if (husk && this.advanceHusk(cell, husk)) {
        delete items.husk;
        this.onEvent?.("decay", cell);
      }
      pruneItems(cell);
    }
    this.finishPodDrifts();
    // Transport follows this tick's runoff. Incoming litter starts decaying on the next tick.
    for (const { origin, target, energy, water } of this.litterTransfers) {
      addLitter(target, energy, water);
      if (energy + water >= 0.008) this.onEvent?.("litter-drift", origin, target);
    }
    return totalThings;
  }

  private washLitter(cell: SimulationCell, litter: OrganicLitter): void {
    const runoff = this.runoff[cell.index]!;
    if (runoff < LITTER_RUNOFF) return;
    const target = this.resourceCells[this.runoffTarget[cell.index]!];
    if (!target) return;
    const fraction = Math.min(0.32, runoff * 8);
    const energy = litter.energy * fraction;
    const water = litter.water * fraction;
    if (energy + water < 0.0008) return;
    litter.energy -= energy;
    litter.water -= water;
    this.litterTransfers.push({ origin: cell, target, energy, water });
  }

  private advanceLitter(cell: SimulationCell, litter: OrganicLitter): boolean {
    const { rate } = decompositionAt(cell, this.weather.at(cell).temperature);
    // A minimum release at each rate lets even small deposits finish breaking down.
    const energy = Math.min(litter.energy, Math.max(litter.energy, 0.014) * rate, 1 - cell.energy);
    const soilRoom = 1 - cell.hydration;
    const water = Math.min(
      litter.water,
      Math.max(litter.water, 0.014) * rate,
      soilRoom + (MAX_SURFACE_WATER - cell.surfaceWater),
    );
    litter.energy -= energy;
    litter.water -= water;
    cell.energy += energy;
    if (water > 0) returnGroundWater(cell, water);
    return litter.energy === 0 && litter.water === 0;
  }

  private advanceHusk(cell: SimulationCell, husk: Husk): boolean {
    const stored = husk.water ?? 0;
    if (this.ticks >= husk.expiresAt) {
      addLitter(cell, husk.energy, stored);
      return true;
    }

    const absorbed = Math.min(cell.surfaceWater, HUSK_WATER_CAPACITY - stored, 0.005);
    const wicked = Math.min(stored, Math.max(0, 0.48 - cell.hydration) * 0.012, 0.002);
    cell.surfaceWater -= absorbed;
    cell.hydration += wicked;
    const retained = stored - wicked + absorbed;
    husk.water =
      retained > 0 ? this.weather.evaporate(this.weather.at(cell), retained, 0.018) : undefined;
    return false;
  }

  private advancePod(cell: SimulationCell, pod: FloatingPod): "pod" | "decay" | undefined {
    if (this.ticks >= pod.expiresAt) {
      addLitter(cell, POD_ENERGY, POD_WATER);
      return "decay";
    }
    if (this.ticks < pod.nextDriftTick) return undefined;
    const canOpen = cell.terrain === "basin" && cell.hydration >= 0.49;
    if (canOpen && this.addMote(cell, pod.hue, pod.dormancy)) {
      cell.energy = clamp(cell.energy + POD_ENERGY);
      returnGroundWater(cell, POD_WATER);
      return "pod";
    }
    if (
      canOpen ||
      (this.weather.at(cell).rain < HEAVY_RAIN && this.runoff[cell.index]! < POD_RUNOFF)
    ) {
      return undefined;
    }
    const downhill = this.resourceCells[this.runoffTarget[cell.index]!];
    if (!downhill) return undefined;
    const rival = this.podDrifts.get(downhill);
    const flow = this.runoff[cell.index]!;
    const rivalFlow = rival ? this.runoff[rival.origin.index]! : 0;
    if (!rival || flow > rivalFlow || (flow === rivalFlow && cell.index < rival.origin.index)) {
      this.podDrifts.set(downhill, { origin: cell, pod });
    }
    return undefined;
  }

  private finishPodDrifts(): void {
    // Opened or expired pods free a slot. A drifting pod frees its slot on the next tick.
    for (const target of this.podDrifts.keys()) {
      if (target.items?.pod) this.podDrifts.delete(target);
    }
    for (const [target, { origin, pod }] of this.podDrifts) {
      const items = origin.items!;
      delete items.pod;
      pruneItems(origin);
      pod.nextDriftTick = this.ticks + 4;
      (target.items ??= {}).pod = pod;
      this.onEvent?.("pod-drift", origin, target);
    }
  }

  private tickGenerators(): void {
    const rate = this.sourceRate;
    for (const cell of this.generatorCells) {
      const generator = cell.generator!;
      generator.progressTicks += rate;
      if (generator.progressTicks < generator.cycleTicks) continue;
      generator.progressTicks -= generator.cycleTicks;
      if (this.addMote(cell, generator.hue)) this.onEvent?.("mote-release", cell);
    }
  }

  private distributeMatureEnergy(): void {
    for (let i = 0; i < this.populatedCells.length; i += 1) {
      const cell = this.populatedCells[i]!;
      let output = 0;
      for (let j = 0; j < cell.things.length; j += 1) {
        const thing = cell.things[j]!;
        if (thing.phase === "ready") output += MATURE_OUTPUT * thing.genome.metabolism;
      }
      if (output === 0) continue;
      for (const { target, amount } of this.energyLinksFor(cell, true)) {
        target.energy = clamp(target.energy + amount);
        output -= amount;
      }
      cell.energy = clamp(cell.energy + output);
    }
  }

  private tickThings(): { matureActions: MatureAction[]; population: number } {
    const matureActions: MatureAction[] = [];
    let population = 0;
    for (const cell of this.populatedCells) {
      population += cell.things.length;
      const energy = cell.energy;
      const demand = growthDemand(cell);
      const coverage = growthCoverage(energy, demand);
      const { temperature, sunlight } = this.weather.at(cell);
      const heatStress =
        clamp((temperature - 45) / 11) * (cell.landmark === "outcrop" ? 0.15 : 0.3);
      const shadeStress = (1 - clamp(sunlight / 0.2)) * 0.16;
      const weatherGrowth = 1 - heatStress - shadeStress;
      const availableWater = cell.hydration + Math.min(cell.surfaceWater, DEEP_POOL_WATER);
      const floodStress =
        clamp((cell.surfaceWater - DEEP_POOL_WATER) / 0.09) *
        (cell.terrain === "basin" ? 0.25 : 0.45);
      const salty = saltStrength(cell);
      let waterUsed = 0;
      for (const thing of cell.things) {
        if (thing.phase === "ready") {
          if (thing.readySinceTick === undefined) this.beginMaturity(thing);
          thing.nextBehaviorTick ??= this.ticks + this.behaviorDelay(thing.genome);
          thing.decaysAt ??= this.ticks + this.matureLifetime(thing);
          const pulse = maturePulseRemaining(thing, this.ticks) === 0;
          const act = this.ticks >= thing.nextBehaviorTick;
          if (pulse || act || this.ticks >= thing.decaysAt)
            matureActions.push({ cell, thing, pulse, act });
          continue;
        }
        if (thing.phase === "waiting") {
          thing.waitedTicks += 1;
          if (thing.waitedTicks >= thing.waitTicks) thing.phase = "growing";
          continue;
        }
        const dormancy = dormancyLevel(thing.genome.dormancy);
        const availableEnergy = (0.44 + energy * 1.16) * (0.35 + coverage * 0.65);
        const exposure = cell.terrain === "ridge" ? 1 : cell.terrain === "basin" ? 0.25 : 0.5;
        const scarcity = exposure * clamp((0.23 - energy) / 0.23);
        const activeGrowth = (1 - dormancy * 0.27) * (1 - scarcity * (0.83 - dormancy * 0.78));
        const dryStress =
          (1 - clamp(availableWater / (0.45 - dormancy * 0.22))) * (0.52 - dormancy * 0.36);
        waterUsed += thing.genome.metabolism * 0.0025 * (1 - dormancy * 0.6);
        const saltStress = salty * 0.32 * (1 - dormancy);
        thing.progressTicks +=
          thing.genome.growthRate *
          availableEnergy *
          activeGrowth *
          (1 - dryStress) *
          (1 - floodStress) *
          weatherGrowth *
          (1 - saltStress);
        if (thing.progressTicks >= thing.growthTicks) {
          thing.progressTicks = thing.growthTicks;
          thing.phase = "ready";
          this.beginMaturity(thing);
          this.onEvent?.("mature", cell, undefined, thing);
        }
      }
      cell.energy = clamp(energy - demand * coverage);
      if (waterUsed > 0) drawWater(cell, Math.min(availableWater, waterUsed));
    }
    return { matureActions, population };
  }

  private beginMaturity(thing: Thing): void {
    const { dormancy, growthRate, spread } = thing.genome;
    const delay = 31 + dormancy * 18 - growthRate * 12 - spread * 14 + this.random() * 24;
    thing.readySinceTick = this.ticks;
    thing.maturePulseAt = this.ticks + Math.round(clamp(delay, 20, 72));
    thing.nextBehaviorTick = this.ticks + this.behaviorDelay(thing.genome);
    thing.decaysAt = this.ticks + this.matureLifetime(thing);
  }

  private matureLifetime(thing: Thing): number {
    const exertion = (thing.genome.metabolism - 1) * 60;
    return Math.round(
      360 + dormancyLevel(thing.genome.dormancy) * 240 - exertion + this.random() * 140,
    );
  }

  private behaviorDelay({ dormancy, growthRate, spread }: Genome): number {
    const delay = 22 + dormancy * 9 - growthRate * 10 - spread * 8 + this.random() * 18;
    return Math.round(clamp(delay, 12, 38));
  }

  private runMatureActions(actions: readonly MatureAction[], totalThings: number): void {
    for (const { cell, thing, pulse, act } of actions) {
      const index = cell.things.indexOf(thing);
      if (index < 0) continue;
      if (thing.decaysAt !== undefined && this.ticks >= thing.decaysAt) {
        addLitter(
          cell,
          0.07 + thing.genome.metabolism * 0.02 + (thing.storedEnergy ?? 0),
          0.025 * (1 - dormancyLevel(thing.genome.dormancy) * 0.45) + (thing.storedHydration ?? 0),
        );
        cell.things.splice(index, 1);
        totalThings -= 1;
        this.onEvent?.("decay", cell);
        continue;
      }
      if (pulse) {
        totalThings += this.pulseMatureForm(cell, thing, totalThings < MAX_WORLD_THINGS);
      }
      if (act) {
        this.actMatureForm(cell, thing);
        thing.nextBehaviorTick = this.ticks + this.behaviorDelay(thing.genome);
      }
    }
  }

  private pulseMatureForm(cell: SimulationCell, thing: Thing, canSpread: boolean): number {
    let pulse = 0.12;
    if (thing.genome.dormancy >= 1.15 && !cell.items?.husk) {
      const energy = 0.025 + thing.genome.spread * 0.025;
      (cell.items ??= {}).husk = {
        energy,
        expiresAt: this.ticks + 52 + Math.round(thing.genome.dormancy * 25),
      };
      pulse -= energy;
      this.onEvent?.("husk-drop", cell);
    }
    cell.energy = clamp(cell.energy + pulse);
    cell.resonance = 1;
    this.onEvent?.("mature-pulse", cell, undefined, thing);
    if (!canSpread || this.random() >= thing.genome.spread) return 0;
    const target = this.spreadToNeighbor(cell, thing);
    if (!target) return 0;
    target.resonance = Math.max(target.resonance, 0.65);
    this.onEvent?.("seed", target);
    this.log(
      `Generation ${thing.generation + 1} sprouted at ${target.column + 1}.${target.row + 1}.`,
    );
    return 1;
  }

  private actMatureForm(cell: SimulationCell, thing: Thing): void {
    const adjacent: SimulationCell[] = [];
    const base = cell.index * 6;
    const count = NEIGHBOR_COUNTS[cell.index]!;
    for (let i = 0; i < count; i += 1) {
      const candidate = this.resourceCells[NEIGHBOR_TABLE[base + i]!];
      if (candidate) adjacent.push(candidate);
    }
    // Only the gold partner initiates, once per behavior turn.
    if (!prefersWater(thing)) {
      const { trade } = this.partnersFor(cell, thing);
      if (trade) {
        const { site, amount } = trade;
        cell.energy -= amount;
        site.energy += amount;
        site.hydration -= amount;
        cell.hydration += amount;
        this.onEvent?.("exchange", cell, site);
      }
    }
    switch (formBehavior(thing.genome)) {
      case "rooted": {
        const { canopy } = anatomyTraits(thing.genome, thing.shape);
        const bias = (canopy >= 0 ? 0.2 : -0.2) + 0.24 * canopy;
        const energySource = adjacent.reduce(
          (best, candidate) => (candidate.energy > best.energy ? candidate : best),
          cell,
        );
        const uptake = Math.min(
          (energySource.energy - cell.energy) * 0.4,
          (cell.terrain === "basin" ? 0.09 : 0.055) * thing.genome.metabolism * (1 + bias),
        );
        if (uptake >= 0.01) {
          energySource.energy -= uptake;
          cell.energy += uptake;
          this.onEvent?.("energy-flow", energySource, cell);
        }
        const localWater = cell.hydration + cell.surfaceWater;
        let waterSource = cell;
        let waterSupply = localWater;
        for (const candidate of adjacent) {
          const supply = candidate.hydration + candidate.surfaceWater;
          if (supply <= waterSupply) continue;
          waterSource = candidate;
          waterSupply = supply;
        }
        const waterUptake = Math.min(
          (waterSupply - localWater) * 0.3,
          0.035 * thing.genome.metabolism * (1 - bias),
          1 - cell.hydration,
        );
        drawWater(waterSource, waterUptake);
        cell.hydration += waterUptake;
        if (waterUptake >= 0.01) this.onEvent?.("water-flow", waterSource, cell);
        if (uptake >= 0.01 || waterUptake >= 0.01) cell.resonance = Math.max(cell.resonance, 0.45);
        this.growFruit(cell, thing);
        return;
      }
      case "roaming":
        this.forage(cell, thing, adjacent);
        return;
      case "flux":
        this.cycleStoredResources(cell, thing, adjacent);
    }
  }

  private growFruit(cell: SimulationCell, thing: Thing): void {
    if (cell.items?.fruit || cell.energy < 0.18 || cell.hydration < 0.4) return;
    const { spread } = thing.genome;
    if (hashNoise(cell.index, this.ticks, this.seed + 11_297) >= spread * 1.35) return;
    const energy = 0.04 + spread * 0.12;
    const hydration = 0.025 + spread * 0.05;
    cell.energy -= energy;
    cell.hydration -= hydration;
    (cell.items ??= {}).fruit = {
      energy,
      hydration,
      expiresAt: this.ticks + Math.round(70 + dormancyLevel(thing.genome.dormancy) * 45),
    };
    this.onEvent?.("fruit-grown", cell);
  }

  private layEgg(
    cell: SimulationCell,
    thing: Thing,
    mealEnergy: number,
    mealWater: number,
    ateFruit: boolean,
  ): number {
    const wellFed = ateFruit ? mealEnergy >= 0.06 : mealEnergy >= 0.072 && cell.energy >= 0.13;
    if (cell.items?.egg || mealWater < 0.012 || !wellFed) return 0;
    const chance = thing.genome.spread * (ateFruit ? 1.1 : 0.55);
    if (hashNoise(cell.index, this.ticks, this.seed + 34_179) >= chance) {
      return 0;
    }
    const offspring = this.createThing(cell.terrain, thing.generation + 1, thing);
    const dormancy = dormancyLevel(offspring.genome.dormancy);
    const incubationTicks = Math.round(16 + dormancy * 12);
    (cell.items ??= {}).egg = {
      offspring,
      incubationTicks,
      remaining: incubationTicks,
      expiresAt: this.ticks + Math.round(128 + dormancy * 112),
    };
    this.onEvent?.("egg-laid", cell);
    return EGG_MEAL_ENERGY;
  }

  private forage(cell: SimulationCell, thing: Thing, adjacent: readonly SimulationCell[]): void {
    if (cell.items?.fruit) {
      const returned = this.feed(cell, thing);
      cell.energy = clamp(cell.energy + returned);
      cell.resonance = Math.max(cell.resonance, 0.45);
      return;
    }
    let target: { cell: SimulationCell; distance: number; cost: number } | undefined;
    let best = 0.024;
    const { metabolism } = thing.genome;
    const dormancy = dormancyLevel(thing.genome.dormancy);
    const { feelers } = anatomyTraits(thing.genome, thing.shape);
    const preference = (feelers >= 0 ? 0.32 : -0.32) + 0.24 * feelers;
    const waterPreference = (0.55 - dormancy * 0.3) * (1 - preference);
    const waterNeed = 0.53 - dormancy * 0.22;
    const accessibleWater = (site: SimulationCell): number =>
      Math.min(waterNeed, site.hydration + site.surfaceWater * 2);
    const localWater = accessibleWater(cell);
    const consider = (neighbor: SimulationCell, distance: number, cost: number): void => {
      if (cost > cell.energy || neighbor.things.length >= MAX_THINGS_PER_CELL) return;
      const shelter =
        neighbor.terrain === "basin" ? 0.018 : neighbor.terrain === "ridge" ? -0.018 : 0;
      const fruit = neighbor.items?.fruit;
      const score =
        neighbor.energy -
        cell.energy +
        (accessibleWater(neighbor) - localWater) * waterPreference +
        shelter -
        neighbor.things.length * 0.025 -
        cost * 0.5 +
        (fruit ? (0.11 + fruit.energy + fruit.hydration * 0.5) * (1 + preference) : 0);
      if (score <= best) return;
      best = score;
      target = { cell: neighbor, distance, cost };
    };
    const walkCost = 0.014 + metabolism * 0.008;
    for (const neighbor of adjacent) consider(neighbor, 1, walkCost);

    const range = flightRange(thing.genome);
    const launchRain = this.weather.at(cell).rain;
    const flightRate = (1.25 - (thing.genome.lift ?? BASE_LIFT) * 0.45) * (0.8 + metabolism * 0.2);
    const flightCost = (distance: number, rain: number): number =>
      (0.018 + distance * 0.011) * flightRate * (1 + rain * 45);
    if (range > 0 && launchRain < HEAVY_RAIN && cell.energy >= flightCost(2, launchRain)) {
      for (
        let row = Math.max(0, cell.row - range);
        row <= Math.min(this.rows - 1, cell.row + range);
        row += 1
      ) {
        for (
          let column = Math.max(0, cell.column - range);
          column <= Math.min(this.columns - 1, cell.column + range);
          column += 1
        ) {
          const coordinate = { column, row };
          const distance = hexDistance(cell, coordinate);
          if (distance < 2 || distance > range) continue;
          const landing = this.cellAtCoords(column, row);
          if (!landing?.buildable) continue;
          const rain = Math.max(launchRain, this.weather.at(landing).rain);
          if (rain < HEAVY_RAIN) consider(landing, distance, flightCost(distance, rain));
        }
      }
    }
    if (!target) {
      if (cell.energy >= 0.26) {
        const returned = this.feed(cell, thing);
        cell.energy = clamp(cell.energy + returned);
        cell.resonance = Math.max(cell.resonance, 0.3);
      }
      return;
    }
    const { cell: destination, distance, cost } = target;
    const wetLanding = destination.surfaceWater >= VISIBLE_SURFACE_WATER;
    const returned = this.feed(destination, thing);
    const droppedEnergy =
      distance > 1 ? Math.min(returned, MAX_CACHE_ENERGY - cell.cachedEnergy) : 0;
    cell.cachedEnergy += droppedEnergy;
    cell.energy = clamp(cell.energy - cost + returned - droppedEnergy);
    cell.resonance = Math.max(cell.resonance, 0.55);
    cell.things.splice(cell.things.indexOf(thing), 1);
    destination.things.push(thing);
    thing.lastMove = {
      from: { column: cell.column, row: cell.row },
      tick: this.ticks,
      mode: distance === 1 ? "walk" : "flight",
      distance,
      cost,
      ...(droppedEnergy > 0 ? { droppedEnergy } : {}),
    };
    if (distance > 1) {
      destination.resonance = Math.max(destination.resonance, 0.65);
      this.onEvent?.(wetLanding ? "splash" : "landing", destination, undefined, thing);
    } else if (wetLanding) {
      this.onEvent?.("splash", destination, undefined, thing);
    }
    if (droppedEnergy > 0) this.onEvent?.("cache-drop", cell);
  }

  private feed(cell: SimulationCell, thing: Thing): number {
    const { items } = cell;
    const fruit = items?.fruit;
    const { metabolism, spread } = thing.genome;
    const eaten = fruit?.energy ?? Math.min(cell.energy, 0.08 * metabolism);
    const fruitWater = fruit?.hydration ?? 0;
    const waterNeed = 0.026 * metabolism * (1 - dormancyLevel(thing.genome.dormancy) * 0.4);
    const drinking = Math.min(
      cell.surfaceWater + cell.hydration,
      Math.max(0, waterNeed - fruitWater),
    );
    if (items && fruit) {
      delete items.fruit;
      this.onEvent?.("fruit-eaten", cell);
    } else {
      cell.energy -= eaten;
    }
    drawWater(cell, drinking);
    const eggCost = this.layEgg(cell, thing, eaten, fruitWater + drinking, Boolean(fruit));
    pruneItems(cell);
    return (eaten - eggCost) * spread;
  }

  private cycleStoredResources(
    cell: SimulationCell,
    thing: Thing,
    adjacent: readonly SimulationCell[],
  ): void {
    const { reservoir } = anatomyTraits(thing.genome, thing.shape);
    const preference = (reservoir >= 0 ? 0.25 : -0.25) + 0.2 * reservoir;
    const stored = thing.storedEnergy ?? 0;
    const waterStored = thing.storedHydration ?? 0;
    if (this.energyPhase === fluxChargePhase(thing.genome)) {
      const capacity = (0.16 + thing.genome.spread * 0.28) * (1 - preference);
      const reserve = cell.terrain === "basin" ? 0.06 : cell.terrain === "ridge" ? 0.14 : 0.1;
      const intake = Math.max(0, Math.min(cell.energy - reserve, capacity - stored, 0.08));
      cell.energy -= intake;
      thing.storedEnergy = stored + intake;
      const waterCapacity = (0.09 + thing.genome.spread * 0.13) * (1 + preference);
      const waterIntake = Math.max(
        0,
        Math.min(cell.hydration - 0.22, waterCapacity - waterStored, 0.032),
      );
      cell.hydration -= waterIntake;
      thing.storedHydration = waterStored + waterIntake;
      return;
    }
    if (stored <= 0 && waterStored <= 0) return;
    const targetScore = (target: SimulationCell): number => {
      const matchingGrower = target.things.some(
        (form) => form.phase === "growing" && affinity(thing.genome.hue, form.genome.hue) > 0.4,
      );
      const room =
        stored * (1 - preference) * (1 - target.energy) +
        waterStored * (1 + preference) * (1 - target.hydration);
      return room * (matchingGrower ? 2 : 1);
    };
    let target = cell;
    let best = targetScore(cell);
    for (const candidate of adjacent) {
      const score = targetScore(candidate);
      if (score <= best) continue;
      target = candidate;
      best = score;
    }
    const released = Math.min(stored, 1 - target.energy);
    const waterReleased = Math.min(waterStored, 1 - target.hydration);
    const makesPod =
      !cell.items?.pod &&
      thing.genome.spread >= 0.28 &&
      released >= 0.045 &&
      waterReleased >= 0.022;
    if (makesPod) {
      (cell.items ??= {}).pod = {
        hue: thing.genome.hue,
        dormancy: thing.genome.dormancy,
        expiresAt: this.ticks + 216,
        nextDriftTick: this.ticks + 8,
      };
      this.onEvent?.("pod-formed", cell);
    }
    target.energy += released - (makesPod ? POD_ENERGY : 0);
    target.hydration += waterReleased - (makesPod ? POD_WATER : 0);
    thing.storedEnergy = stored - released;
    thing.storedHydration = waterStored - waterReleased;
    if (released + waterReleased > 0) {
      target.resonance = Math.max(target.resonance, clamp((released + waterReleased) * 4));
      if (released + waterReleased >= 0.02) {
        if (target === cell) this.onEvent?.("flux-release", cell, undefined, thing);
        else this.onEvent?.(waterReleased > released ? "water-flow" : "energy-flow", cell, target);
      }
    }
  }

  private tickMotes(totalThings: number): number {
    for (let index = this.motes.length - 1; index >= 0; index -= 1) {
      const mote = this.motes[index];
      if (!mote) continue;
      if (mote.previousKey !== mote.key) mote.previousKey = mote.key;
      mote.age += 1;
      mote.moveTimer += 1;
      const cell = this.cellAt(mote.key);
      if (!cell || mote.age >= mote.lifespan) {
        this.motes.splice(index, 1);
        if (cell) {
          cell.energy = clamp(cell.energy + mote.payload * 0.16);
          this.onEvent?.("mote-fade", cell);
        }
        continue;
      }
      if (mote.moveTimer < mote.moveEvery) continue;
      mote.moveTimer = 0;

      const destination = this.chooseMoteDestination(cell, mote);
      if (!destination) continue;
      mote.previousKey = mote.key;
      mote.key = destination.cell.key;
      mote.direction = destination.direction;
      destination.cell.energy = clamp(destination.cell.energy + mote.payload * 0.028);

      const donor = nearestFormByHue(destination.cell, mote.hue);
      const previousDormancy = mote.carriedDormancy;
      if (donor) mote.carriedDormancy ??= donor.genome.dormancy;
      if (mote.carriedDormancy !== previousDormancy) this.onEvent?.("mote-trait", destination.cell);
      const growing = nearestFormByHue(destination.cell, mote.hue, "growing");
      if (growing) {
        const progress = growing.progressTicks;
        growing.progressTicks = Math.min(
          growing.growthTicks,
          growing.progressTicks +
            mote.payload * (0.18 + affinity(mote.hue, growing.genome.hue) * 0.36),
        );
        if (growing.progressTicks > progress) this.onEvent?.("mote-feed", destination.cell);
      }

      const canColonize =
        totalThings < MAX_WORLD_THINGS &&
        destination.cell.things.length === 0 &&
        mote.age > 8 &&
        destination.cell.energy > 0.14;
      const dormancy = mote.carriedDormancy ?? 1;
      if (
        canColonize &&
        this.random() < 0.005 + seedbedQuality(destination.cell, dormancy) * 0.014
      ) {
        const thing = this.addThing(destination.cell, 1, {
          genome: {
            hue: mote.hue,
            growthRate: 0.9 + this.random() * 0.4,
            dormancy: 0.7 + this.random() * 0.5,
            metabolism: 0.7 + this.random() * 0.6,
            spread: 0.14 + this.random() * 0.2,
          },
          carriedDormancy: mote.carriedDormancy,
        });
        if (thing) {
          totalThings += 1;
          this.motes.splice(index, 1);
          this.onEvent?.("mote-settle", destination.cell);
          if (this.ticks % 8 === 0) {
            this.log(
              `A mote colonized ${destination.cell.column + 1}.${destination.cell.row + 1}.`,
            );
          }
        }
      }
    }
    return totalThings;
  }

  private chooseMoteDestination(
    cell: SimulationCell,
    mote: Mote,
  ): { readonly cell: SimulationCell; readonly direction: number } | null {
    let best: { readonly cell: SimulationCell; readonly direction: number } | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    const base = cell.index * 6;
    const dormancy = mote.carriedDormancy ?? 1;
    for (let direction = 0; direction < 6; direction += 1) {
      const neighborIndex = DIRECTION_INDICES[base + direction]!;
      const candidate = neighborIndex >= 0 ? this.resourceCells[neighborIndex] : undefined;
      if (!candidate) continue;
      const momentum = direction === mote.direction ? 0.2 : 0;
      const energyGradient = (1 - candidate.energy) * 0.28;
      let score = momentum + energyGradient + this.random() * 0.24;
      if (candidate.things.length === 0) {
        score += 0.12 + seedbedQuality(candidate, dormancy) * 0.11;
      } else {
        const donor = nearestFormByHue(candidate, mote.hue);
        if (donor) score += 0.32 * affinity(mote.hue, donor.genome.hue);
      }
      if (score > bestScore) {
        best = { cell: candidate, direction };
        bestScore = score;
      }
    }
    return best;
  }

  private pickThing(cell: SimulationCell, thing: Thing, canSpread: boolean): number {
    const thingIndex = cell.things.indexOf(thing);
    if (thingIndex < 0) return 0;

    cell.imprints.push({
      shape: thing.shape,
      genome: thing.genome,
      stroke: thing.stroke,
      fill: thing.fill,
      rotation: thingRotation(thing, 1),
      scale: 1,
    });
    if (cell.imprints.length > MAX_IMPRINTS_PER_CELL) cell.imprints.shift();

    const shouldSpread = this.random() < thing.genome.spread;
    this.samples += 1;
    const parent = { ...thing, lineageNumber: thing.lineageNumber ?? this.samples };
    cell.things[thingIndex] = this.createThing(cell.terrain, thing.generation + 1, parent);
    cell.energy = clamp(cell.energy + 0.16 + (thing.storedEnergy ?? 0));
    if (thing.storedHydration) returnGroundWater(cell, thing.storedHydration);
    this.addMote(cell, thing.genome.hue, thing.genome.dormancy);
    this.specimens.unshift({
      number: this.samples,
      origin: { column: cell.column, row: cell.row },
      terrain: cell.terrain,
      form: thing,
    });
    if (this.specimens.length > SPECIMEN_LIMIT) this.specimens.pop();
    this.log(`Picked generation ${thing.generation + 1} at ${cell.column + 1}.${cell.row + 1}.`);

    if (canSpread && shouldSpread) {
      const target = this.spreadToNeighbor(cell, parent);
      if (target) {
        this.onEvent?.("seed", target);
        this.log(
          `Generation ${thing.generation + 1} echoed into ${target.column + 1}.${target.row + 1}.`,
        );
        return 1;
      }
    }
    return 0;
  }

  // Project from mature neighbors so empty terrain costs no per-hex searches.
  // Resource levels will change before the planted form matures, so only
  // specialization is used to identify potential trading partners.
  plantingMatches(form: Thing): Map<number, PlantingMatch> {
    const matches = new Map<number, PlantingMatch>();
    const water = prefersWater(form);
    for (const site of this.cells.values()) {
      for (const donor of site.things) {
        if (donor.phase !== "ready" || (donor.decaysAt ?? Infinity) <= this.ticks) continue;
        const distance = pollenDistance(form, donor);
        const trade = water !== prefersWater(donor);
        if (!trade && !Number.isFinite(distance)) continue;
        for (const key of NEIGHBOR_KEYS[site.index]!) {
          const target = this.cells.get(key);
          if (!target?.buildable || target.things.length) continue;
          const match: PlantingMatch = matches.get(target.index) ?? { site: target };
          // Match the neighbor order used at spread time when hues tie.
          const order = NEIGHBOR_KEYS[target.index]!;
          if (
            distance < (match.pollen?.distance ?? Infinity) ||
            (distance === match.pollen?.distance &&
              order.indexOf(site.key) < order.indexOf(match.pollen.site.key))
          )
            match.pollen = { site, donor, distance };
          if (trade) match.trade ??= site;
          matches.set(target.index, match);
        }
      }
    }
    return matches;
  }

  partnersFor(cell: SimulationCell, form: Thing) {
    let pollen: { site: SimulationCell; donor: Thing; distance: number } | undefined;
    let trade: { site: SimulationCell; amount: number } | undefined;
    if (form.phase === "ready") {
      const water = prefersWater(form);
      for (const key of NEIGHBOR_KEYS[cell.index]!) {
        const site = this.cells.get(key);
        if (!site) continue;
        for (const other of site.things) {
          if (other.phase !== "ready" || (other.decaysAt ?? Infinity) <= this.ticks) continue;
          const distance = pollenDistance(form, other);
          if (distance < (pollen?.distance ?? Infinity)) pollen = { site, donor: other, distance };
          if (water === prefersWater(other)) continue;
          const direction = water ? -1 : 1;
          const amount = Math.min(
            0.04,
            (direction * (cell.energy - site.energy)) / 2,
            (direction * (site.hydration - cell.hydration)) / 2,
          );
          if (amount >= 0.01 && amount > (trade?.amount ?? 0)) trade = { site, amount };
        }
      }
    }
    return { pollen, trade };
  }

  private spreadToNeighbor(cell: SimulationCell, parent: Thing): SimulationCell | undefined {
    const sites: { candidate: SimulationCell; weight: number }[] = [];
    let totalWeight = 0;
    for (const key of NEIGHBOR_KEYS[cell.index]!) {
      const candidate = this.cells.get(key);
      if (!candidate?.buildable || candidate.things.length > 0) continue;
      const weight =
        seedbedQuality(candidate, parent.genome.dormancy) * (0.4 + Math.min(candidate.energy, 0.6));
      sites.push({ candidate, weight });
      totalWeight += weight;
    }
    let roll = this.random() * totalWeight;
    for (const { candidate, weight } of sites) {
      roll -= weight;
      if (roll < 0) {
        const { pollen } = this.partnersFor(cell, parent);
        const traits = pollen ? cross(parent, pollen.donor) : parent;
        const child = this.addThing(candidate, parent.generation + 1, traits);
        if (!child) return undefined;
        if (pollen) {
          child.pollenHue = pollen.donor.genome.hue;
          this.onEvent?.("pollen", pollen.site, candidate, child);
        }
        return candidate;
      }
    }
    return undefined;
  }

  private addThing(
    cell: SimulationCell | undefined,
    generation: number,
    parent?: ParentTraits,
  ): Thing | null {
    if (!cell || !canSeedCell(cell)) return null;
    const thing = this.createThing(cell.terrain, generation, parent);
    cell.things.push(thing);
    return thing;
  }

  private addMote(cell: SimulationCell, hue: number, carriedDormancy?: number): Mote | null {
    if (this.motes.length >= MAX_MOTES) return null;
    const mote: Mote = {
      id: `mote-${this.nextMoteId++}`,
      key: cell.key,
      previousKey: cell.key,
      hue: Math.round((hue + (this.random() - 0.5) * 28 + 360) % 360),
      payload: 0.65 + this.random() * 0.7,
      direction: Math.floor(this.random() * 6),
      moveEvery: 2 + Math.floor(this.random() * 4),
      moveTimer: 0,
      age: 0,
      lifespan: 42 + Math.floor(this.random() * 54),
      carriedDormancy,
    };
    this.motes.push(mote);
    return mote;
  }

  private createThing(terrain: Terrain, generation: number, parent?: ParentTraits): Thing {
    const parentGenome = parent?.genome;
    const adaptation = terrain === "ridge" ? 0.1 : terrain === "basin" ? -0.08 : 0;
    // Use a separate roll so adding lift leaves the existing mutation rolls in place.
    const flightRoll = hashNoise(this.nextThingId, generation, this.seed + 51_507);
    const genome: Genome = parentGenome
      ? {
          hue: (parentGenome.hue + (this.random() - 0.5) * 54 + 360) % 360,
          growthRate: mutateValue(this.random, parentGenome.growthRate, 0.28, 0.55, 1.65),
          dormancy:
            parent?.carriedDormancy ??
            mutateValue(this.random, parentGenome.dormancy + adaptation, 0.3, 0.4, 1.8),
          metabolism: mutateValue(this.random, parentGenome.metabolism, 0.28, 0.45, 1.7),
          spread: mutateValue(this.random, parentGenome.spread, 0.16, 0.08, 0.58),
          temperament: mutateValue(this.random, temperament(parentGenome), 0.28, 0, 1),
          lift: clamp((parentGenome.lift ?? BASE_LIFT) + (flightRoll - 0.5) * 0.5),
        }
      : {
          hue: this.random() * 360,
          growthRate: 0.75 + this.random() * 0.65,
          dormancy: 0.6 + this.random() * 0.8,
          metabolism: 0.65 + this.random() * 0.7,
          spread: 0.12 + this.random() * 0.32,
          temperament: this.random(),
          lift: flightRoll,
        };
    const shape = this.mutateShape(parent?.shape);
    const hue = Math.round(genome.hue);

    return {
      id: `thing-${this.nextThingId++}`,
      generation,
      genome,
      shape,
      lineageNumber: parent?.lineageNumber,
      stroke: `hsl(${hue} 86% 72%)`,
      fill: `hsl(${(hue + 42) % 360} 76% 48%)`,
      animation: ANIMATIONS[Math.floor(this.random() * ANIMATIONS.length)] ?? "shrink",
      baseRotation: this.random() * Math.PI * 2,
      waitTicks: Math.max(1, Math.round((2 + this.random() * 10) * genome.dormancy)),
      growthTicks: 10 + Math.floor(this.random() * 40),
      phase: "waiting",
      waitedTicks: 0,
      progressTicks: 0,
    };
  }

  private mutateShape(parentShape?: readonly ShapePoint[]): ShapePoint[] {
    if (!parentShape) {
      const pointCount = 5 + Math.floor(this.random() * 9);
      return Array.from({ length: pointCount }, () => ({
        x: this.random() * 0.82 - 0.41,
        y: this.random() * 0.82 - 0.41,
      }));
    }

    const points = parentShape.map(({ x, y }) => ({
      x: clamp(x + (this.random() - 0.5) * 0.13, -0.46, 0.46),
      y: clamp(y + (this.random() - 0.5) * 0.13, -0.46, 0.46),
    }));
    if (points.length < 14 && this.random() < 0.28) {
      points.splice(Math.floor(this.random() * points.length), 0, {
        x: this.random() * 0.82 - 0.41,
        y: this.random() * 0.82 - 0.41,
      });
    } else if (points.length > 5 && this.random() < 0.22) {
      points.splice(Math.floor(this.random() * points.length), 1);
    }
    return points;
  }

  private nearestBuildable(
    coordinate: HexCoordinate,
    maximumRadius: number,
  ): SimulationCell | undefined {
    for (let radius = 0; radius <= maximumRadius; radius += 1) {
      for (let row = coordinate.row - radius; row <= coordinate.row + radius; row += 1) {
        for (
          let column = coordinate.column - radius;
          column <= coordinate.column + radius;
          column += 1
        ) {
          if (
            Math.max(Math.abs(column - coordinate.column), Math.abs(row - coordinate.row)) !==
            radius
          )
            continue;
          const cell = this.cellAtCoords(column, row);
          if (cell?.buildable) return cell;
        }
      }
    }
    return undefined;
  }

  private log(message: string): void {
    this.activity.unshift(message);
    this.activity = this.activity.slice(0, 8);
  }
}

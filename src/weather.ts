import type { HexCoordinate } from "./hex";
import { clamp, valueNoise } from "./noise";

export const WEATHER_PATCH_SIZE = 4;
export const HEAVY_RAIN = 0.009;
export const WEATHER_LABELS = {
  "extreme-heat": "Extreme heat",
  "broken-cloud": "Broken cloud",
  cloudy: "Cloudy",
  "dense-cloud": "Dense cloud",
  rain: "Rain",
  "heavy-rain": "Heavy rain",
} as const;
export type WeatherCondition = keyof typeof WEATHER_LABELS;

export const WEATHER_FIND_OPTIONS = {
  rain: "Rain (any)",
  "heavy-rain": WEATHER_LABELS["heavy-rain"],
  "dense-cloud": WEATHER_LABELS["dense-cloud"],
  "extreme-heat": WEATHER_LABELS["extreme-heat"],
} as const;
export type WeatherFindCondition = keyof typeof WEATHER_FIND_OPTIONS;

const WIND_SPEED = 0.04; // Fraction of a patch carried east each tick.
const SHOWER_START = 0.006;
const SHOWER_END = 0.0035;
const MAX_RAIN = 0.021;

export interface CloudState {
  vapor: number;
  charge: number;
  rain: number;
  collected: number;
}

export interface WeatherPatch extends CloudState {
  cover: number;
  sunlight: number;
  temperature: number;
}

function cloudCover(front: number, vapor: number): number {
  return clamp(front * 0.93 + vapor * 0.49 - 0.076);
}

function skylight(cover: number): number {
  return clamp((0.87 - cover) / 0.55);
}

function rainfall(vapor: number, charge: number, cover: number, previousRain: number): number {
  const intensity =
    MAX_RAIN *
    clamp((vapor - 0.49) / 0.32) *
    clamp((charge - 0.48) / 0.17) *
    clamp((cover - 0.55) / 0.28);
  // Let passing showers taper, but give clouds time to build up again between showers.
  const threshold = previousRain >= SHOWER_END ? SHOWER_END : SHOWER_START;
  return intensity >= threshold ? intensity : 0;
}

function isInRange(value: unknown, maximum = 1): value is number {
  return typeof value === "number" && value >= 0 && value <= maximum;
}

export function sunlightPercent(sunlight: number): number {
  return sunlight === 0 ? 0 : Math.max(1, Math.round(sunlight * 100));
}

export function weatherCondition({ rain, sunlight, temperature }: WeatherPatch): WeatherCondition {
  if (rain >= HEAVY_RAIN) return "heavy-rain";
  if (rain > 0) return "rain";
  if (sunlight === 0) return "dense-cloud";
  if (temperature >= 46) return "extreme-heat";
  if (sunlight >= 0.62) return "broken-cloud";
  return "cloudy";
}

export function weatherLabel(patch: WeatherPatch): string {
  return WEATHER_LABELS[weatherCondition(patch)];
}

export class Weather {
  readonly columns: number;
  readonly rows: number;
  readonly patches: readonly WeatherPatch[];
  private readonly patchAreas: number[];

  constructor(
    columns: number,
    rows: number,
    private readonly seed: number,
  ) {
    this.columns = Math.ceil(columns / WEATHER_PATCH_SIZE);
    this.rows = Math.ceil(rows / WEATHER_PATCH_SIZE);
    this.patches = Array.from({ length: this.columns * this.rows }, () => ({
      vapor: 0,
      charge: 0,
      rain: 0,
      collected: 0,
      cover: 0,
      sunlight: 0,
      temperature: 0,
    }));
    this.patchAreas = this.patches.map((_, index) => {
      const column = index % this.columns;
      const row = Math.floor(index / this.columns);
      const width = Math.min(WEATHER_PATCH_SIZE, columns - column * WEATHER_PATCH_SIZE);
      const height = Math.min(WEATHER_PATCH_SIZE, rows - row * WEATHER_PATCH_SIZE);
      return width * height;
    });
    this.restore(undefined, 0);
  }

  at(cell: HexCoordinate): Readonly<WeatherPatch> {
    return this.patches[this.patchIndex(cell)]!;
  }

  evaporate(cell: HexCoordinate, water: number, evaporationRate: number): number {
    const index = this.patchIndex(cell);
    const patch = this.patches[index]!;
    const evaporation =
      water *
      evaporationRate *
      (0.1 + patch.sunlight * patch.sunlight * 2.1) *
      (1 - clamp(patch.vapor)) *
      (patch.rain > 0 ? 0.35 : 1);
    patch.collected += evaporation / this.patchAreas[index]!;
    return water - evaporation;
  }

  snapshot(): CloudState[] {
    return this.patches.map(({ vapor, charge, rain, collected }) => ({
      vapor,
      charge,
      rain,
      collected,
    }));
  }

  restore(state: readonly CloudState[] | undefined, tick: number): void {
    const hasState = state?.length === this.patches.length;
    for (const [index, patch] of this.patches.entries()) {
      const saved = hasState ? state[index] : undefined;
      const column = index % this.columns;
      const row = Math.floor(index / this.columns);
      const front = this.front(column, row, tick);
      patch.vapor = isInRange(saved?.vapor) ? saved.vapor : this.incomingVapor(front);
      patch.charge = isInRange(saved?.charge)
        ? saved.charge
        : this.incomingCharge(column, row, tick);
      const rain = saved?.rain;
      patch.rain = isInRange(rain, MAX_RAIN) && rain >= SHOWER_END ? rain : 0;
      patch.collected = isInRange(saved?.collected) ? saved.collected : 0;
      this.updateLight(patch, front);
    }
  }

  advance(tick: number): void {
    for (let row = 0; row < this.rows; row += 1) {
      const rowStart = row * this.columns;
      let incomingVapor = this.incomingVapor(this.front(-1, row, tick));
      let incomingCharge = this.incomingCharge(-1, row, tick);
      for (let column = 0; column < this.columns; column += 1) {
        const index = rowStart + column;
        const patch = this.patches[index]!;
        const front = this.front(column, row, tick);
        // Read the previous upwind state before advancing the next patch.
        const localVapor = patch.vapor + patch.collected;
        const localCharge = patch.charge;
        const vapor = localVapor + (incomingVapor - localVapor) * WIND_SPEED;
        const carriedCharge = localCharge + (incomingCharge - localCharge) * WIND_SPEED;
        incomingVapor = localVapor;
        incomingCharge = localCharge;

        const cover = cloudCover(front, vapor);
        const warmth = skylight(cover);
        const energyTarget = 0.24 + warmth * 0.31 + front * 0.43 + Math.min(vapor, 1) * 0.13;
        const charge = carriedCharge + (energyTarget - carriedCharge) * 0.05;
        patch.rain = rainfall(vapor, charge, cover, patch.rain);
        patch.vapor = vapor - patch.rain;
        patch.charge = charge - patch.rain * 3;
        patch.collected = 0;
        this.updateLight(patch, front);
      }
    }
  }

  patchIndex({ column, row }: HexCoordinate): number {
    return (
      Math.floor(row / WEATHER_PATCH_SIZE) * this.columns + Math.floor(column / WEATHER_PATCH_SIZE)
    );
  }

  private front(column: number, row: number, tick: number): number {
    const x = column - tick * WIND_SPEED;
    return (
      valueNoise(x, row + tick * 0.006, 5.5, this.seed + 21_761) * 0.68 +
      valueNoise(x * 1.2, row, 2.4, this.seed + 97_351) * 0.32
    );
  }

  private incomingVapor(front: number): number {
    return 0.19 + front * 0.67;
  }

  private incomingCharge(column: number, row: number, tick: number): number {
    return 0.39 + 0.3 * valueNoise(column - tick * WIND_SPEED, row, 4, this.seed + 36_011);
  }

  private updateLight(patch: WeatherPatch, front: number): void {
    patch.cover = cloudCover(front, patch.vapor);
    patch.sunlight = skylight(patch.cover);
    patch.temperature = 12 + 44 * patch.sunlight ** 1.35;
  }
}

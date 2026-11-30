import type { Thing } from "./simulation";

export interface Fruit {
  readonly energy: number;
  readonly expiresAt: number;
  hydration: number;
}

export interface Egg {
  readonly offspring: Thing;
  readonly incubationTicks: number;
  readonly expiresAt: number;
  remaining: number;
}

export interface FloatingPod {
  readonly hue: number;
  readonly dormancy: number;
  readonly expiresAt: number;
  nextDriftTick: number;
}

export interface Husk {
  readonly energy: number;
  readonly expiresAt: number;
  water?: number;
}

export interface OrganicLitter {
  energy: number;
  water: number;
}

export const HUSK_WATER_CAPACITY = 0.04;

export interface WorldItems {
  fruit?: Fruit;
  egg?: Egg;
  pod?: FloatingPod;
  husk?: Husk;
  litter?: OrganicLitter;
  saltCrust?: number;
}

export const WORLD_ITEM_NAMES = {
  fruit: "Fruit",
  egg: "Egg",
  pod: "Floating pod",
  husk: "Husk",
  litter: "Organic litter",
  saltCrust: "Salt crust",
} as const satisfies Record<keyof WorldItems, string>;

export const WORLD_ITEM_KINDS = [
  "fruit",
  "egg",
  "pod",
  "husk",
  "litter",
  "saltCrust",
] as const satisfies readonly (keyof WorldItems)[];

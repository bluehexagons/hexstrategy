import type { Thing } from "./simulation";

export interface Fruit {
  readonly energy: number;
  readonly hydration: number;
  readonly expiresAt: number;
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

export interface WorldItems {
  fruit?: Fruit;
  egg?: Egg;
  pod?: FloatingPod;
  husk?: { readonly energy: number; readonly expiresAt: number };
  saltCrust?: number;
}

export const WORLD_ITEM_NAMES = {
  fruit: "Fruit",
  egg: "Egg",
  pod: "Floating pod",
  husk: "Husk",
  saltCrust: "Salt crust",
} as const satisfies Record<keyof WorldItems, string>;

export const WORLD_ITEM_KINDS = [
  "fruit",
  "egg",
  "pod",
  "husk",
  "saltCrust",
] as const satisfies readonly (keyof WorldItems)[];

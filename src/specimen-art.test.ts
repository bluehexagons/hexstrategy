import { describe, expect, it } from "vitest";
import { anatomyTraits } from "./morphology";
import { silhouette } from "./specimen-art";
import { Simulation, type Genome, type Thing } from "./simulation";

function outline({ genome, shape }: Pick<Thing, "genome" | "shape">) {
  return silhouette(genome, anatomyTraits(genome, shape));
}

function forms(world: Simulation) {
  return [...world.cells.values()].flatMap((cell) => cell.things);
}

describe("inherited anatomy", () => {
  it("reconstructs identical outlines from saved traits without advancing the world", () => {
    const world = new Simulation(undefined, true, 118);
    const snapshot = world.snapshot();
    const initial = forms(world).map(outline);
    expect(initial.length).toBeGreaterThan(1);
    expect(forms(Simulation.restore(snapshot)).map(outline)).toEqual(initial);
    expect(world.snapshot()).toEqual(snapshot);
  });

  it.each([
    ["rooted", 0.1, 0],
    ["flux", 0.5, 0],
    ["walker", 0.9, 0.1],
    ["flyer", 0.9, 0.9],
  ] as const)(
    "varies %s silhouettes with inherited points even at an identical genome",
    (_, temperament, lift) => {
      const population = forms(new Simulation(undefined, true, 118));
      const genome: Genome = { ...population[0]!.genome, temperament, lift };
      const profiles = population.map(({ shape }) => outline({ genome, shape }));
      expect(new Set(profiles.map((points) => points.length)).size).toBeGreaterThan(1);
      expect(new Set(profiles.map((points) => JSON.stringify(points))).size).toBeGreaterThan(
        population.length * 0.8,
      );
      for (const profile of profiles) {
        expect(profile.every(([x, y]) => Math.hypot(x, y) < 0.75)).toBe(true);
      }
    },
  );

  it("keeps a collected form's outline when replanted while the successor mutates", () => {
    const world = new Simulation(undefined, true, 118);
    const source = [...world.cells.values()].find((c) => c.things.length === 1)!;
    const parent = source.things[0]!;
    parent.phase = "ready";
    const original = outline(parent);
    expect(world.collectCells([source.key])).toBe(1);
    expect(outline(source.things[0]!)).not.toEqual(original);
    const target = [...world.cells.values()].find((c) => c.buildable && !c.things.length)!;
    expect(world.seedCells([target.key], world.specimens[0]!.number)).toBe(1);
    expect(outline(target.things[0]!)).toEqual(original);
  });
});

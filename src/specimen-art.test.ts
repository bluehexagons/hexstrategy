import { describe, expect, it } from "vitest";
import { anatomyTraits } from "./specimen-art";
import { Simulation } from "./simulation";

function traits(simulation: Simulation) {
  return [...simulation.cells.values()].flatMap((cell) =>
    cell.things.map((thing) => anatomyTraits(thing.genome)),
  );
}

describe("inherited anatomy", () => {
  it("reconstructs identical anatomy from saved genomes without advancing the world", () => {
    const world = new Simulation(undefined, true, 118);
    const snapshot = world.snapshot();
    const initial = traits(world);
    expect(initial.length).toBeGreaterThan(1);
    expect(new Set(initial.map((t) => t.petals)).size).toBeGreaterThan(1);
    expect(traits(Simulation.restore(snapshot))).toEqual(initial);
    expect(world.snapshot()).toEqual(snapshot);
  });
});

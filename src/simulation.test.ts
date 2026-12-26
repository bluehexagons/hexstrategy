import { describe, expect, it, vi } from "vitest";
import { hexDistance, neighbors } from "./hex";
import {
  HEAVY_RAIN,
  WEATHER_PATCH_SIZE,
  sunlightPercent,
  weatherLabel,
  type WeatherPatch,
} from "./weather";
import { HUSK_WATER_CAPACITY } from "./world-items";
import {
  MAP_COLUMNS,
  MAP_ROWS,
  MAX_THINGS_PER_CELL,
  MAX_SURFACE_WATER,
  MAX_WORLD_THINGS,
  ENERGY_PHASE_TICKS,
  Simulation,
  TICK_MS,
  flightRange,
  formBehaviorLabel,
  generatorProgress,
  maturePulseRemaining,
  thingProgress,
  thingRotation,
  thingScale,
  type SimulationCell,
  type Genome,
  type Mote,
  type Thing,
} from "./simulation";

function buildableCells(simulation: Simulation, count: number): SimulationCell[] {
  return [...simulation.cells.values()].filter(({ buildable }) => buildable).slice(0, count);
}

function landmarks(world: Simulation) {
  return [...world.cells.values()]
    .filter(({ landmark }) => landmark !== null)
    .map(({ key, terrain, landmark }) => ({ key, terrain, landmark }));
}

function fixWeather(world: Simulation, conditions: Partial<WeatherPatch>): void {
  vi.spyOn(world.weather, "advance").mockImplementation(() => undefined);
  for (const patch of world.weather.patches) {
    Object.assign(patch, { temperature: 20, sunlight: 0.6, rain: 0, vapor: 0.25 }, conditions);
  }
}

function growthWithPeer(peerMetabolism: number, reverse = false) {
  const world = new Simulation(() => 0.5, false, 91_117);
  const cell = world.cellAt("20,20")!;
  cell.energy = 0.04;
  world.seedCells([cell.key]);
  const focal = cell.things[0]!;
  focal.phase = "growing";
  const peer = {
    ...focal,
    id: "peer",
    genome: { ...focal.genome, metabolism: peerMetabolism },
  };
  cell.things.push(peer);
  if (reverse) cell.things.reverse();

  world.advance(TICK_MS);
  return {
    focalProgress: focal.progressTicks,
    energy: cell.energy,
    hydration: cell.hydration,
    contested: world.inspectInteractions(cell).contested,
  };
}

function readyForm(world: Simulation, cell: SimulationCell, traits: Partial<Genome>): Thing {
  world.seedCells([cell.key]);
  const previous = cell.things[0]!;
  const form: Thing = {
    ...previous,
    phase: "ready" as const,
    genome: { ...previous.genome, ...traits },
    readySinceTick: world.ticks,
    maturePulseAt: world.ticks + 500,
    nextBehaviorTick: world.ticks + 1,
  };
  cell.things[0] = form;
  return form;
}

function movementWorld(lift: number, energy = 0.4) {
  const world = new Simulation(undefined, false, 91_117);
  const start = world.cellAt("20,20")!;
  const step = world.cellAt("21,20")!;
  const landing = [...world.cells.values()].find(
    (candidate) =>
      candidate.buildable &&
      candidate.column === start.column + 6 &&
      hexDistance(start, candidate) === 6,
  )!;
  world.cells.clear();
  for (const cell of [start, step, landing]) {
    world.cells.set(cell.key, cell);
    cell.hydration = 0.5;
  }
  start.energy = energy;
  step.energy = 0.65;
  landing.energy = 0.99;
  const form = readyForm(world, start, { temperament: 0.9, lift, metabolism: 1, spread: 0.12 });
  return { world, start, step, landing, form };
}

function maturityTiming(roll: number, traits: Partial<Genome>) {
  const world = new Simulation(() => roll, false, 91_117);
  const cell = world.cellAt("20,20")!;
  world.seedCells([cell.key]);
  const previous = cell.things[0]!;
  const form: Thing = {
    ...previous,
    phase: "growing" as const,
    genome: { ...previous.genome, ...traits },
    progressTicks: previous.growthTicks - 0.001,
  };
  cell.things[0] = form;
  world.advance(TICK_MS);
  expect(form.phase).toBe("ready");
  return {
    pulse: form.maturePulseAt! - world.ticks,
    action: form.nextBehaviorTick! - world.ticks,
    lifespan: form.decaysAt! - world.ticks,
  };
}

describe("Simulation", () => {
  it("emits one mark per successful action target, including while paused", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [cell] = buildableCells(world, 1);
    const targets = [cell!.key, "2,2", cell!.key];
    const onEvent = vi.fn();
    world.onEvent = onEvent;
    world.setPaused(true);

    expect(world.seedCells(targets)).toBe(1);
    expect(world.pulseCells(targets)).toBe(1);
    expect(world.clearCells(targets)).toBe(1);
    expect(world.clearCells(targets)).toBe(0);
    cell!.cachedEnergy = 0.03;
    expect(world.releaseCaches(targets)).toBe(1);
    expect(world.releaseCaches(targets)).toBe(0);
    expect(onEvent.mock.calls).toEqual([
      ["seed", cell],
      ["pulse", cell],
      ["clear", cell],
      ["cache-release", cell],
    ]);
    expect(world.ticks).toBe(0);
    expect(Simulation.restore(world.snapshot()).onEvent).toBeUndefined();
  });

  it("finds the next ready cell and wraps while leaving selection and collection alone", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [first, waiting, last] = buildableCells(world, 3);
    if (!first || !waiting || !last) throw new Error("Expected three buildable cells");
    expect(world.nextReadyCell(0)).toBeUndefined();
    world.seedCells([waiting.key]);
    readyForm(world, first, {});
    const form = readyForm(world, last, {});
    world.selectCell(waiting.key);

    expect(world.nextReadyCell(first.index)).toBe(last);
    expect(world.nextReadyCell(last.index)).toBe(first);
    expect([...world.selectedKeys]).toEqual([waiting.key]);
    expect(last.things[0]).toBe(form);
    expect(world.samples).toBe(0);
  });

  it("generates a large procedural map while retaining the original void", () => {
    const first = new Simulation(() => 0.5, false, 123_456);
    const second = new Simulation(() => 0.5, false, 123_456);

    expect(first.cells).toHaveLength(MAP_COLUMNS * MAP_ROWS);
    expect(first.cells.size).toBeGreaterThan(6_000);
    expect(first.cellAt("2,2")?.buildable).toBe(false);
    expect(new Set([...first.cells.values()].map(({ terrain }) => terrain)).size).toBeGreaterThan(
      1,
    );
    expect([...first.cells.values()].map(({ terrain }) => terrain)).toEqual(
      [...second.cells.values()].map(({ terrain }) => terrain),
    );
  });

  it("places landmarks by terrain and map seed", () => {
    const world = new Simulation(undefined, false, 91_117);
    const objects = landmarks(world);
    const outcrops = objects.filter(({ landmark }) => landmark === "outcrop");
    const seeps = objects.filter(({ landmark }) => landmark === "seep-stone");

    expect(outcrops.some(({ terrain }) => terrain === "ridge")).toBe(true);
    expect(seeps.some(({ terrain }) => terrain === "basin")).toBe(true);
    expect(outcrops.every(({ terrain }) => terrain === "ridge" || terrain === "field")).toBe(true);
    expect(seeps.every(({ terrain }) => terrain === "basin" || terrain === "field")).toBe(true);
    expect(landmarks(Simulation.restore(world.snapshot()))).toEqual(objects);
    expect(landmarks(new Simulation(undefined, false, 91_118))).not.toEqual(objects);
  });

  it("retains more water at seeps and shelters growing forms at outcrops", () => {
    const world = new Simulation(undefined, false, 91_117);
    const outcrop = [...world.cells.values()].find(({ landmark }) => landmark === "outcrop")!;
    const seep = [...world.cells.values()].find(({ landmark }) => landmark === "seep-stone")!;
    world.seedCells([outcrop.key]);
    const growing = outcrop.things[0]!;
    growing.phase = "growing";
    outcrop.hydration = 0.6;
    outcrop.energy = 0.5;
    const exposed = Simulation.restore(world.snapshot());
    const bareOutcrop = { ...exposed.cellAt(outcrop.key)!, landmark: null };
    const bareSeep = { ...exposed.cellAt(seep.key)!, landmark: null };
    exposed.cells.set(outcrop.key, bareOutcrop);
    exposed.cells.set(seep.key, bareSeep);

    for (const map of [world, exposed]) {
      const patch = map.weather.patches.find((candidate) => candidate === map.weather.at(outcrop))!;
      Object.assign(patch, { temperature: 56, sunlight: 1, rain: 0, vapor: 0.25 });
      vi.spyOn(map.weather, "advance").mockImplementation(() => undefined);
      map.advance(TICK_MS);
    }

    expect(seep.hydration).toBeGreaterThan(bareSeep.hydration);
    expect(outcrop.hydration).toBeGreaterThan(bareOutcrop.hydration);
    expect(growing.progressTicks).toBeGreaterThan(bareOutcrop.things[0]!.progressTicks);
  });

  it("slowly balances hydration toward terrain and exchanges it with neighboring hexes", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cells = [...world.cells.values()];
    const basin = cells.find(({ terrain }) => terrain === "basin")!;
    const field = cells.find(({ terrain }) => terrain === "field")!;
    const ridge = cells.find(({ terrain }) => terrain === "ridge")!;
    const wet = world.cellAt("21,20")!;
    const dry = world.cellAt("20,20")!;
    const voidCell = world.cellAt("2,2")!;
    for (const cell of cells) cell.hydration = cell.buildable ? 0.5 : 0;
    wet.hydration = 1;
    dry.hydration = 0;
    const withoutWetNeighbor = Simulation.restore(world.snapshot());
    withoutWetNeighbor.cellAt(wet.key)!.hydration = 0.5;

    world.advance(TICK_MS);
    withoutWetNeighbor.advance(TICK_MS);
    expect(wet.hydration).toBeLessThan(1);
    expect(wet.hydration).toBeGreaterThan(0.95);
    expect(dry.hydration).toBeGreaterThan(withoutWetNeighbor.cellAt(dry.key)!.hydration);

    world.advance(120 * TICK_MS);
    expect(basin.hydration).toBeGreaterThan(field.hydration);
    expect(field.hydration).toBeGreaterThan(ridge.hydration);
    expect(voidCell.hydration).toBe(0);
  });

  it.each([false, true])(
    "routes excess rain downhill before it soaks in (reversed order %s)",
    (reverse) => {
      const makeSlope = (rain: number) => {
        const world = new Simulation(undefined, false, 91_117);
        const ridge = { ...world.cellAt("19,20")!, terrain: "ridge" as const, elevation: 0.76 };
        const basin = { ...world.cellAt("20,20")!, terrain: "basin" as const, elevation: 0.4 };
        const uphill = { ...world.cellAt("19,19")!, terrain: "ridge" as const, elevation: 0.82 };
        const cells = [ridge, basin, uphill];
        if (reverse) cells.reverse();
        world.cells.clear();
        for (const cell of cells) {
          cell.hydration = 0.8;
          world.cells.set(cell.key, cell);
        }
        fixWeather(world, { vapor: 1 });
        const storm = world.weather.patches.find((patch) => patch === world.weather.at(ridge))!;
        storm.rain = rain;
        return { world, ridge, basin, uphill, storm };
      };

      const dry = makeSlope(0);
      const wet = makeSlope(0.02);
      dry.world.advance(TICK_MS);
      wet.world.advance(TICK_MS);
      expect(wet.basin.hydration).toBe(dry.basin.hydration);
      expect(wet.basin.surfaceWater).toBeGreaterThan(0);
      expect(wet.uphill.surfaceWater).toBe(0);
      expect(
        wet.ridge.surfaceWater + wet.basin.surfaceWater + wet.ridge.hydration - dry.ridge.hydration,
      ).toBeCloseTo(0.02, 6);

      wet.storm.rain = 0;
      dry.world.advance(TICK_MS);
      wet.world.advance(TICK_MS);
      expect(wet.basin.hydration).toBeGreaterThan(dry.basin.hydration);
    },
  );

  it("installs timed generators and an initial procedural ecology", () => {
    const simulation = new Simulation(undefined, true, 71_321);
    const generators = [...simulation.cells.values()]
      .map(({ generator }) => generator)
      .filter((generator) => generator !== null);
    const initialMotes = simulation.motes.length;

    expect(generators.length).toBeGreaterThan(10);
    expect(simulation.thingCount).toBeGreaterThan(10);
    expect(initialMotes).toBeGreaterThan(0);
    expect(generatorProgress(generators[0]!, 0.5)).toBeGreaterThanOrEqual(0);

    const longestCycle = Math.max(...generators.map(({ cycleTicks }) => cycleTicks));
    simulation.advance((longestCycle + 1) * TICK_MS);

    expect(simulation.motes.length).toBeGreaterThan(initialMotes);
    expect(simulation.motes.some(({ previousKey, key }) => previousKey !== key)).toBe(true);
  });

  it("replays procedural simulation from the same world seed", () => {
    const first = new Simulation(undefined, true, 808_808);
    const second = new Simulation(undefined, true, 808_808);

    first.advance(24 * TICK_MS);
    second.advance(24 * TICK_MS);

    expect(first.motes.map(({ key }) => key)).toEqual(second.motes.map(({ key }) => key));
    expect(first.thingCount).toBe(second.thingCount);
    expect(first.averageEnergy).toBeCloseTo(second.averageEnergy, 8);
  });

  it("seeds procedural things while respecting cell limits", () => {
    const simulation = new Simulation(() => 0.5, false, 9);
    const [cell] = buildableCells(simulation, 1);
    if (!cell) throw new Error("Expected a buildable cell");

    expect(simulation.seedCells([cell.key])).toBe(1);
    for (let index = 1; index < MAX_THINGS_PER_CELL; index += 1) simulation.seedCells([cell.key]);

    expect(cell.things).toHaveLength(MAX_THINGS_PER_CELL);
    expect(simulation.seedCells([cell.key, "2,2"])).toBe(0);
  });

  it("limits batch seeding and specimen planting to the remaining world capacity", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const [sample, ...sites] = buildableCells(world, MAX_WORLD_THINGS + 2);
    readyForm(world, sample!, { spread: 0 });
    world.collectCells([sample!.key]);
    const specimen = world.specimens[0]!;
    const keys = sites.map(({ key }) => key);

    expect(world.seedCells(keys)).toBe(MAX_WORLD_THINGS - 1);
    expect(world.thingCount).toBe(MAX_WORLD_THINGS);
    const open = keys.slice(MAX_WORLD_THINGS - 1);
    expect(world.seedCells(open, specimen.number)).toBe(0);

    world.clearCells([sample!.key]);
    expect(world.seedCells(open, specimen.number)).toBe(1);
    expect(world.cellAt(open[0]!)!.things[0]!.genome).toEqual(specimen.form.genome);
    expect(world.cellAt(open[1]!)!.things).toHaveLength(0);
    expect(world.thingCount).toBe(MAX_WORLD_THINGS);
  });

  it("waits, then advances energy-dependent growth on the 250 millisecond world tick", () => {
    const simulation = new Simulation(() => 0.5, false, 22);
    const [cell] = buildableCells(simulation, 1);
    if (!cell) throw new Error("Expected a buildable cell");
    simulation.seedCells([cell.key]);
    const thing = cell.things[0];
    if (!thing) throw new Error("Expected a seeded thing");

    expect(simulation.advance(TICK_MS - 1)).toBe(0);
    expect(thing.progressTicks).toBe(0);
    expect(simulation.advance(1)).toBe(1);
    expect(thing.waitedTicks).toBe(1);
    simulation.advance(thing.waitTicks * TICK_MS);

    expect(thing.progressTicks).toBeGreaterThan(0);
    expect(thingProgress(thing)).toBeGreaterThan(0);
    expect(Math.abs(thingRotation(thing, 0.5))).toBeLessThan(0.5);
    expect(thingScale(thing, 0)).toBeLessThan(thingScale(thing, 0.5));
    expect(thingScale(thing, 1)).toBe(1);
  });

  it("leaves a selected form alone until collected and keeps its imprint and successor", () => {
    const simulation = new Simulation(() => 0.5, false, 44);
    const [cell] = buildableCells(simulation, 1);
    if (!cell) throw new Error("Expected a buildable cell");
    simulation.seedCells([cell.key]);
    simulation.selectCell(cell.key);
    const original = cell.things[0];
    if (!original) throw new Error("Expected a seeded thing");

    simulation.advance(220 * TICK_MS);
    expect(original.phase).toBe("ready");
    expect(simulation.samples).toBe(0);
    expect(cell.imprints).toHaveLength(0);

    simulation.setPaused(true);
    const tick = simulation.ticks;
    expect(simulation.collectCells(simulation.selectedKeys)).toBe(1);
    const successor = cell.things[0];

    expect(simulation.samples).toBe(1);
    expect(cell.imprints).toHaveLength(1);
    expect(cell.imprints[0]).toMatchObject({ genome: original.genome, shape: original.shape });
    expect(successor?.generation).toBe(2);
    expect(successor?.id).not.toBe(original.id);
    expect(successor?.genome.growthRate).toBeCloseTo(original.genome.growthRate);
    expect(simulation.selectedKeys.has(cell.key)).toBe(true);
    expect(simulation.ticks).toBe(tick);
    expect(simulation.paused).toBe(true);
  });

  it("can echo a picked mutation into an open neighboring cell", () => {
    const simulation = new Simulation(() => 0, false, 77);
    const cell = [...simulation.cells.values()].find(
      (candidate) =>
        candidate.buildable &&
        candidate.column > 4 &&
        candidate.row > 4 &&
        candidate.column < MAP_COLUMNS - 4 &&
        candidate.row < MAP_ROWS - 4,
    );
    if (!cell) throw new Error("Expected an interior buildable cell");
    readyForm(simulation, cell, {});
    expect(simulation.collectCells([cell.key])).toBe(1);

    expect(simulation.samples).toBe(1);
    expect(simulation.thingCount).toBe(2);
    expect(simulation.motes.length).toBe(1);
  });

  it("collects once per eligible target and stops echoing at the population limit", () => {
    const world = new Simulation(() => 0, false, 91_117);
    const first = world.cellAt("20,20")!;
    const second = world.cellAt("21,20")!;
    const filler = buildableCells(world, 716);
    world.seedCells(filler.map(({ key }) => key));
    for (const cell of [first, second]) {
      readyForm(world, cell, { spread: 0.58 });
      world.selectCell(cell.key, "add");
    }
    world.seedCells([first.key]);
    const otherMatureForm = first.things[1]!;
    otherMatureForm.phase = "ready";
    expect(world.thingCount).toBe(719);

    expect(world.collectCells([first.key, filler[0]!.key, "2,2", first.key, second.key])).toBe(2);
    expect(world.samples).toBe(2);
    expect(world.thingCount).toBe(720);
    expect(first.things[0]!.generation).toBe(2);
    expect(first.things[1]).toBe(otherMatureForm);
    expect(second.things[0]!.generation).toBe(2);
  });

  it("supports additive and toggle selection plus batch clearing", () => {
    const simulation = new Simulation(() => 0.5, false, 101);
    const [first, second] = buildableCells(simulation, 2);
    if (!first || !second) throw new Error("Expected buildable cells");
    simulation.seedCells([first.key, second.key]);
    simulation.selectCell(first.key);
    simulation.selectCell(second.key, "add");
    simulation.selectCell(first.key, "toggle");

    expect([...simulation.selectedKeys]).toEqual([second.key]);
    expect(simulation.clearCells([first.key, second.key])).toBe(2);
    expect(simulation.thingCount).toBe(0);
  });

  it("pulses each selected cell once, echoes to neighbors, and fades on ticks", () => {
    const simulation = new Simulation(() => 0.5, false, 101);
    const cell = [...simulation.cells.values()].find(
      (candidate) =>
        candidate.buildable &&
        neighbors(candidate).some((point) => simulation.cellAt(point)?.buildable),
    );
    if (!cell) throw new Error("Expected a cell with a buildable neighbor");
    const neighbor = neighbors(cell)
      .map((point) => simulation.cellAt(point))
      .find((candidate) => candidate?.buildable);
    if (!neighbor) throw new Error("Expected a buildable neighbor");
    const cellEnergy = cell.energy;
    const neighborEnergy = neighbor.energy;

    expect(simulation.pulseCells([cell.key, cell.key, "2,2"])).toBe(1);
    expect(cell.energy).toBeCloseTo(cellEnergy + 0.32);
    expect(neighbor.energy).toBeCloseTo(neighborEnergy + 0.16);
    expect(cell.resonance).toBe(1);
    expect(neighbor.resonance).toBe(0.6);
    expect(simulation.cellAt("2,2")?.resonance).toBe(0);

    simulation.advance(TICK_MS);
    expect(cell.resonance).toBeLessThan(1);
    expect(cell.resonance).toBeGreaterThan(0);
  });

  it("releases a mote when pulsing a source", () => {
    const simulation = new Simulation(undefined, true, 91_117);
    const source = [...simulation.cells.values()].find(({ generator }) => generator !== null);
    if (!source) throw new Error("Expected a source");
    const before = simulation.motes.length;

    expect(simulation.pulseCells([source.key])).toBe(1);
    expect(simulation.motes).toHaveLength(before + 1);
  });

  it("diffuses generated energy through neighboring cells", () => {
    const simulation = new Simulation(undefined, true, 91_117);
    const source = [...simulation.cells.values()].find(({ generator }) => generator !== null);
    if (!source) throw new Error("Expected a generator");
    const neighbor = buildableCells(simulation, simulation.cells.size).find(
      (candidate) => Math.abs(candidate.row - source.row) <= 1 && candidate.key !== source.key,
    );
    if (!neighbor) throw new Error("Expected a neighboring cell");
    const initialEnergy = neighbor.energy;

    simulation.advance(8 * TICK_MS);

    expect(neighbor.energy).not.toBe(initialEnergy);
    expect(simulation.averageEnergy).toBeGreaterThan(0);
  });

  it("preserves the fractional frame across pause, save and resume", () => {
    const world = new Simulation(undefined, false, 118);
    fixWeather(world, {});
    world.advance(75);
    world.setPaused(true);
    world.advance(600);
    const restored = Simulation.restore(world.snapshot());
    fixWeather(restored, {});
    expect(restored.tickFraction).toBeCloseTo(75 / TICK_MS);
    restored.setPaused(false);
    expect(restored.advance(TICK_MS - 76)).toBe(0);
    expect(restored.advance(1)).toBe(1);
    expect(restored.tickFraction).toBe(0);
  });

  it("freezes the complete simulation while paused", () => {
    const simulation = new Simulation(undefined, true, 55);
    const initialMotes = simulation.motes.map(({ key }) => key);
    simulation.setPaused(true);

    expect(simulation.advance(TICK_MS * 8)).toBe(0);
    expect(simulation.ticks).toBe(0);
    expect(simulation.motes.map(({ key }) => key)).toEqual(initialMotes);
  });
});

describe("saved worlds", () => {
  it("rejects invalid clocks before resuming the tick loop", () => {
    const snapshot = new Simulation(undefined, false, 42).snapshot();
    for (const accumulatorMs of [Infinity, NaN, -1, TICK_MS]) {
      expect(() => Simulation.restore({ ...snapshot, accumulatorMs })).toThrow(/timing/);
    }
    expect(() => Simulation.restore({ ...snapshot, ticks: NaN })).toThrow(/counters/);
  });

  it("keeps nonfinite saved energy and resonance from spreading to neighbors", () => {
    const original = new Simulation(undefined, false, 42);
    const snapshot = original.snapshot();
    const cell = original.cellAt("20,20")!;
    snapshot.cells[cell.index]!.energy = NaN;
    snapshot.cells[cell.index]!.resonance = Infinity;
    const loaded = Simulation.restore(snapshot);
    fixWeather(loaded, {});
    expect(loaded.advance(TICK_MS)).toBe(1);
    for (const current of [cell, ...neighbors(cell)]) {
      const restored = loaded.cellAt(current)!;
      expect(Number.isFinite(restored.energy)).toBe(true);
      expect(Number.isFinite(restored.resonance)).toBe(true);
    }
  });

  it("restores all world items and skips items missing from older saves", () => {
    const original = new Simulation(undefined, false, 91_117);
    const cell = original.cellAt("20,20")!;
    original.seedCells([cell.key]);
    const offspring = cell.things.pop()!;
    cell.items = {
      fruit: { energy: 0.08, hydration: 0.04, expiresAt: 32 },
      egg: { offspring, incubationTicks: 20, remaining: 8, expiresAt: 150 },
      pod: { hue: 90, dormancy: 1.1, nextDriftTick: 9, expiresAt: 90 },
      husk: { energy: 0.03, expiresAt: 72, water: 0.02 },
      litter: { energy: 0.04, water: 0.02 },
      saltCrust: 0.02,
    };
    const snapshot = original.snapshot();
    const loaded = Simulation.restore(snapshot);
    expect(loaded.cellAt(cell.key)!.items).toEqual(cell.items);
    expect(loaded.cellAt(cell.key)!.items).not.toBe(cell.items);
    original.advance(36 * TICK_MS);
    loaded.advance(36 * TICK_MS);
    expect(loaded.snapshot()).toEqual(original.snapshot());

    const savedHusk = snapshot.cells[cell.index]!.items!.husk!;
    savedHusk.water = 1;
    expect(Simulation.restore(snapshot).cellAt(cell.key)!.items!.husk!.water).toBe(
      HUSK_WATER_CAPACITY,
    );
    delete savedHusk.water;
    expect(Simulation.restore(snapshot).cellAt(cell.key)!.items!.husk!.water).toBeUndefined();
    delete snapshot.cells[cell.index]!.items;
    expect(Simulation.restore(snapshot).cellAt(cell.key)!.items).toBeUndefined();
  });

  it("restores saved soil and surface water and initializes older saves from their terrain", () => {
    const original = new Simulation(undefined, false, 91_117);
    const cell = original.cellAt("20,20")!;
    const terrainHydration = cell.hydration;
    cell.hydration = 0.17;
    cell.surfaceWater = 0.1;
    const snapshot = original.snapshot();
    expect(Simulation.restore(snapshot).cellAt(cell.key)).toMatchObject({
      hydration: 0.17,
      surfaceWater: 0.1,
    });

    snapshot.cells[cell.index]!.surfaceWater = 1;
    expect(Simulation.restore(snapshot).cellAt(cell.key)!.surfaceWater).toBe(MAX_SURFACE_WATER);
    delete snapshot.cells[cell.index]!.hydration;
    delete snapshot.cells[cell.index]!.surfaceWater;
    expect(Simulation.restore(snapshot).cellAt(cell.key)).toMatchObject({
      hydration: terrainHydration,
      surfaceWater: 0,
    });
  });

  it("restores energy caches and releases only the energy removed from the cache", () => {
    const original = new Simulation(undefined, false, 91_117);
    const cell = original.cellAt("20,20")!;
    cell.cachedEnergy = 0.1;
    const snapshot = original.snapshot();
    const loaded = Simulation.restore(snapshot);
    delete snapshot.cells[cell.index]!.cachedEnergy;
    const legacy = Simulation.restore(snapshot);
    const cached = loaded.cellAt(cell.key)!;
    const bare = legacy.cellAt(cell.key)!;
    expect(cached.cachedEnergy).toBe(0.1);
    expect(bare.cachedEnergy).toBe(0);

    loaded.advance(TICK_MS);
    legacy.advance(TICK_MS);
    expect(cached.energy).toBeGreaterThan(bare.energy);
    expect(cached.energy - bare.energy).toBeCloseTo(0.1 - cached.cachedEnergy, 6);
    loaded.advance(300 * TICK_MS);
    expect(cached.cachedEnergy).toBe(0);
  });

  it("releases selected caches immediately and keeps any energy that does not fit", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [open, almostFull, full, empty] = buildableCells(world, 4);
    Object.assign(open!, { energy: 0.2, cachedEnergy: 0.09 });
    Object.assign(almostFull!, { energy: 0.95, cachedEnergy: 0.09 });
    Object.assign(full!, { energy: 1, cachedEnergy: 0.09 });
    world.setPaused(true);
    const targets = [open!.key, almostFull!.key, full!.key, empty!.key, "2,2", open!.key];
    for (const key of targets) world.selectCell(key, "add");
    const selected = [...world.selectedKeys];
    const emptyEnergy = empty!.energy;

    expect(world.releaseCaches(world.selectedKeys)).toBe(2);
    expect(open!.energy).toBeCloseTo(0.29);
    expect(open!.cachedEnergy).toBe(0);
    expect(almostFull!.energy).toBe(1);
    expect(almostFull!.cachedEnergy).toBeCloseTo(0.04);
    expect(full!.cachedEnergy).toBe(0.09);
    expect(empty!.energy).toBe(emptyEnergy);
    expect(world.releaseCaches(targets)).toBe(0);
    expect(world.ticks).toBe(0);
    expect(world.motes).toHaveLength(0);
    expect([...world.selectedKeys]).toEqual(selected);
    expect(Simulation.restore(world.snapshot()).cellAt(almostFull!.key)).toMatchObject({
      energy: 1,
      cachedEnergy: almostFull!.cachedEnergy,
    });
  });

  it("restores a detached snapshot and continues the same procedural timeline", () => {
    const original = new Simulation(undefined, true, 91_117);
    const source = [...original.cells.values()].find(({ generator }) => generator !== null)!;
    original.selectCell(source.key);
    original.pulseCells([source.key]);
    original.seedCells([source.key]);
    original.advance(37 * TICK_MS + 100);

    const snapshot = original.snapshot();
    const loaded = Simulation.restore(snapshot);

    expect(loaded.snapshot()).toEqual(snapshot);
    expect(loaded.weather.patches).toEqual(original.weather.patches);
    expect(loaded.advance(150)).toBe(1);
    original.advance(150);
    expect(loaded.ticks).not.toBe(snapshot.ticks);

    for (const world of [original, loaded]) {
      world.advance(61 * TICK_MS);
      world.seedCells([source.key]);
      world.pulseCells([source.key]);
    }
    expect(loaded.snapshot()).toEqual(original.snapshot());
  });

  it("generates weather at the saved world clock for older saves", () => {
    const original = new Simulation(undefined, false, 91_117);
    original.advance(13 * TICK_MS);
    const legacy = { ...original.snapshot(), weather: undefined };
    const loaded = Simulation.restore(legacy);
    const sameSave = Simulation.restore(legacy);

    expect(loaded.weather.patches).toEqual(sameSave.weather.patches);
    expect(loaded.weather.patches).not.toEqual(
      new Simulation(undefined, false, 91_117).weather.patches,
    );
    expect(loaded.advance(TICK_MS)).toBe(1);
  });

  it("recovers damaged cloud fields without resetting the rest of the weather", () => {
    const world = new Simulation(undefined, false, 91_117);
    world.advance(35 * TICK_MS);
    const snapshot = world.snapshot();
    const startingWeather = Simulation.restore({ ...snapshot, weather: undefined }).weather;
    const broken = snapshot.weather![0]!;
    broken.vapor = Number.NaN;
    broken.charge = 2;
    broken.rain = -0.02;
    broken.collected = Number.POSITIVE_INFINITY;

    const loaded = Simulation.restore(snapshot);
    expect(loaded.weather.patches[0]).toEqual(startingWeather.patches[0]);
    expect(loaded.weather.patches[1]).toEqual(world.weather.patches[1]);
    loaded.advance(TICK_MS);
    expect([...loaded.cells.values()].every(({ hydration }) => Number.isFinite(hydration))).toBe(
      true,
    );
  });

  it("keeps a saved paused clock paused", () => {
    const original = new Simulation(undefined, true, 55);
    original.setPaused(true);

    const loaded = Simulation.restore(original.snapshot());

    expect(loaded.paused).toBe(true);
    expect(loaded.advance(TICK_MS * 8)).toBe(0);
  });

  it("drops an empty items container when damaged litter is zeroed on restore", () => {
    const original = new Simulation(undefined, false, 55);
    const cell = buildableCells(original, 1)[0]!;
    cell.items = { litter: { energy: Number.NaN, water: 0 } };

    const loaded = Simulation.restore(original.snapshot());

    expect(loaded.cellAt(cell.key)?.items).toBeUndefined();
  });

  it("keeps nested snapshot items, moves, and specimens detached across snapshot and restore", () => {
    const original = new Simulation(undefined, false, 55);
    const [cell, neighbor] = buildableCells(original, 2);
    original.seedCells([cell!.key]);
    const form = cell!.things[0]!;
    form.phase = "ready";
    form.lastMove = {
      from: { column: neighbor!.column, row: neighbor!.row },
      tick: 3,
      mode: "walk",
      distance: 1,
      cost: 0.02,
    };
    cell!.items = {
      fruit: { energy: 0.08, hydration: 0.04, expiresAt: 50 },
      egg: {
        offspring: { ...form, id: "egg-child" },
        incubationTicks: 10,
        remaining: 4,
        expiresAt: 60,
      },
      litter: { energy: 0.03, water: 0.01 },
    };
    original.collectCells([cell!.key]);

    const snapshot = original.snapshot();
    const restored = Simulation.restore(snapshot);

    // Mutating the live world does not affect the snapshot or restored world.
    cell!.items.fruit!.hydration = 0;
    cell!.items.egg!.offspring.phase = "waiting";
    cell!.items.litter!.energy = 0;
    form.lastMove.from.column = 99;
    original.specimens[0]!.origin.column = 99;

    const restoredCell = restored.cellAt(cell!.key)!;
    expect(snapshot.cells[cell!.index]!.items?.fruit?.hydration).toBe(0.04);
    expect(restoredCell.items?.fruit?.hydration).toBe(0.04);
    expect(restoredCell.items?.egg?.offspring.phase).toBe("ready");
    expect(restoredCell.items?.litter?.energy).toBe(0.03);
    expect(restored.specimens[0]!.origin.column).toBe(cell!.column);

    // Mutating the restored world does not affect the snapshot.
    restoredCell.items!.fruit!.hydration = 0.01;
    restoredCell.items!.egg!.offspring.phase = "growing";
    restored.specimens[0]!.origin.column = 77;
    expect(snapshot.cells[cell!.index]!.items?.fruit?.hydration).toBe(0.04);
    expect(snapshot.cells[cell!.index]!.items?.egg?.offspring.phase).toBe("ready");
    expect(snapshot.specimens![0]!.origin.column).toBe(cell!.column);
  });
});

describe("world items", () => {
  it("finds current objects by type, wraps, and leaves the selection alone", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [empty, first, last] = [...world.cells.values()].filter(
      ({ buildable, landmark }) => buildable && !landmark,
    );
    if (!empty || !first || !last) throw new Error("Expected three cells without landmarks");
    world.selectCell(empty.key);
    empty.items = {};
    const fruit = { energy: 0.08, hydration: 0.04, expiresAt: 32 };
    first.items = { fruit };
    last.items = { fruit };
    first.cachedEnergy = 0.02;
    first.surfaceWater = 0.04;
    last.surfaceWater = 0.001;

    expect(world.nextObjectCell(empty.index - 1)).not.toBe(empty);
    expect(world.nextObjectCell(first.index, "fruit")).toBe(last);
    expect(world.nextObjectCell(last.index, "fruit")).toBe(first);
    expect(world.nextObjectCell(last.index, "cache")).toBe(first);
    expect(world.nextObjectCell(first.index, "pool")).toBe(first);
    expect(world.nextObjectCell(-1, "outcrop")?.landmark).toBe("outcrop");
    expect(world.nextObjectCell(-1, "egg")).toBeUndefined();

    delete last.items.fruit;
    first.cachedEnergy = 0;
    first.surfaceWater = 0.002;
    expect(world.nextObjectCell(first.index, "fruit")).toBe(first);
    expect(world.nextObjectCell(-1, "cache")).toBeUndefined();
    expect(world.nextObjectCell(-1, "pool")).toBeUndefined();
    expect([...world.selectedKeys]).toEqual([empty.key]);
  });

  it("clears an egg-only hex and preserves unrelated items when clearing", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    world.seedCells([cell.key]);
    const offspring = cell.things.pop()!;
    const egg = { offspring, incubationTicks: 20, remaining: 1, expiresAt: 50 };
    cell.items = { egg };
    world.selectCell(cell.key);
    expect(world.clearCells([cell.key])).toBe(1);
    expect(cell.items).toBeUndefined();
    expect(world.selectedKeys.size).toBe(0);
    expect(world.clearCells([cell.key])).toBe(0);

    const fruit = { energy: 0.08, hydration: 0.04, expiresAt: 32 };
    cell.items = { egg, fruit };
    expect(world.clearCells([cell.key])).toBe(1);
    expect(cell.items).toEqual({ fruit });
    world.advance(TICK_MS);
    expect(cell.things).toHaveLength(0);
  });

  it("spends soil resources to grow fruit and deposits its recyclable share as litter", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.energy = 0.55;
    cell.hydration = 0.8;
    readyForm(world, cell, { temperament: 0.1, spread: 0.5 });
    const reference = Simulation.restore(world.snapshot());
    const bare = reference.cellAt(cell.key)!;
    bare.things[0]!.nextBehaviorTick = 500;
    world.advance(TICK_MS);
    reference.advance(TICK_MS);

    const fruit = cell.items!.fruit!;
    expect(fruit.energy).toBeCloseTo(bare.energy - cell.energy);
    expect(fruit.hydration).toBeCloseTo(bare.hydration - cell.hydration);
    const beforeDecay = Simulation.restore(world.snapshot());
    beforeDecay.cellAt(cell.key)!.items = undefined;
    for (const map of [world, beforeDecay]) {
      map.cellAt(cell.key)!.things[0]!.nextBehaviorTick = 500;
      map.ticks = fruit.expiresAt - 1;
      map.advance(TICK_MS);
    }
    expect(cell.items).toEqual({
      litter: { energy: fruit.energy * 0.6, water: fruit.hydration * 0.8 },
    });
    expect(cell.energy).toBe(beforeDecay.cellAt(cell.key)!.energy);
    expect(cell.hydration).toBe(beforeDecay.cellAt(cell.key)!.hydration);
  });

  it("dries fruit faster in the sun and returns its lost water to the cloud above", () => {
    const sun = new Simulation(undefined, false, 91_117);
    const cell = sun.cellAt("20,20")!;
    const fruit = { energy: 0.08, hydration: 0.05, expiresAt: 80 };
    cell.items = { fruit };
    const shade = Simulation.restore(sun.snapshot());
    const empty = Simulation.restore(sun.snapshot());
    empty.cellAt(cell.key)!.items = undefined;
    fixWeather(sun, { sunlight: 1 });
    fixWeather(shade, { sunlight: 0 });
    fixWeather(empty, { sunlight: 1 });

    for (const world of [sun, shade, empty]) world.advance(TICK_MS);

    expect(fruit.hydration).toBeLessThan(shade.cellAt(cell.key)!.items!.fruit!.hydration);
    expect(fruit.energy).toBe(0.08);
    const fruitVapor = sun.weather.at(cell).collected - empty.weather.at(cell).collected;
    expect(fruitVapor * WEATHER_PATCH_SIZE ** 2).toBeCloseTo(0.05 - fruit.hydration, 8);
  });

  it("lets ripe fruit attract a roamer to a hex with less energy", () => {
    const { world, start, step, form } = movementWorld(0, 0.33);
    step.energy = 0.23;
    step.items = { fruit: { energy: 0.09, hydration: 0.04, expiresAt: 80 } };
    const soilEnergy = step.energy;
    world.advance(TICK_MS);
    expect(step.things[0]).toBe(form);
    expect(step.items?.fruit).toBeUndefined();
    expect(step.energy).toBeGreaterThan(soilEnergy - 0.02);
    expect(start.things).toHaveLength(0);
  });

  it("lets a roamer stay to feed and sometimes lay an egg on rich ground", () => {
    const { world, start, step, form } = movementWorld(0, 0.65);
    step.energy = 0.26;
    const parent = { ...form, genome: { ...form.genome, spread: 0.58 } };
    start.things[0] = parent;
    world.advance(TICK_MS);
    expect(parent.lastMove).toBeUndefined();
    expect(start.items?.egg).toBeUndefined();
    expect(start.hydration).toBeLessThan(step.hydration);

    world.ticks = 10;
    parent.nextBehaviorTick = 11;
    world.advance(TICK_MS);
    expect(start.items?.egg).toBeDefined();
  });

  it("lets a roamer drink from a pool after eating dried fruit", () => {
    const driedFruit = { energy: 0.1, hydration: 0.001, expiresAt: 80 };
    const setup = (surfaceWater: number, acts: boolean) => {
      const { world, start, form } = movementWorld(1, 0.8);
      fixWeather(world, { sunlight: 0, vapor: 1 });
      for (const cell of world.cells.values()) cell.hydration = 0;
      start.surfaceWater = surfaceWater;
      start.items = { fruit: { ...driedFruit } };
      start.things[0] = {
        ...form,
        genome: { ...form.genome, dormancy: 0.4, spread: 0.58 },
        nextBehaviorTick: acts ? 1 : 2,
      };
      world.advance(TICK_MS);
      return start;
    };

    const dry = setup(0, true);
    const wet = setup(0.12, true);
    const untouched = setup(0.12, false);
    expect(dry.items?.egg).toBeUndefined();
    expect(wet.items?.egg).toBeDefined();
    expect(wet.items?.fruit).toBeUndefined();
    expect(wet.hydration).toBe(untouched.hydration);
    expect(untouched.surfaceWater - wet.surfaceWater).toBeCloseTo(0.025);
  });

  it("lets a roamer eat in place and leave a mutated egg that waits for water and room", () => {
    const { world, start, form } = movementWorld(1, 0.8);
    fixWeather(world, { temperature: 24 });
    start.things[0] = { ...form, lineageNumber: 9, genome: { ...form.genome, spread: 0.58 } };
    const parent = start.things[0];
    start.items = { fruit: { energy: 0.1, hydration: 0.06, expiresAt: 80 } };
    world.advance(TICK_MS);
    expect(start.items?.fruit).toBeUndefined();
    expect(parent.lastMove).toBeUndefined();
    const egg = start.items.egg!;
    expect(egg.offspring).toMatchObject({ lineageNumber: 9, generation: 2, phase: "waiting" });
    expect(egg.offspring.genome).not.toEqual(parent.genome);
    parent.nextBehaviorTick = 500;
    start.hydration = 0.03;
    world.advance(TICK_MS);
    expect(egg.remaining).toBe(egg.incubationTicks);
    expect(world.eggStatus(start)).toBe("Waiting for water");

    start.hydration = 0.75;
    world.seedCells([start.key]);
    world.seedCells([start.key]);
    world.advance(TICK_MS);
    expect(egg.remaining).toBe(egg.incubationTicks);
    expect(world.eggStatus(start)).toBe("Waiting for room");
    start.things.splice(1);
    world.advance(egg.incubationTicks * TICK_MS);
    expect(start.items?.egg).toBeUndefined();
    expect(start.things).toContain(egg.offspring);
  });

  it("incubates higher-dormancy eggs in drier soil and expires stalled eggs", () => {
    const { world, start, step, form } = movementWorld(0);
    fixWeather(world, { temperature: 24 });
    form.nextBehaviorTick = 500;
    for (const [cell, dormancy] of [
      [start, 1.8],
      [step, 0.4],
    ] as const) {
      cell.hydration = 0.28;
      cell.items = {
        egg: {
          offspring: { ...form, genome: { ...form.genome, dormancy }, phase: "waiting" },
          incubationTicks: 2,
          remaining: 2,
          expiresAt: 3,
        },
      };
    }
    world.advance(TICK_MS);
    expect(start.items!.egg!.remaining).toBe(1);
    expect(step.items!.egg!.remaining).toBe(2);
    world.advance(2 * TICK_MS);
    expect(start.things).toHaveLength(2);
    expect(step.things).toHaveLength(0);
    expect(step.items).toEqual({ litter: { energy: 0.025, water: 0 } });
  });

  it("pauses a flooded egg and draws from a shallow pool when it hatches", () => {
    const world = new Simulation(undefined, false, 91_117);
    const nest = [...world.cells.values()].find(({ terrain }) => terrain === "basin")!;
    world.seedCells([nest.key]);
    const form = nest.things.pop()!;
    const offspring = { ...form, genome: { ...form.genome, dormancy: 0.4 } };
    const egg = { offspring, incubationTicks: 2, remaining: 1, expiresAt: 50 };
    nest.items = { egg };
    nest.energy = 0.65;
    nest.hydration = 0.5;
    nest.surfaceWater = 0.15;
    const shade = { sunlight: 0, vapor: 1 };
    fixWeather(world, shade);
    const onEvent = vi.fn();
    world.onEvent = onEvent;

    world.advance(TICK_MS);
    expect(egg.remaining).toBe(1);
    expect(world.eggStatus(nest)).toBe("Waiting for pool to drain");
    expect(onEvent).not.toHaveBeenCalled();

    nest.hydration = 0.365;
    nest.surfaceWater = 0.022;
    const empty = Simulation.restore(world.snapshot());
    fixWeather(empty, shade);
    const bare = empty.cellAt(nest.key)!;
    bare.items = undefined;
    world.advance(TICK_MS);
    empty.advance(TICK_MS);

    expect(bare.hydration).toBeLessThan(0.39);
    expect(bare.surfaceWater - nest.surfaceWater).toBeCloseTo(0.012, 6);
    expect(nest.hydration).toBe(bare.hydration);
    expect(nest.things).toContain(offspring);
    expect(nest.items).toBeUndefined();
    expect(onEvent.mock.calls).toEqual([["hatch", nest, undefined, offspring]]);
  });

  it("holds a hatch at the world population cap and resumes when space opens", () => {
    const world = new Simulation(undefined, false, 91_117);
    fixWeather(world, { temperature: 24 });
    const [nest, ...occupied] = buildableCells(world, 721);
    world.seedCells([nest!.key]);
    const offspring = nest!.things.pop()!;
    nest!.energy = 0.65;
    nest!.hydration = 0.75;
    nest!.items = {
      egg: { offspring, incubationTicks: 20, remaining: 1, expiresAt: 50 },
    };
    world.seedCells(occupied.map(({ key }) => key));
    world.advance(TICK_MS);
    expect(nest!.things).toHaveLength(0);
    expect(world.eggStatus(nest!)).toBe("Waiting for room in the world");

    world.clearCells([occupied[0]!.key]);
    world.advance(TICK_MS);
    expect(nest!.items).toBeUndefined();
    expect(nest!.things).toContain(offspring);
    expect(world.thingCount).toBe(720);
  });

  it("slows incubation in cold weather and finishes after it warms", () => {
    const world = new Simulation(undefined, false, 91_117);
    const nest = world.cellAt("20,20")!;
    world.seedCells([nest.key]);
    const offspring = nest.things.pop()!;
    const egg = { offspring, incubationTicks: 2, remaining: 2, expiresAt: 50 };
    nest.items = { egg };
    nest.energy = 0.65;
    nest.hydration = 0.55;
    fixWeather(world, { sunlight: 0, temperature: 14 });

    world.advance(TICK_MS);
    expect(egg.remaining).toBe(1.5);
    expect(world.eggStatus(nest)).toBe("Incubating · 25% · Slower in the cold");
    for (const patch of world.weather.patches) patch.temperature = 24;
    world.advance(TICK_MS);
    expect(egg.remaining).toBe(0.5);
    world.advance(TICK_MS);
    expect(nest.things).toContain(offspring);
    expect(nest.items).toBeUndefined();
  });

  it("suspends exposed eggs in extreme heat while shelter and dormancy allow incubation", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [exposed, dormant, ready] = buildableCells(world, 10).filter(({ landmark }) => !landmark);
    const sheltered = [...world.cells.values()].find(({ landmark }) => landmark === "outcrop")!;
    fixWeather(world, { temperature: 54, sunlight: 1 });

    for (const [nest, dormancy, remaining] of [
      [exposed!, 0.4, 2],
      [sheltered, 0.4, 2],
      [dormant!, 1.8, 2],
      [ready!, 0.4, 0],
    ] as const) {
      world.seedCells([nest.key]);
      const form = nest.things.pop()!;
      const offspring = { ...form, genome: { ...form.genome, dormancy } };
      nest.items = {
        egg: { offspring, incubationTicks: 2, remaining, expiresAt: 40 },
      };
      nest.energy = 0.65;
      nest.hydration = 0.65;
    }

    world.advance(TICK_MS);
    expect(exposed!.items?.egg?.remaining).toBe(2);
    expect(ready!.items?.egg?.remaining).toBe(0);
    expect(ready!.things).toHaveLength(0);
    expect(world.eggStatus(exposed!)).toBe("Waiting for the ground to cool");
    for (const nest of [sheltered, dormant!]) {
      expect(nest.items?.egg?.remaining).toBe(1.5);
      expect(world.eggStatus(nest)).toBe("Incubating · 25% · Slower in the heat");
    }

    for (const patch of world.weather.patches) patch.temperature = 26;
    world.advance(TICK_MS);
    expect(exposed!.items?.egg?.remaining).toBe(1);
    expect(ready!.things).toHaveLength(1);
    expect(ready!.items).toBeUndefined();
  });

  it.each(["heavy rain", "runoff"])(
    "spends flux reserves on a pod and moves it downhill in %s",
    (carrier) => {
      const world = new Simulation(undefined, false, 91_117);
      const origin = { ...world.cellAt("20,20")!, terrain: "ridge" as const, elevation: 0.78 };
      const slope = { ...world.cellAt("21,20")!, terrain: "field" as const, elevation: 0.65 };
      const basin = { ...world.cellAt("22,20")!, terrain: "basin" as const, elevation: 0.54 };
      world.cells.clear();
      for (const cell of [origin, slope, basin]) {
        cell.hydration = 0.65;
        world.cells.set(cell.key, cell);
      }
      world.ticks = ENERGY_PHASE_TICKS - 1;
      const parent = readyForm(world, origin, { temperament: 0.35, spread: 0.55, dormancy: 1.4 });
      parent.storedEnergy = 0.08;
      parent.storedHydration = 0.032;
      world.advance(TICK_MS);
      const pod = origin.items!.pod!;
      expect(pod.dormancy).toBe(1.4);
      expect(parent.storedEnergy).toBe(0);
      expect(parent.storedHydration).toBe(0);
      parent.nextBehaviorTick = 500;
      fixWeather(world, { rain: 0.002 });
      world.advance(8 * TICK_MS);
      expect(origin.items!.pod).toBe(pod);
      for (const patch of world.weather.patches) patch.rain = carrier === "heavy rain" ? 0.015 : 0;
      if (carrier === "runoff") origin.surfaceWater = 0.15;
      world.advance(TICK_MS);
      expect(origin.items).toBeUndefined();
      expect(slope.items!.pod).toBe(pod);
      expect(basin.items).toBeUndefined();
      world.advance(4 * TICK_MS);
      expect(basin.items!.pod).toBe(pod);
      world.advance(4 * TICK_MS);
      expect(basin.items).toBeUndefined();
      expect(world.motes[0]).toMatchObject({ key: basin.key, carriedDormancy: 1.4 });
    },
  );

  it.each([false, true])(
    "resolves competing pod drifts by flow regardless of map order (reversed %s)",
    (reverse) => {
      const world = new Simulation(undefined, false, 91_117);
      const upstream = { ...world.cellAt("20,20")!, terrain: "ridge" as const, elevation: 0.78 };
      const slope = { ...world.cellAt("21,20")!, terrain: "field" as const, elevation: 0.65 };
      const basin = { ...world.cellAt("22,20")!, terrain: "basin" as const, elevation: 0.54 };
      const tributary = { ...world.cellAt("20,19")!, terrain: "ridge" as const, elevation: 0.78 };
      const cells = [upstream, slope, basin, tributary];
      world.cells.clear();
      for (const cell of reverse ? cells.toReversed() : cells) {
        expect(cell.buildable).toBe(true);
        world.cells.set(cell.key, cell);
        cell.hydration = 0.6;
      }
      fixWeather(world, { sunlight: 0, vapor: 1 });
      const pod = { dormancy: 1, expiresAt: 50, nextDriftTick: 1 };
      upstream.surfaceWater = 0.07;
      slope.surfaceWater = 0.14;
      tributary.surfaceWater = 0.22;
      upstream.items = { pod: { ...pod, hue: 170 } };
      slope.items = { pod: { ...pod, hue: 180 } };
      tributary.items = { pod: { ...pod, hue: 190 } };
      const onEvent = vi.fn();
      world.onEvent = onEvent;

      world.advance(TICK_MS);

      expect(upstream.items.pod?.hue).toBe(170);
      expect(tributary.items.pod?.hue).toBe(190);
      expect(slope.items).toBeUndefined();
      expect(basin.items?.pod?.hue).toBe(180);
      expect(onEvent.mock.calls).toEqual([["pod-drift", slope, basin]]);

      world.advance(TICK_MS);

      expect(upstream.items.pod?.hue).toBe(170);
      expect(tributary.items).toBeUndefined();
      expect(slope.items.pod?.hue).toBe(190);
      expect(basin.items?.pod?.hue).toBe(180);
      expect(onEvent.mock.calls).toEqual([
        ["pod-drift", slope, basin],
        ["pod-drift", tributary, slope],
      ]);
    },
  );

  it("lets a pod release water into a pool when it opens in a saturated basin", () => {
    const world = new Simulation(undefined, false, 91_117);
    const basin = { ...world.cellAt("22,20")!, terrain: "basin" as const, hydration: 1 };
    world.cells.clear();
    world.cells.set(basin.key, basin);
    fixWeather(world, { sunlight: 0, vapor: 1 });
    basin.items = { pod: { hue: 180, dormancy: 1, expiresAt: 50, nextDriftTick: 1 } };

    world.advance(TICK_MS);

    expect(basin.items).toBeUndefined();
    expect(world.motes).toHaveLength(1);
    expect(basin.hydration).toBe(1);
    expect(basin.surfaceWater).toBeGreaterThan(0);
  });

  it("preserves soil water under a pulse husk and converts the husk to litter at expiry", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const parent = readyForm(world, cell, { dormancy: 1.45, spread: 0.12 });
    parent.maturePulseAt = 1;
    parent.nextBehaviorTick = 500;
    cell.hydration = 0.6;
    world.advance(TICK_MS);
    const husk = cell.items!.husk!;
    expect(husk.energy).toBeGreaterThan(0);
    const exposed = Simulation.restore(world.snapshot());
    const bare = exposed.cellAt(cell.key)!;
    bare.items = undefined;
    for (const map of [world, exposed]) {
      fixWeather(map, { temperature: 56, sunlight: 1 });
      map.ticks = husk.expiresAt - 1;
      map.advance(TICK_MS);
    }
    expect(cell.items).toEqual({ litter: { energy: husk.energy, water: 0 } });
    expect(cell.energy).toBe(bare.energy);
    expect(cell.hydration).toBeGreaterThan(bare.hydration);
  });

  it("stores pooled rainfall in a husk and slowly gives it back to drying soil", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.hydration = 0.65;
    cell.items = { husk: { energy: 0.03, expiresAt: 72 } };
    const reference = Simulation.restore(world.snapshot());
    const bare = reference.cellAt(cell.key)!;
    bare.items = undefined;
    const rain = { sunlight: 0, vapor: 1, rain: 0.018 };
    for (const map of [world, reference]) {
      fixWeather(map, rain);
      map.advance(TICK_MS);
    }
    const husk = cell.items.husk!;
    expect(husk.water).toBeGreaterThan(0);
    expect(bare.surfaceWater - cell.surfaceWater).toBeCloseTo(husk.water!, 8);

    world.advance(15 * TICK_MS);
    expect(husk.water).toBeCloseTo(HUSK_WATER_CAPACITY, 8);
    for (const patch of world.weather.patches) patch.rain = 0;
    cell.hydration = 0.24;
    cell.surfaceWater = 0;
    const dry = Simulation.restore(world.snapshot());
    const dryCell = dry.cellAt(cell.key)!;
    delete dryCell.items!.husk!.water;
    fixWeather(dry, { sunlight: 0, vapor: 1 });
    world.advance(TICK_MS);
    dry.advance(TICK_MS);
    const released = HUSK_WATER_CAPACITY - husk.water!;
    expect(released).toBeGreaterThan(0);
    expect(cell.hydration - dryCell.hydration).toBeCloseTo(released, 8);
  });

  it("carries an expired husk's remaining water and an unopened pod's resources into litter", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.items = {
      husk: { energy: 0.03, expiresAt: 1, water: HUSK_WATER_CAPACITY },
      pod: { hue: 90, dormancy: 1, expiresAt: 1, nextDriftTick: 4 },
    };

    world.advance(TICK_MS);

    expect(cell.items).toEqual({
      litter: { energy: 0.03 + 0.016, water: HUSK_WATER_CAPACITY + 0.012 },
    });
    expect(world.motes).toHaveLength(0);
  });

  it("forms a salt crust in a hot drying basin, slows growth, and dissolves it in rain or pooled water", () => {
    const world = new Simulation(undefined, false, 91_117);
    const basin = [...world.cells.values()].find(
      ({ terrain, landmark }) => terrain === "basin" && !landmark,
    )!;
    basin.hydration = 0.6001;
    basin.energy = 0.5;
    const onEvent = vi.fn();
    world.onEvent = onEvent;
    fixWeather(world, { temperature: 56, sunlight: 1, vapor: 0 });
    world.advance(TICK_MS);
    expect(basin.items!.saltCrust).toBeGreaterThan(0);
    const form = readyForm(world, basin, { dormancy: 0.4 });
    form.phase = "growing";
    const exposed = Simulation.restore(world.snapshot());
    const bare = exposed.cellAt(basin.key)!;
    bare.items = undefined;
    fixWeather(exposed, { temperature: 56, sunlight: 1, vapor: 0 });
    world.advance(TICK_MS);
    exposed.advance(TICK_MS);
    expect(form.progressTicks).toBeLessThan(bare.things[0]!.progressTicks);

    for (const patch of world.weather.patches) patch.rain = 0.017;
    world.advance(3 * TICK_MS);
    expect(basin.items).toBeUndefined();

    for (const patch of world.weather.patches) patch.rain = 0;
    basin.items = { saltCrust: 0.004 };
    basin.surfaceWater = 0.05;
    world.advance(TICK_MS);
    expect(basin.items?.saltCrust).toBeUndefined();
    const environmentalEvents = onEvent.mock.calls
      .filter(([kind, cell]) => cell === basin && kind !== "seed")
      .map(([kind]) => kind);
    expect(environmentalEvents).toEqual(["salt-form", "pool-deep", "salt-wash", "salt-wash"]);
  });

  it("reduces the growth penalty as a salt crust thins", () => {
    const world = new Simulation(undefined, false, 91_117);
    const site = world.cellAt("20,20")!;
    readyForm(world, site, { dormancy: 0.4 }).phase = "growing";
    site.energy = 0.65;
    const snapshot = world.snapshot();

    const [fresh, thin, bare] = [0.04, 0.01, 0].map((saltCrust) => {
      const trial = Simulation.restore(snapshot);
      const cell = trial.cellAt(site.key)!;
      if (saltCrust > 0) cell.items = { saltCrust };
      fixWeather(trial, { temperature: 26, sunlight: 0.5, vapor: 1 });
      trial.advance(TICK_MS);
      return cell.things[0]!.progressTicks;
    });
    expect(thin).toBeGreaterThan(fresh!);
    expect(bare).toBeGreaterThan(thin!);
  });

  it("lets rain thin a salt crust enough for an egg to hatch", () => {
    const world = new Simulation(undefined, false, 91_117);
    const site = world.cellAt("20,20")!;
    world.seedCells([site.key]);
    const form = site.things.pop()!;
    const offspring = { ...form, genome: { ...form.genome, dormancy: 0.4 } };
    const egg = { offspring, incubationTicks: 2, remaining: 1, expiresAt: 50 };
    site.energy = 0.65;
    site.hydration = 0.42;
    site.items = { egg, saltCrust: 0.04 };
    fixWeather(world, { temperature: 26, sunlight: 0.5, vapor: 1 });

    world.advance(TICK_MS);
    expect(egg.remaining).toBe(1);
    expect(world.eggStatus(site)).toBe("Needs more water in salty soil");

    for (const patch of world.weather.patches) patch.rain = 0.008;
    world.advance(3 * TICK_MS);
    expect(site.things).toContain(offspring);
    expect(site.items?.saltCrust).toBeGreaterThan(0);
    expect(site.items?.saltCrust).toBeLessThan(0.04);
  });
});

describe("decomposition", () => {
  it.each([false, true])(
    "washes litter one step downhill per tick (reversed map %s)",
    (reverse) => {
      const world = new Simulation(undefined, false, 91_117);
      const origin = { ...world.cellAt("20,20")!, terrain: "ridge" as const, elevation: 0.78 };
      const slope = { ...world.cellAt("21,20")!, terrain: "field" as const, elevation: 0.65 };
      const basin = { ...world.cellAt("22,20")!, terrain: "basin" as const, elevation: 0.54 };
      world.cells.clear();
      for (const cell of reverse ? [basin, slope, origin] : [origin, slope, basin]) {
        cell.hydration = 0.6;
        world.cells.set(cell.key, cell);
      }
      fixWeather(world, { sunlight: 0, vapor: 1 });
      origin.surfaceWater = 0.15;
      origin.items = { litter: { energy: 0.08, water: 0.04 } };
      slope.surfaceWater = 0.1;
      slope.items = { saltCrust: 0.2 };

      world.advance(TICK_MS);
      const upstream = origin.items.litter!;
      const downstream = slope.items.litter!;
      expect(downstream.energy).toBeGreaterThan(0);
      expect(downstream.water).toBeGreaterThan(0);
      expect(upstream.energy + downstream.energy).toBeCloseTo(0.08 * 0.99, 8);
      expect(upstream.water + downstream.water).toBeCloseTo(0.04 * 0.99, 8);
      expect(basin.items?.litter).toBeUndefined();

      world.advance(TICK_MS);
      expect(basin.items!.litter!.energy).toBeGreaterThan(0);
    },
  );

  it("recycles litter faster in warm, damp soil than in cold, dry, or flooded soil", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.energy = 0.2;
    cell.items = { litter: { energy: 0.08, water: 0.04 } };
    const snapshot = world.snapshot();
    const released = [
      { hydration: 0.6, temperature: 30, pool: 0 },
      { hydration: 0.6, temperature: 12, pool: 0 },
      { hydration: 0.1, temperature: 30, pool: 0 },
      { hydration: 0.6, temperature: 30, pool: 0.15 },
    ].map(({ hydration, temperature, pool }) => {
      const map = Simulation.restore(snapshot);
      const soil = map.cellAt(cell.key)!;
      soil.hydration = hydration;
      soil.surfaceWater = pool;
      fixWeather(map, { temperature, vapor: 1 });
      map.advance(TICK_MS);
      let remaining = 0;
      for (const hex of map.cells.values()) remaining += hex.items?.litter?.energy ?? 0;
      return 0.08 - remaining;
    });

    expect(released[0]).toBeGreaterThan(0);
    for (const slow of released.slice(1)) {
      expect(slow).toBeGreaterThan(0);
      expect(released[0]).toBeGreaterThan(slow);
    }
  });

  it("returns the last traces to the soil and removes the empty litter from the finder", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.energy = 0.2;
    cell.hydration = 0.6;
    cell.items = { litter: { energy: 0.0004, water: 0.0003 } };
    const clean = Simulation.restore(world.snapshot());
    const bare = clean.cellAt(cell.key)!;
    bare.items = undefined;
    expect(world.nextObjectCell(-1, "litter")).toBe(cell);
    for (const map of [world, clean]) {
      fixWeather(map, { temperature: 30, vapor: 1 });
      map.advance(TICK_MS);
    }

    expect(cell.energy - bare.energy).toBeCloseTo(0.0004, 8);
    expect(cell.hydration - bare.hydration).toBeCloseTo(0.0003, 8);
    expect(cell.items).toBeUndefined();
    expect(world.nextObjectCell(-1, "litter")).toBeUndefined();
  });

  it("routes water to the surface when litter releases more than the soil can hold", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.hydration = 1;
    for (const neighbor of neighbors(cell)) world.cellAt(neighbor)!.hydration = 1;
    cell.items = { litter: { energy: 0, water: 1 } };
    const clean = Simulation.restore(world.snapshot());
    const bare = clean.cellAt(cell.key)!;
    bare.items = undefined;
    for (const map of [world, clean]) {
      fixWeather(map, { sunlight: 0, vapor: 1 });
      map.advance(TICK_MS);
    }

    const released = 1 - cell.items.litter!.water;
    expect(cell.hydration).toBeCloseTo(1, 8);
    expect(cell.surfaceWater).toBeGreaterThan(0);
    expect(cell.hydration - bare.hydration + cell.surfaceWater).toBeCloseTo(released, 8);
  });

  it("lets selected forms expire unless collected before their last tick", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [expired, collected] = buildableCells(world, 2);
    const form = readyForm(world, expired!, { spread: 0, dormancy: 1.3 });
    form.decaysAt = 1;
    form.maturePulseAt = 1;
    form.storedEnergy = 0.14;
    form.storedHydration = 0.08;
    const saved = readyForm(world, collected!, { spread: 0 });
    saved.decaysAt = 1;
    world.selectCell(expired!.key);
    world.selectCell(collected!.key, "add");
    world.collectCells([collected!.key]);

    world.advance(TICK_MS);

    expect(expired!.things).toHaveLength(0);
    expect(expired!.items?.husk).toBeUndefined();
    expect(expired!.items!.litter!.energy).toBeGreaterThan(0.14);
    expect(expired!.items!.litter!.water).toBeGreaterThan(0.08);
    expect(world.samples).toBe(1);
    expect(collected!.things[0]!.phase).toBe("waiting");
    expect(collected!.items?.litter).toBeUndefined();
  });
});

describe("weather", () => {
  it("finds matching weather one region at a time, wrapping past void and empty regions", () => {
    const world = new Simulation(undefined, false, 91_117);
    const voidCenter = world.cellAt("2,2")!;
    const first = [...world.cells.values()].find(
      (cell) => cell.buildable && world.weather.patchIndex(cell) === 0,
    )!;
    const second = world.cellAt("6,2")!;
    world.cells.clear();
    for (const cell of [voidCenter, first, second]) world.cells.set(cell.key, cell);
    fixWeather(world, { temperature: 24, sunlight: 0.4, rain: 0 });
    world.weather.patches[0]!.rain = HEAVY_RAIN - 0.001;
    world.weather.patches[1]!.rain = HEAVY_RAIN;
    world.weather.patches[2]!.rain = HEAVY_RAIN + 0.001;
    world.selectCell(first.key);

    expect(world.nextWeatherCell(first, "rain")).toBe(second);
    expect(world.nextWeatherCell(second, "rain")).toBe(first);
    expect(world.nextWeatherCell(first, "heavy-rain")).toBe(second);
    expect(world.nextWeatherCell(second, "heavy-rain")).toBe(second);
    expect(world.nextWeatherCell(second, "extreme-heat")).toBeUndefined();
    expect([...world.selectedKeys]).toEqual([first.key]);

    world.weather.patches[0]!.rain = 0;
    world.weather.patches[0]!.sunlight = 0;
    expect(world.nextWeatherCell(second, "dense-cloud")).toBe(first);
  });

  it("uses a zero-percent sunlight reading only for complete shade", () => {
    expect(sunlightPercent(0)).toBe(0);
    expect(sunlightPercent(0.0001)).toBe(1);
    expect(sunlightPercent(0.49)).toBe(49);
  });

  it("moves regional cloud cover and produces heat, full shade, and rain together", () => {
    const world = new Simulation(undefined, false, 91_117);
    const starting = world.weather.patches.map(({ cover }) => cover);
    world.advance(25 * TICK_MS);
    const patches = world.weather.patches;
    const conditions = patches.map(weatherLabel);

    expect(patches.map(({ cover }) => cover)).not.toEqual(starting);
    expect(conditions.filter((condition) => condition === "Extreme heat").length).toBeLessThan(
      patches.length / 2,
    );
    expect(conditions).toContain("Extreme heat");
    expect(patches.some(({ sunlight }) => sunlight === 0)).toBe(true);
    expect(conditions).toContain("Rain");

    world.setPaused(true);
    const paused = world.weather.snapshot();
    expect(world.advance(TICK_MS * 10)).toBe(0);
    expect(world.weather.snapshot()).toEqual(paused);
  });

  it.each([91_117, 123_456])(
    "keeps showers local while allowing heavy rain in world %i",
    (seed) => {
      const world = new Simulation(undefined, true, seed);
      const patches = world.weather.patches;
      const ticks = 480;
      let rainyPatchTicks = 0;
      let strongestRain = 0;
      for (let tick = 0; tick < ticks; tick += 1) {
        world.advance(TICK_MS);
        for (const { rain } of patches) {
          if (rain > 0) rainyPatchTicks += 1;
          strongestRain = Math.max(strongestRain, rain);
        }
      }
      expect(rainyPatchTicks / (ticks * patches.length)).toBeLessThan(0.1);
      expect(strongestRain).toBeGreaterThanOrEqual(HEAVY_RAIN);
    },
  );

  it("restores active showers and drops old drizzle below the shower threshold", () => {
    const world = new Simulation(undefined, false, 91_117);
    const saved = world.snapshot();
    const [drizzle, shower] = saved.weather!;
    drizzle!.rain = 0.001;
    shower!.rain = 0.004;

    const restored = Simulation.restore(saved).weather.snapshot();
    expect(restored[0]).toEqual({ ...drizzle, rain: 0 });
    expect(restored[1]).toEqual(shower);
  });

  it("collects the surface water lost to evaporation and carries it downwind", () => {
    const world = new Simulation(undefined, false, 91_117);
    const hydrationTotal = () =>
      [...world.cells.values()].reduce((sum, { hydration }) => sum + hydration, 0);
    const uncharged = world.weather.snapshot();
    for (const patch of uncharged) patch.charge = 0;
    world.weather.restore(uncharged, world.ticks);
    const starting = hydrationTotal();
    world.advance(TICK_MS);
    const afterEvaporation = world.weather.snapshot();
    const groundLoss = starting - hydrationTotal();
    const collected = afterEvaporation.reduce((sum, patch) => sum + patch.collected, 0);
    expect(world.weather.patches.every(({ rain }) => rain === 0)).toBe(true);
    expect(groundLoss).toBeGreaterThan(0);
    expect(collected * WEATHER_PATCH_SIZE ** 2).toBeCloseTo(groundLoss, 4);

    const withoutEvaporation = Simulation.restore(world.snapshot());
    const originalCollection = afterEvaporation[1]!.collected;
    for (const patch of afterEvaporation) patch.collected = 0;
    withoutEvaporation.weather.restore(afterEvaporation, world.ticks);
    const receivingHex = { column: WEATHER_PATCH_SIZE, row: 0 };
    world.advance(TICK_MS);
    withoutEvaporation.advance(TICK_MS);
    const difference =
      world.weather.at(receivingHex).vapor - withoutEvaporation.weather.at(receivingHex).vapor;
    expect(difference).toBeGreaterThan(0);
    expect(difference).toBeGreaterThan(originalCollection * 0.96);
  });

  it("requires cloud energy and water for rain, which depletes vapor and wets the soil", () => {
    const rainy = new Simulation(undefined, false, 91_117);
    const sheltered = [...rainy.cells.values()].find(
      (cell) => cell.buildable && rainy.weather.at(cell).cover > 0.87,
    )!;
    const uncharged = Simulation.restore(rainy.snapshot());
    const dry = Simulation.restore(rainy.snapshot());
    for (const [world, vapor, charge] of [
      [rainy, 0.88, 0.83],
      [uncharged, 0.88, 0],
      [dry, 0.15, 0.83],
    ] as const) {
      const state = world.weather.snapshot();
      for (const patch of state) {
        patch.vapor = vapor;
        patch.charge = charge;
      }
      world.weather.restore(state, world.ticks);
      world.advance(TICK_MS);
    }
    const patch = rainy.weather.at(sheltered);
    expect(weatherLabel(patch)).toBe("Heavy rain");
    expect(uncharged.weather.at(sheltered).rain).toBe(0);
    expect(dry.weather.at(sheltered).rain).toBe(0);
    expect(uncharged.weather.at(sheltered).vapor - patch.vapor).toBeCloseTo(patch.rain);
    expect(sheltered.hydration).toBeGreaterThan(uncharged.cellAt(sheltered.key)!.hydration);
  });

  it("evaporates a surface pool into its cloud faster in direct sun", () => {
    const shade = new Simulation(undefined, false, 91_117);
    const cell = shade.cellAt("20,20")!;
    cell.surfaceWater = 0.1;
    const sun = Simulation.restore(shade.snapshot());
    const dry = Simulation.restore(shade.snapshot());
    dry.cellAt(cell.key)!.surfaceWater = 0;
    fixWeather(shade, { sunlight: 0, vapor: 0.3 });
    fixWeather(sun, { sunlight: 1, vapor: 0.3 });
    fixWeather(dry, { sunlight: 1, vapor: 0.3 });
    for (const world of [shade, sun, dry]) world.advance(TICK_MS);

    expect(sun.cellAt(cell.key)!.surfaceWater).toBeLessThan(cell.surfaceWater);
    expect(sun.weather.at(cell).collected).toBeGreaterThan(dry.weather.at(cell).collected);
  });
});

describe("evolving ecology", () => {
  it("returns stored energy and water to the ground when a form is cleared", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.hydration = 0.7;
    cell.energy = 0.6;
    const form = readyForm(world, cell, { temperament: 0.35 });
    form.storedHydration = 0.15;
    form.storedEnergy = 0.3;

    expect(world.clearCells([cell.key])).toBe(1);
    expect(cell.hydration).toBeCloseTo(0.85);
    expect(cell.energy).toBeCloseTo(0.9);
    expect(cell.things).toHaveLength(0);
    expect(world.clearCells([cell.key])).toBe(0);
    expect(cell.hydration).toBeCloseTo(0.85);
  });

  it("adds water from cleared forms to a pool up to its capacity", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const other = world.cellAt("21,20")!;
    for (const [site, pool] of [
      [cell, 0.03],
      [other, 0.23],
    ] as const) {
      site.hydration = 0.98;
      site.surfaceWater = pool;
      readyForm(world, site, { temperament: 0.35 }).storedHydration = 0.1;
    }

    expect(world.clearCells([cell.key, other.key])).toBe(2);
    expect(cell.hydration).toBe(1);
    expect(cell.surfaceWater).toBeCloseTo(0.11);
    expect(other.hydration).toBe(1);
    expect(other.surfaceWater).toBe(MAX_SURFACE_WATER);
  });

  it("varies the pulse, first action, and lifespan with inherited traits and random rolls", () => {
    const fast = { dormancy: 0.75, growthRate: 1.3, spread: 0.4 };
    const slow = { dormancy: 1.35, growthRate: 0.7, spread: 0.16 };
    const early = maturityTiming(0.2, fast);
    const late = maturityTiming(0.8, fast);
    const dormant = maturityTiming(0.2, slow);

    expect(early.pulse).toBeLessThan(late.pulse);
    expect(early.action).toBeLessThan(late.action);
    expect(early.pulse).toBeLessThan(dormant.pulse);
    expect(early.action).toBeLessThan(dormant.action);
    expect(early.lifespan).toBeLessThan(late.lifespan);
    expect(early.lifespan).toBeLessThan(dormant.lifespan);
  });

  it("pulses once on its scheduled tick and can spread while still ready to collect", () => {
    const world = new Simulation(() => 0, false, 91_117);
    const parentCell = world.cellAt("20,20")!;
    world.seedCells([parentCell.key]);
    const form = parentCell.things[0]!;
    const parent = {
      ...form,
      phase: "growing" as const,
      lineageNumber: 7,
      genome: { ...form.genome, temperament: 0.52 },
    };
    parent.progressTicks = parent.growthTicks - 0.01;
    parentCell.things[0] = parent;
    const onEvent = vi.fn();
    world.onEvent = onEvent;
    world.advance(TICK_MS);
    expect(parent.phase).toBe("ready");
    expect(onEvent).toHaveBeenCalledWith("mature", parentCell, undefined, parent);

    const delay = parent.maturePulseAt! - world.ticks;
    parent.nextBehaviorTick = world.ticks + 200;
    world.advance((delay - 1) * TICK_MS);
    expect(parentCell.resonance).toBe(0);
    expect(world.thingCount).toBe(1);
    world.advance(TICK_MS);
    expect(parentCell.resonance).toBe(1);
    expect(world.thingCount).toBe(2);
    expect(world.samples).toBe(0);
    expect(parentCell.things[0]).toBe(parent);

    const child = neighbors(parentCell)
      .map((neighbor) => world.cellAt(neighbor))
      .find((cell) => cell?.things.length)!;
    expect(child.things[0]).toMatchObject({ generation: 2, phase: "waiting", lineageNumber: 7 });
    expect(child.things[0]!.genome.temperament).toBeCloseTo(0.38);
    expect(child.resonance).toBeGreaterThan(0);
    world.advance(20 * TICK_MS);
    expect(parentCell.resonance).toBe(0);
    expect(world.thingCount).toBe(2);
    expect(onEvent.mock.calls.filter(([kind]) => kind === "mature-pulse")).toEqual([
      ["mature-pulse", parentCell, undefined, parent],
    ]);
  });

  it("favors a moist seedbed more strongly when the parent has low dormancy", () => {
    for (const dormancy of [0.4, 1.8]) {
      const world = new Simulation(() => 0.43, false, 91_117);
      const parentCell = world.cellAt("20,20")!;
      const [dry, wet] = neighbors(parentCell)
        .map((coordinate) => world.cellAt(coordinate)!)
        .filter((cell) => cell.buildable);
      world.cells.clear();
      for (const cell of [parentCell, dry!, wet!]) {
        cell.energy = 0.35;
        world.cells.set(cell.key, cell);
      }
      fixWeather(world, { sunlight: 0, vapor: 1 });
      dry!.hydration = 0.18;
      wet!.hydration = 0.6;
      const parent = readyForm(world, parentCell, { dormancy, spread: 0.58 });
      parent.maturePulseAt = 1;
      parent.nextBehaviorTick = 2;

      world.advance(TICK_MS);

      expect(world.thingCount).toBe(2);
      expect((dormancy < 1 ? wet : dry)!.things[0]!.generation).toBe(2);
    }
  });

  it("collects a form before its automatic pulse and resets the clock when replanting", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const target = world.cellAt("21,20")!;
    const form = readyForm(world, cell, { temperament: 0.35 });
    form.maturePulseAt = 1;
    form.storedEnergy = 0.25;
    form.storedHydration = 0.2;
    const hydration = cell.hydration;
    world.collectCells([cell.key]);
    expect(world.samples).toBe(1);
    expect(cell.resonance).toBe(0);
    expect(cell.energy).toBeGreaterThan(0.4);
    expect(cell.hydration - hydration).toBeCloseTo(0.2);
    expect(world.thingCount).toBe(1);
    expect(world.seedCells([target.key], 1)).toBe(1);
    expect(target.things[0]).toMatchObject({
      readySinceTick: undefined,
      maturePulseAt: undefined,
      nextBehaviorTick: undefined,
      storedEnergy: undefined,
      storedHydration: undefined,
    });
  });

  it("deposits the full water reserve of a collected form when soil alone cannot hold it", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.hydration = 1;
    const form = readyForm(world, cell, { temperament: 0.35, spread: 0 });
    form.storedHydration = 0.13;
    form.nextBehaviorTick = 2;
    const water = cell.hydration + cell.surfaceWater;
    world.collectCells([cell.key]);

    expect(world.samples).toBe(1);
    expect(cell.hydration).toBe(1);
    expect(cell.hydration + cell.surfaceWater).toBeCloseTo(water + form.storedHydration);
  });

  it("resumes a saved maturity countdown and starts a fresh countdown for older saves", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const form = readyForm(world, cell, { temperament: 0.1 });
    form.maturePulseAt = 2;
    form.nextBehaviorTick = 200;
    world.advance(TICK_MS);
    const snapshot = world.snapshot();
    const resumed = Simulation.restore(snapshot);
    const savedForm = snapshot.cells[cell.index]!.things[0]!;
    expect(resumed.cellAt(cell.key)!.things[0]!.decaysAt).toBe(savedForm.decaysAt);
    delete savedForm.decaysAt;
    delete savedForm.maturePulseAt;
    const legacy = Simulation.restore(snapshot);
    delete savedForm.readySinceTick;
    const untracked = Simulation.restore(snapshot);

    resumed.setPaused(true);
    expect(resumed.advance(2 * TICK_MS)).toBe(0);
    expect(resumed.cellAt(cell.key)!.resonance).toBe(0);
    resumed.setPaused(false);
    resumed.advance(TICK_MS);
    legacy.advance(TICK_MS);
    expect(resumed.cellAt(cell.key)!.resonance).toBe(1);
    expect(maturePulseRemaining(legacy.cellAt(cell.key)!.things[0]!, legacy.ticks)).toBe(46);
    expect(legacy.cellAt(cell.key)!.things[0]!.decaysAt).toBeGreaterThan(legacy.ticks);
    legacy.advance(46 * TICK_MS);
    expect(legacy.cellAt(cell.key)!.resonance).toBe(1);
    legacy.advance(20 * TICK_MS);
    const afterPulse = Simulation.restore(legacy.snapshot());
    afterPulse.advance(TICK_MS);
    expect(afterPulse.cellAt(cell.key)!.resonance).toBe(0);

    untracked.advance(TICK_MS);
    const newForm = untracked.cellAt(cell.key)!.things[0]!;
    expect(newForm.readySinceTick).toBe(untracked.ticks);
    expect(maturePulseRemaining(newForm, untracked.ticks)).toBeGreaterThan(0);
  });

  it("draws energy and water from their richest neighbors without moving the rooted form", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const source = world.cellAt("21,20")!;
    const wet = neighbors(cell)
      .map((coordinate) => world.cellAt(coordinate)!)
      .find((candidate) => candidate.buildable && candidate !== source)!;
    cell.energy = 0.1;
    source.energy = 0.8;
    cell.hydration = 0.15;
    wet.hydration = 0.9;
    const form = readyForm(world, cell, { temperament: 0.1, metabolism: 1 });
    const baseline = Simulation.restore(world.snapshot());
    baseline.cellAt(cell.key)!.things[0]!.nextBehaviorTick = 2;
    world.advance(TICK_MS);
    baseline.advance(TICK_MS);

    const uptake = cell.energy - baseline.cellAt(cell.key)!.energy;
    expect(formBehaviorLabel(form.genome)).toBe("Rooted");
    expect(cell.things[0]).toBe(form);
    expect(uptake).toBeGreaterThan(0);
    expect(baseline.cellAt(source.key)!.energy - source.energy).toBeCloseTo(uptake);
    const waterUptake = cell.hydration - baseline.cellAt(cell.key)!.hydration;
    expect(waterUptake).toBeGreaterThan(0);
    expect(baseline.cellAt(wet.key)!.hydration - wet.hydration).toBeCloseTo(waterUptake);
    expect(source.hydration).toBeCloseTo(baseline.cellAt(source.key)!.hydration);
  });

  it("moves water from a neighboring pool into the rooted form's soil without draining the donor soil", () => {
    const world = new Simulation(undefined, false, 91_117);
    const site = world.cellAt("20,20")!;
    const donor = world.cellAt("21,20")!;
    for (const cell of [site, ...neighbors(site).map((coordinate) => world.cellAt(coordinate)!)]) {
      if (cell.buildable) cell.hydration = 0.2;
    }
    donor.surfaceWater = 0.18;
    const form = readyForm(world, site, { temperament: 0.1, metabolism: 1 });
    const reference = Simulation.restore(world.snapshot());
    reference.cellAt(site.key)!.things[0]!.nextBehaviorTick = 2;
    for (const map of [world, reference]) {
      fixWeather(map, { temperature: 26, sunlight: 0.5, vapor: 1 });
      map.advance(TICK_MS);
    }

    const untouched = reference.cellAt(donor.key)!;
    const moved = site.hydration - reference.cellAt(site.key)!.hydration;
    expect(moved).toBeGreaterThan(0.01);
    expect(untouched.surfaceWater - donor.surfaceWater).toBeCloseTo(moved, 8);
    expect(donor.hydration).toBe(untouched.hydration);
    expect(site.things).toContain(form);
  });

  it("forages in a richer hex with room and leaves a share in the previous hex", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    const target = world.cellAt("21,20")!;
    const full = neighbors(cell)
      .map((coordinate) => world.cellAt(coordinate)!)
      .find((candidate) => candidate.buildable && candidate !== target)!;
    cell.energy = 0.1;
    target.energy = 0.8;
    full.energy = 1;
    for (let index = 0; index < MAX_THINGS_PER_CELL; index += 1) world.seedCells([full.key]);
    const form = readyForm(world, cell, { temperament: 0.9, metabolism: 1, spread: 0.5, lift: 0 });
    const baseline = Simulation.restore(world.snapshot());
    baseline.cellAt(cell.key)!.things[0]!.nextBehaviorTick = 2;
    world.advance(TICK_MS);
    baseline.advance(TICK_MS);

    const eaten = baseline.cellAt(target.key)!.energy - target.energy;
    expect(formBehaviorLabel(form.genome)).toBe("Roaming");
    expect(cell.things).toHaveLength(0);
    expect(target.things[0]).toBe(form);
    expect(world.thingCount).toBe(baseline.thingCount);
    expect(eaten).toBeCloseTo(0.08);
    expect(form.lastMove).toMatchObject({ mode: "walk", distance: 1, cost: 0.022 });
    expect(cell.energy - baseline.cellAt(cell.key)!.energy).toBeCloseTo(
      eaten * form.genome.spread - form.lastMove!.cost,
    );
  });

  it.each([false, true])(
    "lets a roaming form seek water and drink from a pool when present (%s)",
    (hasPool) => {
      const world = new Simulation(undefined, false, 91_117);
      const cell = world.cellAt("20,20")!;
      const target = world.cellAt("21,20")!;
      for (const hex of world.cells.values()) {
        if (hex.buildable) hex.hydration = 0.2;
        hex.energy = 0.08;
      }
      target.hydration = 0.85;
      if (hasPool) target.surfaceWater = 0.1;
      const form = readyForm(world, cell, {
        temperament: 0.9,
        metabolism: 1,
        dormancy: 0.5,
        lift: 0,
      });
      const baseline = Simulation.restore(world.snapshot());
      baseline.cellAt(cell.key)!.things[0]!.nextBehaviorTick = 2;

      world.advance(TICK_MS);
      baseline.advance(TICK_MS);

      expect(target.things[0]).toBe(form);
      const untouched = baseline.cellAt(target.key)!;
      if (hasPool) {
        expect(target.surfaceWater).toBeLessThan(untouched.surfaceWater);
        expect(target.hydration).toBe(untouched.hydration);
      } else {
        expect(target.hydration).toBeLessThan(untouched.hydration);
      }
    },
  );

  it("draws a thirsty roamer to a pool even when the soil is equally dry", () => {
    for (const surfaceWater of [0, 0.15]) {
      const world = new Simulation(undefined, false, 91_117);
      const start = { ...world.cellAt("20,20")!, elevation: 0.65 };
      const target = { ...world.cellAt("21,20")!, elevation: 0.65, surfaceWater };
      world.cells.clear();
      for (const cell of [start, target]) {
        cell.energy = 0.1;
        cell.hydration = 0.18;
        world.cells.set(cell.key, cell);
      }
      const form = readyForm(world, start, {
        temperament: 0.9,
        metabolism: 1,
        dormancy: 0.5,
        lift: 0,
      });
      fixWeather(world, { sunlight: 0, vapor: 1 });

      world.advance(TICK_MS);

      expect((surfaceWater > 0 ? target : start).things[0]).toBe(form);
    }
  });

  it("lets strong flyers cross gaps in one move and charges more energy than walking", () => {
    const flyer = movementWorld(1);
    const walker = movementWorld(0.35);
    const shortRange = movementWorld(0.5);
    const onEvent = vi.fn();
    flyer.world.onEvent = onEvent;
    walker.world.onEvent = onEvent;
    for (const { world } of [flyer, walker, shortRange]) world.advance(TICK_MS);

    expect(flightRange(flyer.form.genome)).toBe(6);
    expect(flightRange(shortRange.form.genome)).toBe(2);
    expect(flyer.landing.things).toContain(flyer.form);
    expect(walker.step.things).toContain(walker.form);
    expect(shortRange.step.things).toContain(shortRange.form);
    expect(flyer.form.lastMove).toMatchObject({
      from: { column: flyer.start.column, row: flyer.start.row },
      tick: 1,
      mode: "flight",
      distance: 6,
    });
    expect(flyer.form.lastMove!.cost).toBeGreaterThan(walker.form.lastMove!.cost);
    expect(flyer.start.energy).toBeLessThan(walker.start.energy);
    expect(flyer.start.cachedEnergy).toBeCloseTo(0.08 * flyer.form.genome.spread, 6);
    expect(flyer.form.lastMove!.droppedEnergy).toBe(flyer.start.cachedEnergy);
    expect(walker.start.cachedEnergy).toBe(0);
    expect(onEvent.mock.calls).toEqual([
      ["landing", flyer.landing, undefined, flyer.form],
      ["cache-drop", flyer.start],
    ]);
  });

  it("keeps roaming forms in place when they cannot afford to leave", () => {
    const { world, start, step, form } = movementWorld(1, 0);
    step.energy = 0.08;
    world.advance(TICK_MS);
    expect(start.things).toContain(form);
    expect(form.lastMove).toBeUndefined();
  });

  it("finds individual roamers in the same hex and tracks a flyer after departure", () => {
    const { world, start, landing, form } = movementWorld(1);
    const peer: Thing = { ...form, id: "peer", phase: "waiting", waitedTicks: 0 };
    start.things.push(peer);
    expect(world.nextRoamingForm(start)).toEqual({ cell: start, form });
    expect(world.nextRoamingForm(start, form)).toEqual({ cell: start, form: peer });
    expect(world.nextRoamingForm(start, peer)).toEqual({ cell: start, form });

    world.advance(TICK_MS);
    expect(world.locateForm(form, start)).toBe(landing);
    expect(world.nextRoamingForm(start, peer)).toEqual({ cell: landing, form });
    expect(world.nextRoamingForm(landing, form)).toEqual({ cell: start, form: peer });

    world.clearCells([landing.key]);
    expect(world.locateForm(form, landing)).toBeUndefined();
  });

  it.each(["takeoff", "landing"] as const)("grounds a flyer in heavy rain at %s", (storm) => {
    const { world, start, landing, step, form } = movementWorld(1);
    vi.spyOn(world.weather, "advance").mockImplementation(() => undefined);
    const location = storm === "takeoff" ? start : landing;
    const patch = world.weather.patches.find(
      (candidate) => candidate === world.weather.at(location),
    )!;
    patch.rain = 0.015;
    world.advance(TICK_MS);

    expect(step.things).toContain(form);
    expect(form.lastMove?.mode).toBe("walk");
  });

  it("charges more to fly in light rain and avoids full landing hexes", () => {
    const dry = movementWorld(1);
    const rainy = movementWorld(1);
    const occupied = movementWorld(1);
    vi.spyOn(rainy.world.weather, "advance").mockImplementation(() => undefined);
    const patch = rainy.world.weather.patches.find(
      (candidate) => candidate === rainy.world.weather.at(rainy.landing),
    )!;
    patch.rain = 0.005;
    for (let index = 0; index < MAX_THINGS_PER_CELL; index += 1) {
      occupied.world.seedCells([occupied.landing.key]);
    }
    for (const { world } of [dry, rainy, occupied]) world.advance(TICK_MS);

    expect(rainy.form.lastMove?.mode).toBe("flight");
    expect(rainy.form.lastMove!.cost).toBeGreaterThan(dry.form.lastMove!.cost);
    expect(occupied.landing.things).toHaveLength(MAX_THINGS_PER_CELL);
    expect(occupied.step.things).toContain(occupied.form);
  });

  it("preserves a flight in saves, mutates lift in descendants, and replants the archived trait", () => {
    const world = new Simulation(undefined, false, 91_117);
    const start = world.cellAt("20,20")!;
    const landing = [...world.cells.values()].find(
      (cell) => cell.buildable && hexDistance(start, cell) === 5,
    )!;
    start.energy = 0.45;
    landing.energy = 1;
    const form = readyForm(world, start, { temperament: 0.9, lift: 0.96, spread: 0.1 });
    world.advance(TICK_MS);
    expect(form.lastMove?.mode).toBe("flight");

    const loaded = Simulation.restore(world.snapshot());
    const saved = loaded.cellAt(landing.key)!;
    expect(saved.things[0]?.lastMove).toEqual(form.lastMove);
    expect(loaded.collectCells([saved.key])).toBe(1);
    const childLift = saved.things[0]!.genome.lift!;
    expect(childLift).not.toBe(form.genome.lift);
    expect(Math.abs(childLift - form.genome.lift!)).toBeLessThanOrEqual(0.25);
    expect(loaded.seedCells([start.key], 1)).toBe(1);
    expect(loaded.cellAt(start.key)!.things[0]).toMatchObject({
      genome: form.genome,
      lastMove: undefined,
    });
  });

  it.each([
    { temperament: 0.35, chargeAt: 0, releaseAt: ENERGY_PHASE_TICKS, label: "Surge flux" },
    {
      temperament: 0.65,
      chargeAt: ENERGY_PHASE_TICKS,
      releaseAt: ENERGY_PHASE_TICKS * 2,
      label: "Lull flux",
    },
  ])(
    "charges and releases as $label across a save",
    ({ temperament, chargeAt, releaseAt, label }) => {
      const world = new Simulation(undefined, false, 91_117);
      const cell = world.cellAt("20,20")!;
      const target = world.cellAt("21,20")!;
      const other = neighbors(cell)
        .map((coordinate) => world.cellAt(coordinate)!)
        .find((candidate) => candidate.buildable && candidate !== target)!;
      cell.energy = 0.8;
      cell.hydration = 0.8;
      target.energy = 0.25;
      target.hydration = 0.22;
      other.energy = 0.05;
      world.ticks = chargeAt;
      const form = readyForm(world, cell, { temperament, hue: 350 });
      world.seedCells([target.key, other.key]);
      for (const [neighbor, hue] of [
        [target, 10],
        [other, 180],
      ] as const) {
        const previous = neighbor.things[0]!;
        neighbor.things[0] = { ...previous, phase: "growing", genome: { ...previous.genome, hue } };
      }
      world.advance(TICK_MS);
      expect(formBehaviorLabel(form.genome)).toBe(label);
      expect(cell.things[0]!.storedEnergy).toBeCloseTo(0.08);
      expect(cell.things[0]!.storedHydration).toBeCloseTo(0.032);

      world.ticks = releaseAt - 1;
      form.nextBehaviorTick = releaseAt;
      const loaded = Simulation.restore(world.snapshot());
      const baseline = Simulation.restore(world.snapshot());
      baseline.cellAt(cell.key)!.things[0]!.nextBehaviorTick = releaseAt + 1;
      loaded.advance(TICK_MS);
      baseline.advance(TICK_MS);

      expect(loaded.cellAt(cell.key)!.things[0]!.storedEnergy).toBe(0);
      expect(loaded.cellAt(cell.key)!.things[0]!.storedHydration).toBe(0);
      expect(
        loaded.cellAt(target.key)!.hydration - baseline.cellAt(target.key)!.hydration,
      ).toBeCloseTo(0.032);
      expect(loaded.cellAt(target.key)!.energy - baseline.cellAt(target.key)!.energy).toBeCloseTo(
        0.08,
      );
      expect(loaded.cellAt(other.key)!.energy).toBeCloseTo(baseline.cellAt(other.key)!.energy);
    },
  );

  it("shares a bounded amount of mature output with neighboring growers of similar hue", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const source = world.cellAt("20,20")!;
    const [match, other] = neighbors(source)
      .map((coordinate) => world.cellAt(coordinate)!)
      .filter(({ buildable }) => buildable);
    world.seedCells([source.key, match!.key, other!.key]);
    for (const [cell, hue, phase] of [
      [source, 355, "ready"],
      [match!, 5, "growing"],
      [other!, 180, "growing"],
    ] as const) {
      cell.energy = 0.12;
      const form = cell.things[0]!;
      cell.things[0] = { ...form, phase, genome: { ...form.genome, hue, spread: 0.12 } };
    }

    const [link] = world.energyLinksFrom(source);
    expect(world.energyLinksFrom(source)).toHaveLength(1);
    expect(link!.target.key).toBe(match!.key);
    expect(world.inspectInteractions(match!).receiving).toBe(1);
    const donor = source.things[0]!;
    source.things[0] = { ...donor, genome: { ...donor.genome, spread: 0.58 } };
    expect(world.energyLinksFrom(source)[0]!.amount).toBeGreaterThan(link!.amount);

    const otherForm = other!.things[0]!;
    other!.things[0] = { ...otherForm, genome: { ...otherForm.genome, hue: 5 } };
    const divided = world.energyLinksFrom(source);
    expect(divided).toHaveLength(2);
    expect(divided[0]!.amount).toBeCloseTo(divided[1]!.amount, 8);
    expect(divided[0]!.amount * 2).toBeLessThan(0.01 * donor.genome.metabolism);

    const unlinked = new Simulation(() => 0.5, false, 91_117);
    for (const cell of [source, match!, other!]) {
      const counterpart = unlinked.cellAt(cell.key)!;
      counterpart.energy = cell.energy;
      counterpart.things.push(structuredClone(cell.things[0]!));
    }
    const unlinkedSource = unlinked.cellAt(source.key)!;
    const unlinkedDonor = unlinkedSource.things[0]!;
    unlinkedSource.things[0] = { ...unlinkedDonor, genome: { ...unlinkedDonor.genome, hue: 180 } };
    world.advance(TICK_MS);
    unlinked.advance(TICK_MS);

    expect(match!.things[0]!.progressTicks).toBeGreaterThan(
      unlinked.cellAt(match!.key)!.things[0]!.progressTicks,
    );
    expect(source.energy).toBeLessThan(unlinkedSource.energy);
  });

  it("makes scarce growth energy depend on peer metabolism and not form order", () => {
    const highDemand = growthWithPeer(1.7);
    expect(highDemand.contested).toBe(true);
    expect(highDemand.focalProgress).toBeLessThan(growthWithPeer(0.45).focalProgress);
    expect(growthWithPeer(1.7, true)).toEqual(highDemand);
    expect(highDemand.energy).toBeGreaterThanOrEqual(0);
  });

  it("favors low dormancy in an energized basin and high dormancy on a lean ridge", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const habitat = [...world.cells.values()];
    const basin = habitat.find(({ terrain }) => terrain === "basin")!;
    const ridge = habitat.find(({ terrain }) => terrain === "ridge")!;
    for (const cell of [basin, ridge]) {
      cell.energy = cell.terrain === "basin" ? 0.8 : 0;
      world.seedCells([cell.key]);
      const form = cell.things.pop()!;
      for (const dormancy of [0.5, 1.7]) {
        cell.things.push({
          ...form,
          genome: { ...form.genome, dormancy },
          phase: "growing",
        });
      }
    }

    world.advance(TICK_MS);

    expect(basin.things[0]!.progressTicks).toBeGreaterThan(basin.things[1]!.progressTicks);
    expect(ridge.things[1]!.progressTicks).toBeGreaterThan(ridge.things[0]!.progressTicks);
  });

  it("uses water during growth and gives higher dormancy more drought tolerance", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cell = world.cellAt("20,20")!;
    cell.energy = 0.8;
    world.seedCells([cell.key]);
    world.seedCells([cell.key]);
    cell.things.forEach((form, index) => {
      cell.things[index] = {
        ...form,
        genome: { ...form.genome, dormancy: index === 0 ? 0.5 : 1.7 },
        phase: "growing",
      };
    });
    const wet = Simulation.restore(world.snapshot());
    const wetCell = wet.cellAt(cell.key)!;
    wetCell.hydration = 0.8;
    cell.hydration = 0.075;
    const withoutGrowers = Simulation.restore(world.snapshot());
    withoutGrowers.clearCells([cell.key]);

    for (const simulation of [world, wet, withoutGrowers]) simulation.advance(TICK_MS);

    const activeRelativeGrowth = cell.things[0]!.progressTicks / wetCell.things[0]!.progressTicks;
    const dormantRelativeGrowth = cell.things[1]!.progressTicks / wetCell.things[1]!.progressTicks;
    expect(activeRelativeGrowth).toBeLessThan(0.8);
    expect(dormantRelativeGrowth).toBeGreaterThan(activeRelativeGrowth);
    expect(cell.hydration).toBeLessThan(withoutGrowers.cellAt(cell.key)!.hydration);
  });

  it("lets growing forms use shallow pools and slows growth when they are flooded", () => {
    const world = new Simulation(undefined, false, 91_117);
    const site = world.cellAt("20,20")!;
    const form = readyForm(world, site, { dormancy: 0.4, metabolism: 1 });
    form.phase = "growing";
    site.energy = 0.7;
    site.hydration = 0.12;
    const snapshot = world.snapshot();
    const run = (depth: number, growing = true) => {
      const trial = Simulation.restore(snapshot);
      const cell = trial.cellAt(site.key)!;
      cell.surfaceWater = depth;
      if (!growing) cell.things.length = 0;
      fixWeather(trial, { temperature: 26, sunlight: 0.5, vapor: 1 });
      trial.advance(TICK_MS);
      return { cell, waterlogged: trial.inspectInteractions(cell).waterlogged };
    };

    const dry = run(0);
    const shallow = run(0.022);
    const bare = run(0.022, false);
    const deep = run(0.18);
    expect(shallow.cell.things[0]!.progressTicks).toBeGreaterThan(
      dry.cell.things[0]!.progressTicks,
    );
    expect(deep.cell.things[0]!.progressTicks).toBeLessThan(shallow.cell.things[0]!.progressTicks);
    expect(shallow.cell.hydration).toBe(bare.cell.hydration);
    expect(bare.cell.surfaceWater - shallow.cell.surfaceWater).toBeCloseTo(0.0025, 8);
    expect(shallow.waterlogged).toBe(false);
    expect(deep.waterlogged).toBe(true);
  });

  it("archives the harvested form, replants it in both habitats, and adapts descendants", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const [origin] = buildableCells(world, 1);
    const habitat = [...world.cells.values()];
    const basin = habitat.find((cell) => cell.terrain === "basin" && cell !== origin)!;
    const ridge = habitat.find((cell) => cell.terrain === "ridge" && cell !== origin)!;
    world.seedCells([origin!.key]);
    const original = origin!.things[0]!;
    original.phase = "ready";
    world.collectCells([origin!.key]);
    const specimen = world.specimens[0]!;

    expect(specimen.origin).toEqual({ column: origin!.column, row: origin!.row });
    expect(specimen.terrain).toBe(origin!.terrain);
    expect(specimen.form).toEqual(original);
    expect(world.seedCells([basin.key, ridge.key, "2,2"], specimen.number)).toBe(2);
    const basinForm = basin.things[0]!;
    const ridgeForm = ridge.things[0]!;
    expect(basinForm.genome).toEqual(ridgeForm.genome);
    expect(basinForm.shape).toEqual(original.shape);
    expect(basinForm.id).not.toEqual(ridgeForm.id);
    expect(basinForm.phase).toBe("waiting");

    basinForm.phase = ridgeForm.phase = "ready";
    world.collectCells([basin.key, ridge.key]);
    expect(basin.things[0]!.genome.dormancy).toBeLessThan(original.genome.dormancy);
    expect(ridge.things[0]!.genome.dormancy).toBeGreaterThan(original.genome.dormancy);
    expect(world.specimens.map(({ number }) => number)).toEqual([3, 2, 1]);
  });

  it("carries a donor's dormancy to the colony founded on a later step", () => {
    const world = new Simulation(() => 0, false, 91_117);
    const start = world.cellAt({ column: 20, row: 20 })!;
    const donor = world.cellAt({ column: 21, row: 20 })!;
    const target = world.cellAt({ column: 22, row: 20 })!;
    world.cells.clear();
    for (const cell of [start, donor, target]) {
      expect(cell.buildable).toBe(true);
      cell.energy = 0.4;
      world.cells.set(cell.key, cell);
    }
    world.seedCells([donor.key]);
    const mote: Mote = {
      id: "test-mote",
      hue: 180,
      payload: 1,
      moveEvery: 1,
      lifespan: 30,
      age: 8,
      direction: 0,
      moveTimer: 0,
      key: start.key,
      previousKey: start.key,
    };
    world.motes.push(mote);
    const onEvent = vi.fn();
    world.onEvent = onEvent;

    world.advance(TICK_MS);
    expect(mote.key).toBe(donor.key);
    expect(mote.carriedDormancy).toBe(donor.things[0]!.genome.dormancy);
    expect(onEvent.mock.calls).toEqual([
      ["mote-trait", donor],
      ["mote-feed", donor],
    ]);

    world.advance(TICK_MS);
    expect(world.motes).toHaveLength(0);
    expect(target.things[0]!.genome.dormancy).toBe(mote.carriedDormancy);
    expect(onEvent.mock.calls).toEqual([
      ["mote-trait", donor],
      ["mote-feed", donor],
      ["mote-settle", target],
    ]);
  });

  it("uses carried dormancy when a mote settles dry ground", () => {
    for (const carriedDormancy of [0.4, 1.8]) {
      const world = new Simulation(() => 0.014, false, 91_117);
      const start = world.cellAt("20,20")!;
      const target = world.cellAt("21,20")!;
      world.cells.clear();
      for (const cell of [start, target]) {
        cell.energy = 0.35;
        cell.hydration = 0.16;
        world.cells.set(cell.key, cell);
      }
      fixWeather(world, { sunlight: 0, vapor: 1 });
      world.motes.push({
        id: "settling-mote",
        hue: 180,
        payload: 1,
        moveEvery: 1,
        lifespan: 30,
        age: 8,
        direction: 0,
        moveTimer: 0,
        key: start.key,
        previousKey: start.key,
        carriedDormancy,
      });

      world.advance(TICK_MS);

      expect(target.things).toHaveLength(carriedDormancy > 1 ? 1 : 0);
    }
  });

  it("steers motes toward a matching hue and boosts the closest grower", () => {
    const world = new Simulation(() => 0.5, false, 91_117);
    const start = world.cellAt("20,20")!;
    const [matching, rival] = neighbors(start).map((coordinate) => world.cellAt(coordinate)!);
    world.cells.clear();
    for (const cell of [start, matching!, rival!]) {
      cell.energy = 0.4;
      world.cells.set(cell.key, cell);
    }
    world.seedCells([matching!.key, rival!.key]);
    const form = matching!.things[0]!;
    const dull = {
      ...form,
      phase: "growing" as const,
      genome: { ...form.genome, hue: 180, dormancy: 0.6 },
    };
    const matched = {
      ...dull,
      id: "matching-form",
      genome: { ...dull.genome, hue: 358, dormancy: 1.2 },
    };
    matching!.things.splice(0, 1, dull, matched);
    rival!.things[0] = { ...rival!.things[0]!, genome: { ...dull.genome } };
    world.motes.push({
      id: "matching-mote",
      hue: 2,
      payload: 1,
      moveEvery: 1,
      lifespan: 30,
      age: 0,
      direction: 1,
      moveTimer: 0,
      key: start.key,
      previousKey: start.key,
    });

    world.advance(TICK_MS);

    expect(world.motes[0]!.key).toBe(matching!.key);
    expect(world.motes[0]!.carriedDormancy).toBe(matched.genome.dormancy);
    expect(matched.progressTicks).toBeGreaterThan(dull.progressTicks);
  });

  it("changes source output, release speed, and the phase countdown at the cycle boundary", () => {
    const surge = new Simulation(undefined, true, 91_117);
    const lull = Simulation.restore(surge.snapshot());
    const source = [...surge.cells.values()].find(({ generator }) => generator !== null)!;
    const lullSource = lull.cellAt(source.key)!;
    lull.ticks = ENERGY_PHASE_TICKS - 1;

    surge.advance(TICK_MS);
    lull.advance(TICK_MS);

    expect(surge.energyPhase).toBe("surge");
    expect(lull.energyPhase).toBe("lull");
    expect(lull.energyPhaseRemaining).toBe(ENERGY_PHASE_TICKS * TICK_MS);
    expect(surge.sourceRate).toBeGreaterThan(lull.sourceRate);
    expect(source.generator!.progressTicks).toBeGreaterThan(lullSource.generator!.progressTicks);
    expect(source.energy).toBeGreaterThan(lullSource.energy);
  });

  it("saves collected specimens and carried traits, and opens older worlds without them", () => {
    const world = new Simulation(undefined, false, 91_117);
    const [cell] = buildableCells(world, 1);
    world.seedCells([cell!.key]);
    cell!.things[0]!.phase = "ready";
    world.collectCells([cell!.key]);
    const snapshot = world.snapshot();

    expect(Simulation.restore(snapshot).snapshot()).toEqual(snapshot);
    expect(snapshot.specimens).toHaveLength(1);
    expect(snapshot.motes[0]!.carriedDormancy).toBe(snapshot.specimens![0]!.form.genome.dormancy);

    const legacy = { ...snapshot };
    delete legacy.specimens;
    delete legacy.motes[0]!.carriedDormancy;
    const upgraded = Simulation.restore(legacy);
    expect(upgraded.samples).toBe(1);
    expect(upgraded.specimens).toHaveLength(0);
    expect(upgraded.motes[0]?.carriedDormancy).toBeUndefined();
  });
});

describe("specimen lineages", () => {
  it("compares living descendants by habitat and retains their lineage through saves", () => {
    const world = new Simulation(undefined, false, 91_117);
    const cells = [...world.cells.values()];
    const basin = cells.find(({ terrain }) => terrain === "basin")!;
    const secondBasin = cells.find(
      (cell) => cell.terrain === "basin" && hexDistance(cell, basin) > 2,
    )!;
    const ridge = cells.find((cell) => cell.terrain === "ridge" && hexDistance(cell, basin) > 2)!;
    const field = cells.find(
      (cell) =>
        cell.terrain === "field" && hexDistance(cell, basin) > 2 && hexDistance(cell, ridge) > 2,
    )!;
    world.seedCells([basin.key, secondBasin.key]);
    basin.things[0]!.phase = "ready";
    world.collectCells([basin.key]);

    const founder = world.specimens[0]!;
    world.seedCells([secondBasin.key, ridge.key], founder.number);
    ridge.things[0]!.phase = "ready";
    world.collectCells([ridge.key]);
    const relative = world.specimens[0]!;
    expect(relative.form.lineageNumber).toBe(founder.number);
    world.seedCells([field.key], relative.number);
    expect(field.things[0]?.lineageNumber).toBe(founder.number);

    const restored = Simulation.restore(world.snapshot());
    const comparison = restored.lineageHabitats(founder.number);
    expect(comparison).toEqual(world.lineageHabitats(founder.number));
    const basinReport = comparison.find(({ terrain }) => terrain === "basin")!;
    const ridgeReport = comparison.find(({ terrain }) => terrain === "ridge")!;
    const fieldReport = comparison.find(({ terrain }) => terrain === "field")!;
    const familyInBasins = cells
      .filter(({ terrain }) => terrain === "basin")
      .flatMap(({ things }) => things)
      .filter(({ lineageNumber }) => lineageNumber === founder.number);
    expect(basinReport.forms).toBe(familyInBasins.length);
    expect(basinReport.meanDormancy).toBeCloseTo(
      familyInBasins.reduce((sum, thing) => sum + thing.genome.dormancy, 0) / familyInBasins.length,
    );
    expect(basinReport.example).toEqual({ column: basin.column, row: basin.row });
    expect(ridgeReport.highestGeneration).toBeGreaterThan(founder.form.generation);
    expect(fieldReport.forms).toBeGreaterThan(0);
    expect(
      restored.lineageHabitats(999).every(({ forms, example }) => forms === 0 && example === null),
    ).toBe(true);
  });
});

function preferenceHabitat(temperament: number, broad: boolean, lift = 0) {
  const world = new Simulation(undefined, false, 91_117);
  const home = world.cellAt("20,20")!;
  const [rich, wet] = neighbors(home)
    .map((c) => world.cellAt(c)!)
    .filter((c) => c.buildable);
  for (const cell of world.cells.values()) {
    if (!cell.buildable) continue;
    cell.energy = 0.12;
    cell.hydration = 0.15;
  }
  const form = readyForm(world, home, {
    temperament,
    lift,
    spread: 0.2,
    metabolism: 1,
    dormancy: 1,
    growthRate: 1,
  });
  home.things[0] = {
    ...form,
    shape: form.shape.map(() => (broad ? { x: 0.32, y: 0.34 } : { x: -0.08, y: 0.04 })),
  };
  fixWeather(world, {});
  return { world, home, rich: rich!, wet: wet!, form: home.things[0] };
}

describe("inherited resource preferences", () => {
  it("trades energy uptake for water uptake as a canopy narrows", () => {
    const [fan, root] = [preferenceHabitat(0.1, true), preferenceHabitat(0.1, false)];
    for (const { world, rich, wet } of [fan, root]) {
      rich.energy = 0.95;
      wet.hydration = 0.95;
      world.advance(TICK_MS);
    }
    expect(fan.home.energy).toBeGreaterThan(root.home.energy);
    expect(root.home.hydration).toBeGreaterThan(fan.home.hydration);
    expect(root.rich.energy - fan.rich.energy).toBeCloseTo(fan.home.energy - root.home.energy);
    expect(fan.wet.hydration - root.wet.hydration).toBeCloseTo(
      root.home.hydration - fan.home.hydration,
    );
  });

  it("trades energy capacity for water capacity with rounded petals", () => {
    const cup = preferenceHabitat(0.35, true);
    const star = preferenceHabitat(0.35, false);
    for (const { world, home, form } of [cup, star]) {
      home.energy = home.hydration = 0.9;
      for (let i = 0; i < 7; i++) {
        form.nextBehaviorTick = world.ticks + 1;
        world.advance(TICK_MS);
      }
    }
    expect(cup.form.storedEnergy).toBeLessThan(star.form.storedEnergy!);
    expect(cup.form.storedHydration).toBeGreaterThan(star.form.storedHydration!);
  });

  it("routes equal reserves to dry soil or low energy after restore", () => {
    for (const cups of [true, false]) {
      const { world, home, rich, wet, form } = preferenceHabitat(0.65, cups);
      for (const cell of [home, ...neighbors(home).map((c) => world.cellAt(c)!)]) {
        if (cell.buildable) cell.energy = cell.hydration = 0.85;
      }
      rich.hydration = wet.energy = 0.06;
      form.storedEnergy = form.storedHydration = 0.09;
      const replay = Simulation.restore(world.snapshot());
      fixWeather(replay, {});
      for (const run of [world, replay]) {
        run.advance(TICK_MS);
        expect(run.cellAt(home.key)!.things[0]!.storedEnergy).toBe(0);
        expect(run.cellAt(rich.key)!.hydration > 0.12).toBe(cups);
        expect(run.cellAt(wet.key)!.energy > 0.12).toBe(!cups);
      }
    }
  });

  it.each([0, 0.85])("selects fruit or moist soil with the same lift (%s)", (lift) => {
    for (const clubs of [true, false]) {
      const { world, rich, wet, form } = preferenceHabitat(0.9, clubs, lift);
      rich.items = { fruit: { energy: 0.05, hydration: 0.03, expiresAt: 100 } };
      wet.hydration = 0.85;
      world.advance(TICK_MS);
      expect((clubs ? rich : wet).things).toContain(form);
      expect(Boolean(rich.items?.fruit)).toBe(!clubs);
    }
  });
});

describe("mature neighbors", () => {
  it("exchanges equal amounts of water and energy only between complementary forms", () => {
    const { world, home, rich, form } = preferenceHabitat(0.65, false);
    home.energy = rich.hydration = 0.7;
    const partner = readyForm(world, rich, { ...form.genome });
    partner.nextBehaviorTick = 12;
    rich.things[0] = { ...partner, shape: partner.shape.map(() => ({ x: 0.33, y: 0.33 })) };
    expect(world.partnersFor(home, form).trade?.site).toBe(rich);
    expect(world.partnersFor(rich, rich.things[0]).trade?.site).toBe(home);
    const control = Simulation.restore(world.snapshot());
    fixWeather(control, {});
    const other = control.cellAt(rich.key)!;
    other.things[0] = { ...other.things[0]!, shape: form.shape };
    expect(control.partnersFor(control.cellAt(home.key)!, form).trade).toBeUndefined();
    const event = vi.fn();
    world.onEvent = event;
    world.advance(TICK_MS);
    control.advance(TICK_MS);
    expect(event).toHaveBeenCalledWith("exchange", home, rich);
    expect(control.cellAt(home.key)!.energy - home.energy).toBeCloseTo(0.04);
    expect(home.hydration - control.cellAt(home.key)!.hydration).toBeCloseTo(0.04);
    expect(rich.energy - other.energy).toBeCloseTo(0.04);
    expect(other.hydration - rich.hydration).toBeCloseTo(0.04);
    home.energy = rich.energy;
    expect(world.partnersFor(home, form).trade).toBeUndefined();
  });

  it("chooses the closest distinct mature hue across the color wheel and skips clones", () => {
    const { world, home, rich, wet, form } = preferenceHabitat(0.45, false);
    const seed = { ...form, genome: { ...form.genome, hue: 355 } };
    home.things[0] = seed;
    readyForm(world, rich, { hue: 355 });
    readyForm(world, wet, { hue: 67 });
    expect(world.partnersFor(home, seed).pollen).toBeUndefined();
    wet.things.length = rich.things.length = 0;
    readyForm(world, wet, { hue: 32 });
    const donor = readyForm(world, rich, { hue: 4 });
    expect(world.partnersFor(home, seed).pollen?.donor).toBe(donor);
    donor.phase = "growing";
    expect(world.partnersFor(home, seed).pollen?.site).toBe(wet);
  });

  it("mixes parental traits on spread and preserves the hybrid on restore and planting", () => {
    const world = new Simulation(undefined, false, 91_118);
    fixWeather(world, {});
    const home = world.cellAt("20,20")!,
      site = world.cellAt("21,20")!;
    const seed = readyForm(world, home, {
      hue: 350,
      temperament: 0.1,
      spread: 0.58,
      metabolism: 0.5,
      lift: 0,
    });
    home.things[0] = {
      ...seed,
      lineageNumber: 8,
      maturePulseAt: 1,
      nextBehaviorTick: 20,
      shape: seed.shape.map(() => ({ x: -0.32, y: 0.1 })),
    };
    const donor = readyForm(world, site, { hue: 10, temperament: 0.9, metabolism: 1.55, lift: 1 });
    site.things[0] = {
      ...donor,
      nextBehaviorTick: 20,
      shape: donor.shape.map(() => ({ x: 0.32, y: 0.1 })),
    };
    const event = vi.fn();
    world.onEvent = event;
    const replay = Simulation.restore(world.snapshot());
    fixWeather(replay, {});
    world.advance(TICK_MS);
    replay.advance(TICK_MS);
    const target = neighbors(home)
      .map((c) => world.cellAt(c)!)
      .find((c) => c !== site && c.things.length)!;
    expect(target).toBeDefined();
    const child = target.things[0]!;
    expect(event).toHaveBeenCalledWith("pollen", site, target, child);
    expect(child).toMatchObject({ lineageNumber: 8, generation: 2, pollenHue: 10 });
    expect(child.genome.metabolism).toBeGreaterThan(1.4);
    expect(child.genome.lift).toBeGreaterThanOrEqual(0.75);
    expect(Math.min(child.genome.hue, 360 - child.genome.hue)).toBeLessThanOrEqual(27);
    expect(child.shape.some((p) => p.x > 0.25)).toBe(true);
    expect(child.shape.some((p) => p.x < -0.25)).toBe(true);
    expect(replay.cellAt(target.key)!.things[0]).toEqual(child);
    const restored = Simulation.restore(world.snapshot());
    restored.cellAt(target.key)!.things[0]!.phase = "ready";
    restored.collectCells([target.key]);
    expect(restored.cellAt(target.key)!.things[0]!.pollenHue).toBeUndefined();
    restored.seedCells([home.key], 1);
    expect(restored.cellAt(home.key)!.things.at(-1)).toMatchObject({
      genome: child.genome,
      pollenHue: 10,
    });
  });
});

describe("specimen placement", () => {
  it("combines trade and pollen prospects on open sites without changing the world", () => {
    const { world, home, rich, form } = preferenceHabitat(0.5, false);
    home.things.length = 0;
    const sample = { ...form, genome: { ...form.genome, hue: 350 } };
    const partner = readyForm(world, rich, { ...sample.genome, hue: 10 });
    rich.things[0] = { ...partner, shape: partner.shape.map(() => ({ x: 0.31, y: 0.31 })) };
    const snapshot = world.snapshot();
    const sites = world.plantingMatches(sample);
    expect(sites.get(home.index)?.pollen?.site).toBe(rich);
    expect(sites.get(home.index)?.trade).toBe(rich);
    expect(sites.has(rich.index)).toBe(false);
    expect(
      [...sites.values()].every(
        ({ site }) => site.buildable && !site.things.length && hexDistance(site, rich) === 1,
      ),
    ).toBe(true);
    expect(world.snapshot()).toEqual(snapshot);
    world.seedCells([home.key]);
    expect(world.plantingMatches(sample).has(home.index)).toBe(false);
  });

  it("distinguishes single matches and excludes clones and immature neighbors", () => {
    const { world, home, rich, form } = preferenceHabitat(0.5, false);
    const sample = { ...form, genome: { ...form.genome, hue: 0 } };
    home.things[0] = sample;
    expect(world.plantingMatches(sample).size).toBe(0);
    home.things[0] = { ...sample, genome: { ...sample.genome, hue: 40 } };
    const pollen = world.plantingMatches(sample).get(rich.index);
    expect(pollen?.pollen?.site).toBe(home);
    expect(pollen?.trade).toBeUndefined();
    home.things[0] = {
      ...sample,
      shape: sample.shape.map(() => ({ x: 0.32, y: 0.34 })),
      genome: { ...sample.genome, hue: 180 },
    };
    const trade = world.plantingMatches(sample).get(rich.index);
    expect(trade?.trade).toBe(home);
    expect(trade?.pollen).toBeUndefined();
    home.things[0].phase = "growing";
    expect(world.plantingMatches(sample).size).toBe(0);
  });
});

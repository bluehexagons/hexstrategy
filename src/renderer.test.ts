import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardRenderer, calculateHexSize, isPointInHex } from "./renderer";
import { Simulation } from "./simulation";

function cameraFixture() {
  const bounds = { width: 320, height: 640 };
  const setTransform = vi.fn();
  const canvas = {
    getBoundingClientRect: () => bounds,
    getContext: () => ({ setTransform }),
  };
  const display = { devicePixelRatio: 3, matchMedia: () => ({ matches: true }) };
  const layers: EventTarget[] = [];
  vi.stubGlobal("document", {
    createElement: () => {
      const layer = Object.assign(new EventTarget(), canvas);
      layers.push(layer);
      return layer;
    },
  });
  vi.stubGlobal("window", display);
  const world = new Simulation(undefined, false, 118);
  const redraw = vi.fn();
  const board = document.createElement("canvas");
  const renderer = new BoardRenderer(board, redraw);
  renderer.resize(world);
  return { bounds, display, renderer, setTransform, world, layers, board, redraw };
}

afterEach(() => vi.unstubAllGlobals());

describe("isPointInHex", () => {
  const center = { x: 100, y: 100 };

  it("accepts the center and points inside the six edges", () => {
    expect(isPointInHex(center, center, 40)).toBe(true);
    expect(isPointInHex({ x: 130, y: 100 }, center, 40)).toBe(true);
    expect(isPointInHex({ x: 100, y: 135 }, center, 40)).toBe(true);
  });

  it("rejects points outside corner and edge boundaries", () => {
    expect(isPointInHex({ x: 136, y: 100 }, center, 40)).toBe(false);
    expect(isPointInHex({ x: 128, y: 125 }, center, 40)).toBe(false);
    expect(isPointInHex({ x: 100, y: 141 }, center, 40)).toBe(false);
  });
});

describe("calculateHexSize", () => {
  it("keeps camera scale positive in collapsed containers", () => {
    expect(calculateHexSize(0, 0, 28, 24)).toBe(1);
  });

  it("fits the restored 16 by 16 board into a desktop viewport", () => {
    expect(calculateHexSize(900, 540, 28.6, 24.5)).toBeCloseTo(19.4, 1);
  });
});

describe("camera", () => {
  it("weights rain by the area a shower occupies around the camera", () => {
    const { renderer, world } = cameraFixture();
    for (const patch of world.weather.patches) patch.rain = 0;
    const center = { column: 49, row: 33 };
    world.weather.at(center).rain = 0.012;
    renderer.centerOn(center);
    const partial = renderer.rainAtCamera(world);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(0.012);
    renderer.zoomAt(12, { x: 160, y: 320 });
    expect(renderer.rainAtCamera(world)).toBeCloseTo(0.012, 6);
    renderer.centerOn({ column: 60, row: 33 });
    expect(renderer.rainAtCamera(world)).toBe(0);
  });

  it("tracks local habitat, water and weather under the camera", () => {
    const { renderer, world } = cameraFixture();
    renderer.zoomAt(30, { x: 160, y: 320 });
    const find = (terrain: string) =>
      [...world.cells.values()].find(
        (c) => c.terrain === terrain && c.column > 10 && c.column < 80 && c.row > 10 && c.row < 50,
      )!;
    const field = find("field");
    const ridge = find("ridge");
    for (const patch of world.weather.patches)
      Object.assign(patch, { rain: 0, cover: 0, sunlight: 1 });
    renderer.centerOn(field);
    const dry = renderer.soundscape(world);
    expect(dry.field).toBeGreaterThan(0.4);
    field.surfaceWater = 0.08;
    expect(renderer.soundscape(world).water).toBeGreaterThan(dry.water);
    renderer.centerOn(ridge);
    const exposed = renderer.soundscape(world);
    expect(exposed.wind).toBeGreaterThan(dry.wind);
    expect(exposed.field).toBeLessThan(dry.field);
    Object.assign(world.weather.at(ridge), { rain: 0.02, cover: 1, sunlight: 0 });
    const wet = renderer.soundscape(world);
    expect(wet.rain).toBeGreaterThan(0);
    expect(wet.wind).toBeGreaterThan(exposed.wind);
  });

  it("preserves the targeted hex and close-up scale through camera restore", () => {
    const { renderer, world } = cameraFixture();
    const point = { x: 140, y: 300 };
    const target = renderer.cellAtPoint(world, point.x, point.y);
    renderer.zoomAt(12, point);
    expect(renderer.cellAtPoint(world, point.x, point.y)).toBe(target);
    const saved = renderer.position;
    renderer.resetCamera();
    renderer.restorePosition(saved);
    expect(renderer.camera.hexSize).toBeGreaterThan(120);
    expect(renderer.cellAtPoint(world, point.x, point.y)).toBe(target);
  });

  it("keeps the canvas at the same size until the viewport or pixel ratio changes", () => {
    const { display, renderer, setTransform, world } = cameraFixture();

    expect(renderer.resize(world)).toBe(false);
    expect(setTransform).toHaveBeenCalledTimes(1);

    display.devicePixelRatio = 1;
    expect(renderer.resize(world)).toBe(true);
    expect(setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 0, 0);
  });

  it("requests a fresh frame and restores scaling after each layer recovers while paused", () => {
    const { renderer, world, layers, setTransform, redraw } = cameraFixture();
    world.setPaused(true);
    renderer.panBy(30, -40);
    renderer.zoomAt(1.5, { x: 70, y: 100 });
    const position = renderer.position;
    for (const layer of layers) {
      layer.dispatchEvent(new Event("contextlost"));
      layer.dispatchEvent(new Event("contextrestored"));
      expect(setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
    }
    expect(redraw).toHaveBeenCalledTimes(layers.length);
    expect(setTransform).toHaveBeenCalledTimes(1 + layers.length);
    expect(renderer.position).toEqual(position);
    expect(world.paused).toBe(true);
    expect(world.ticks).toBe(0);
  });

  it("does not clear the board while any required layer is unavailable", () => {
    const { renderer, world, board, layers } = cameraFixture();
    for (const layer of layers) layer.dispatchEvent(new Event("contextlost"));
    board.dispatchEvent(new Event("contextrestored"));
    // The camera fixture deliberately has no drawing methods.
    expect(() => renderer.draw(world, null, 100)).not.toThrow();
  });

  it("limits backing memory on large displays without moving the camera", () => {
    const { bounds, renderer, board, world } = cameraFixture();
    const { center } = renderer.position;
    bounds.width = 7680;
    bounds.height = 4320;
    renderer.resize(world);
    expect(board.width * board.height).toBeLessThan(4_205_000);
    expect(board.width).toBeLessThan(4096);
    expect(renderer.position.center.x).toBeCloseTo(center.x);
    expect(renderer.position.center.y).toBeCloseTo(center.y);
    expect(renderer.cellAtCenter(world)).toBe(renderer.cellAtPoint(world, 3840, 2160));
  });

  it("keeps the camera center and touch target size when the viewport rotates", () => {
    const { bounds, renderer, world } = cameraFixture();
    renderer.panBy(82, -91);
    const { center } = renderer.position;
    const { hexSize } = renderer.camera;

    bounds.width = 640;
    bounds.height = 320;
    renderer.resize(world);

    expect(renderer.position.center.x).toBeCloseTo(center.x);
    expect(renderer.position.center.y).toBeCloseTo(center.y);
    expect(renderer.camera.hexSize).toBe(hexSize);
  });

  it("keeps the map reachable when panning or restoring a camera beyond either edge", () => {
    const { bounds, renderer, world } = cameraFixture();
    const centerCell = () => renderer.cellAtPoint(world, bounds.width / 2, bounds.height / 2);

    renderer.panBy(100_000, 100_000);
    expect(centerCell()?.key).toBe("0,0");
    renderer.restorePosition({ zoom: 4, center: { x: 100_000, y: 100_000 } });
    expect(centerCell()?.key).toBe(`${world.columns - 1},${world.rows - 1}`);

    renderer.panBy(0, 100_000);
    expect(renderer.cellAtCenter(world).key).toBe(`${world.columns - 1},0`);
  });
});

describe("board feedback", () => {
  it("reports zoom and visible event positions, including a transfer arriving from outside", () => {
    const { renderer } = cameraFixture();
    const center = { column: 48, row: 32 };
    const adjacent = { column: 49, row: 32 };
    const point = { x: 160, y: 320 };
    renderer.zoomAt(0.01, point);
    expect(renderer.camera.zoomFraction).toBe(0);
    renderer.centerOn(center);
    expect(renderer.showEvent("landing", center, 0)).toBeUndefined();
    expect(renderer.showEvent("mature", adjacent, 0)?.x).toBeGreaterThan(0);
    renderer.zoomAt(100, point);
    expect(renderer.camera.zoomFraction).toBe(1);
    expect(renderer.showEvent("landing", center, 0)?.delayMs).toBe(180);
    expect(renderer.showEvent("splash", center, 0)?.delayMs).toBe(180);
    expect(renderer.showEvent("mature", center, 0)?.delayMs).toBe(0);
    const outside = { column: 50, row: 32 };
    expect(renderer.showEvent("mature", outside, 0)).toBeUndefined();
    const arrival = renderer.showEvent("water-flow", outside, 0, adjacent);
    expect(arrival?.x).toBeGreaterThan(0);
    expect(arrival?.y).toBeCloseTo(0);
  });

  it("clears selection and action effects when switching worlds", () => {
    const { renderer } = cameraFixture();
    const cell = { column: 48, row: 32 };
    renderer.highlightSelection("48,32", 100);
    expect(renderer.effectsNeedRedraw(120, false)).toBe(true);
    renderer.showEvent("pulse", cell, 120);
    renderer.clearEvents();
    expect(renderer.hasPendingEffects).toBe(false);
  });

  it("keeps reduced-motion marks static until they expire", () => {
    const { renderer } = cameraFixture();
    renderer.showEvent("seed", { column: 48, row: 32 }, 100);
    expect(renderer.effectsNeedRedraw(200, false)).toBe(true);
    expect(renderer.effectsNeedRedraw(200, true)).toBe(false);
    expect(renderer.effectsNeedRedraw(1000, true)).toBe(true);
  });
});

describe("canvas allocation", () => {
  it("shrinks the long side before rotating and skips writes at the same resolution", () => {
    const { bounds, board, renderer, world, display } = cameraFixture();
    display.devicePixelRatio = 1;
    bounds.width = 1050;
    bounds.height = 3600;
    renderer.resize(world);
    const areas: number[] = [];
    for (const axis of ["width", "height"] as const) {
      let value = board[axis];
      Object.defineProperty(board, axis, {
        get: () => value,
        set: (next: number) => {
          value = next;
          areas.push(board.width * board.height);
        },
      });
    }
    bounds.width = 3600;
    bounds.height = 1050;
    renderer.resize(world);
    bounds.width = 1050;
    bounds.height = 3600;
    renderer.resize(world);
    bounds.width += 0.1;
    renderer.resize(world);
    expect(areas).toHaveLength(4);
    expect(Math.max(...areas)).toBe(3600 * 1050);
  });

  it("suspends pending animation requests until the board can draw again", () => {
    const { renderer, board, redraw } = cameraFixture();
    renderer.highlightSelection("20,20", 0);
    board.dispatchEvent(new Event("contextlost"));
    expect(renderer.hasPendingEffects).toBe(false);
    board.dispatchEvent(new Event("contextrestored"));
    expect(redraw).toHaveBeenCalledOnce();
    expect(renderer.hasPendingEffects).toBe(true);
  });
});

describe("drag selection", () => {
  it.each([0.1, 1, 2])("keeps sparse drags continuous at zoom factor %s", (factor) => {
    const { renderer, world } = cameraFixture();
    renderer.zoomAt(factor, { x: 160, y: 320 });
    renderer.centerOn({ column: 48, row: 32 });
    const start = { x: 10, y: 320 };
    const end = { x: 310, y: 320 };
    const cells = [
      renderer.cellAtPoint(world, start.x, start.y)!,
      ...renderer.cellsAlongDrag(world, start, end),
    ];
    const keys = [...new Set(cells.map((cell) => cell.key))];
    expect(keys.length).toBeGreaterThan(2);
    expect(keys.length).toBe(
      1 + renderer.cellAtPoint(world, end.x, end.y)!.column - cells[0]!.column,
    );
    const reverse = [
      renderer.cellAtPoint(world, end.x, end.y)!,
      ...renderer.cellsAlongDrag(world, end, start),
    ];
    expect([...new Set(reverse.map((cell) => cell.key))]).toEqual(keys.toReversed());
  });
});

describe("overlay ground cache", () => {
  it("repaints only changed hydration hexes across ticks and rebuilds after context recovery", () => {
    const bounds = { width: 220, height: 180 };
    const fillCounts = new Map<EventTarget, number>();
    const drawImageCounts = new Map<EventTarget, number>();
    const layers: EventTarget[] = [];
    const makeContext = (owner: EventTarget) => ({
      setTransform: vi.fn(),
      resetTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      closePath: vi.fn(),
      ellipse: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      fill: vi.fn(() => {
        fillCounts.set(owner, (fillCounts.get(owner) ?? 0) + 1);
      }),
      drawImage: vi.fn(() => {
        drawImageCounts.set(owner, (drawImageCounts.get(owner) ?? 0) + 1);
      }),
    });
    vi.stubGlobal(
      "Path2D",
      class {
        moveTo() {}
        lineTo() {}
        closePath() {}
        ellipse() {}
      },
    );
    vi.stubGlobal("document", {
      createElement: () => {
        const layer = Object.assign(new EventTarget(), {
          width: 0,
          height: 0,
          getBoundingClientRect: () => bounds,
          getContext: () => ctx,
        });
        const ctx = makeContext(layer);
        layers.push(layer);
        return layer;
      },
    });
    vi.stubGlobal("window", { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) });

    const world = new Simulation(undefined, false, 118);
    const board = document.createElement("canvas");
    const renderer = new BoardRenderer(board, vi.fn());
    renderer.resize(world);
    renderer.setMapLayer("hydration");
    renderer.draw(world, null, 0);

    // layers[0] = board, layers[1] = terrainLayer, layers[2] = groundLayer
    const groundLayer = layers[2]!;
    const initialFills = fillCounts.get(groundLayer) ?? 0;
    const initialBlits = drawImageCounts.get(groundLayer) ?? 0;
    expect(initialFills).toBeGreaterThan(20);
    expect(initialBlits).toBe(1);

    // Same overlay bands on the next tick require no groundLayer writes.
    world.ticks += 1;
    renderer.draw(world, null, 250);
    expect(fillCounts.get(groundLayer)).toBe(initialFills);
    expect(drawImageCounts.get(groundLayer)).toBe(initialBlits);

    // Changing one visible buildable hex's hydration band repaints only that hex.
    const centerCell = renderer.cellAtCenter(world);
    expect(centerCell.buildable).toBe(true);
    centerCell.hydration = centerCell.hydration > 0.5 ? 0.05 : 0.95;
    world.ticks += 1;
    renderer.draw(world, null, 500);
    expect(fillCounts.get(groundLayer)).toBe(initialFills + 1);
    expect(drawImageCounts.get(groundLayer)).toBe(initialBlits);

    // Context recovery forces a full overlay rebuild on the next draw.
    groundLayer.dispatchEvent(new Event("contextlost"));
    groundLayer.dispatchEvent(new Event("contextrestored"));
    renderer.draw(world, null, 500);
    expect(drawImageCounts.get(groundLayer)).toBe(initialBlits + 1);
    expect(fillCounts.get(groundLayer)).toBe(initialFills * 2 + 1);
  });
});

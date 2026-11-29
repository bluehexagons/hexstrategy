import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardRenderer, calculateHexSize, isPointInHex } from "./renderer";
import { Simulation } from "./simulation";

function cameraFixture() {
  const bounds = { width: 320, height: 640 };
  const canvas = {
    getBoundingClientRect: () => bounds,
    getContext: () => ({ setTransform: vi.fn() }),
  };
  vi.stubGlobal("document", { createElement: () => ({ ...canvas }) });
  vi.stubGlobal("window", { devicePixelRatio: 3, matchMedia: () => ({ matches: true }) });
  const world = new Simulation(undefined, false, 118);
  const renderer = new BoardRenderer(document.createElement("canvas"));
  renderer.resize(world);
  return { bounds, renderer, world };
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

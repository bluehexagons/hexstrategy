import { hexKey } from "./hex";
import { BoardRenderer, type Point } from "./renderer";
import {
  formBehaviorLabel,
  maturePulseRemaining,
  Simulation,
  TICK_MS,
  type SelectionMode,
  type SimulationCell,
} from "./simulation";
import { setupMenus } from "./menus";
import type { SavedGame } from "./saves";

function element<T extends HTMLElement>(id: string, type: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing or incorrect element: #${id}`);
  return found;
}

interface PointerInteraction {
  readonly pointerId: number;
  readonly mode: "pan" | "select";
  readonly button: number;
  readonly selectionMode: SelectionMode;
  readonly seenKeys: Set<string>;
  lastPoint: Point;
  moved: boolean;
}

interface TouchContact {
  startPoint: Point;
  lastPoint: Point;
  moved: boolean;
  suppressTap: boolean;
}

interface PinchGesture {
  readonly midpoint: Point;
  readonly distance: number;
}

const game = element("game", HTMLElement);
const inspector = element("inspector", HTMLDetailsElement);
const canvas = element("game-canvas", HTMLCanvasElement);
const overviewCanvas = element("overview-canvas", HTMLCanvasElement);
const overviewPanel = element("overview-panel", HTMLDivElement);
const overviewToggle = element("overview-toggle", HTMLButtonElement);
const canvasWrap = element("canvas-wrap", HTMLDivElement);
const sampleCount = element("sample-count", HTMLElement);
const worldSeed = element("world-seed", HTMLElement);
const thingCount = element("thing-count", HTMLElement);
const readyCount = element("ready-count", HTMLElement);
const moteCount = element("mote-count", HTMLElement);
const sourceCount = element("source-count", HTMLElement);
const energyValue = element("energy-value", HTMLElement);
const cycleValue = element("cycle-value", HTMLElement);
const tickCount = element("tick-count", HTMLElement);
const fpsValue = element("fps-value", HTMLElement);
const clockIndicator = element("clock-indicator", HTMLSpanElement);
const clockLabel = element("clock-label", HTMLSpanElement);
const zoomValue = element("zoom-value", HTMLSpanElement);
const selectionStatus = element("selection-status", HTMLSpanElement);
const selectionContent = element("selection-content", HTMLDivElement);
const cellHint = element("cell-hint", HTMLDivElement);
const seedButton = element("seed-button", HTMLButtonElement);
const seedLabel = element("seed-label", HTMLSpanElement);
const specimenButton = element("specimen-armed", HTMLButtonElement);
const pulseButton = element("pulse-button", HTMLButtonElement);
const clearButton = element("clear-button", HTMLButtonElement);
const pauseButton = element("pause-button", HTMLButtonElement);
const zoomOutButton = element("zoom-out-button", HTMLButtonElement);
const zoomInButton = element("zoom-in-button", HTMLButtonElement);
const cameraResetButton = element("camera-reset-button", HTMLButtonElement);
const selectionModeButton = element("selection-mode-button", HTMLButtonElement);
const statusToast = element("status-toast", HTMLDivElement);
const mapAnnouncer = element("map-announcer", HTMLDivElement);

let simulation: Simulation;
let armedSpecimen: number | undefined;
let frameId = 0;
let gameActive = false;
let hoveredKey: string | null = null;
let keyboardMode = false;
let multiSelectMode = false;
let spacePressed = false;
let pointerInteraction: PointerInteraction | null = null;
const touchContacts = new Map<number, TouchContact>();
let pinchGesture: PinchGesture | null = null;
let toastTimer = 0;
let previousFrame = performance.now();
let fpsStart = previousFrame;
let framesSinceSample = 0;
let boardDirty = true;
let overviewDirty = true;
const renderer = new BoardRenderer(canvas);
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const coarsePointerQuery = window.matchMedia("(pointer: coarse)");
const compactCameraQuery = window.matchMedia("(max-width: 560px), (max-height: 480px)");

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function pointFor(event: PointerEvent | WheelEvent): Point {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function selectedCells(): SimulationCell[] {
  return [...simulation.selectedKeys]
    .map((key) => simulation.cellAt(key))
    .filter((cell): cell is SimulationCell => Boolean(cell));
}

function actionKeys(): string[] {
  if (simulation.selectedKeys.size > 0) return [...simulation.selectedKeys];
  return hoveredKey ? [hoveredKey] : [];
}

function describeCell(cell: SimulationCell): string {
  if (!cell.buildable)
    return `Cell ${cell.column + 1}.${cell.row + 1}, void. Forms cannot grow here.`;
  const ready = cell.things.filter(({ phase }) => phase === "ready").length;
  const growing = cell.things.filter(({ phase }) => phase === "growing").length;
  const waiting = cell.things.length - ready - growing;
  const contents =
    cell.things.length === 0
      ? "empty"
      : `${plural(waiting, "waiting form")}, ${plural(growing, "growing form")}, ${plural(ready, "ready form")}`;
  const source = cell.generator ? " Energy source." : "";
  return `Cell ${cell.column + 1}.${cell.row + 1}, ${cell.terrain}, ${Math.round(cell.energy * 100)} percent energy, ${contents}, ${plural(cell.imprints.length, "imprint")}.${source}`;
}

function cursorStartingKey(): string {
  const centered = renderer.cellAtPoint(
    simulation,
    canvas.clientWidth / 2,
    canvas.clientHeight / 2,
  );
  if (centered) return centered.key;
  const center = { column: simulation.columns / 2, row: simulation.rows / 2 };
  const occupied = [...simulation.cells.values()]
    .filter(({ things }) => things.length > 0)
    .toSorted(
      (a, b) =>
        Math.hypot(a.column - center.column, a.row - center.row) -
        Math.hypot(b.column - center.column, b.row - center.row),
    )[0];
  return (
    occupied?.key ?? hexKey({ column: Math.floor(center.column), row: Math.floor(center.row) })
  );
}

function announceCursor(): void {
  if (!keyboardMode || !hoveredKey) return;
  const cell = simulation.cellAt(hoveredKey);
  if (cell) mapAnnouncer.textContent = `${describeCell(cell)} Press Enter to select.`;
}

function updateCanvasDescription(): void {
  const selection =
    simulation.selectedKeys.size === 0
      ? "No cells selected."
      : `${plural(simulation.selectedKeys.size, "cell")} selected.`;
  const cursor =
    keyboardMode && hoveredKey
      ? ` Cursor: ${describeCell(simulation.cellAt(hoveredKey) ?? simulation.cellAt(cursorStartingKey())!)}`
      : "";
  canvas.setAttribute(
    "aria-label",
    coarsePointerQuery.matches
      ? `Hex map. ${selection}${cursor} Tap to select, drag to pan, pinch to zoom, and use the on-screen action buttons.`
      : `Hex map. ${selection}${cursor} Use arrow keys to move, Enter to select, A to seed, S to pulse, and D to clear.`,
  );
}

function renderSelection(): void {
  const cells = selectedCells();
  if (cells.length === 0) {
    selectionContent.innerHTML = `
      <p>${coarsePointerQuery.matches ? "Tap" : "Click"} a hex to inspect it. Select a red form to collect it on the next tick.</p>
    `;
    return;
  }

  const things = cells.reduce((total, cell) => total + cell.things.length, 0);
  const ready = cells.reduce(
    (total, cell) => total + cell.things.filter(({ phase }) => phase === "ready").length,
    0,
  );
  const imprints = cells.reduce((total, cell) => total + cell.imprints.length, 0);
  const singleCell = cells.length === 1 ? cells[0] : undefined;
  const firstReady = singleCell?.things.find(({ phase }) => phase === "ready");
  const pulseTicks = firstReady && maturePulseRemaining(firstReady, simulation.ticks);
  const behaviors = new Set(singleCell?.things.map(({ genome }) => formBehaviorLabel(genome)));
  const stored = singleCell?.things.reduce((sum, { storedEnergy }) => sum + (storedEnergy ?? 0), 0);
  const generation = cells.reduce(
    (highest, cell) => Math.max(highest, ...cell.things.map((thing) => thing.generation), 0),
    0,
  );
  const energy = cells.reduce((total, cell) => total + cell.energy, 0) / cells.length;
  const title = singleCell
    ? `Cell ${singleCell.column + 1}.${singleCell.row + 1}`
    : `${cells.length} cells`;
  const state = !cells.every(({ buildable }) => buildable)
    ? "Void cells cannot be seeded or pulsed."
    : ready > 0
      ? "Ready to collect on the next tick."
      : things > 0
        ? "Collects the first red form in each selected cell."
        : singleCell?.generator
          ? "Pulse this source to release a mote."
          : "";
  const ecology = singleCell
    ? `${singleCell.terrain}${singleCell.generator ? " · source" : ""}`
    : "";
  const interactions = singleCell ? simulation.inspectInteractions(singleCell) : undefined;
  const links = [
    interactions?.sending ? `Sending to ${plural(interactions.sending, "hex", "hexes")}` : "",
    interactions?.receiving
      ? `Receiving from ${plural(interactions.receiving, "hex", "hexes")}`
      : "",
  ].filter(Boolean);
  const traits = singleCell?.things.map(({ genome }) => genome.dormancy.toFixed(2)) ?? [];
  const lineages = new Set(
    singleCell?.things.flatMap(({ lineageNumber }) =>
      lineageNumber === undefined ? [] : [lineageNumber],
    ),
  );
  selectionContent.innerHTML = `
    <div class="selection-profile">
      <h2>${title}</h2>
      ${singleCell ? `<span class="terrain-label" data-terrain="${singleCell.terrain}">${ecology}</span>` : ""}
    </div>
    ${state ? `<p>${state}</p>` : ""}
    ${pulseTicks !== undefined ? `<p>${pulseTicks > 0 ? `Pulses in ${Math.ceil((pulseTicks * TICK_MS) / 1000)}s if uncollected.` : "Already pulsed."}</p>` : ""}
    <dl class="selection-stats">
      <div><dt>Forms</dt><dd>${things}</dd></div>
      <div><dt>Ready</dt><dd>${ready}</dd></div>
      <div><dt>Energy</dt><dd>${Math.round(energy * 100)}%</dd></div>
      <div><dt>Max gen</dt><dd>${generation || "—"}</dd></div>
    </dl>
    ${imprints > 0 ? `<p>${plural(imprints, "imprint")}</p>` : ""}
    ${behaviors.size ? `<p>${[...behaviors].join(" · ")}</p>` : ""}
    ${stored ? `<p>Stored energy ${Math.round(stored * 100)}%</p>` : ""}
    ${links.length ? `<p class="energy-links">${links.join(" · ")}</p>` : ""}
    ${interactions?.contested ? "<p>Growing forms compete for energy.</p>" : ""}
    ${traits.length > 0 ? `<p>Dormancy ${traits.join(" / ")}</p>` : ""}
    ${lineages.size > 0 ? `<p>${lineages.size === 1 ? "Lineage" : "Lineages"} ${[...lineages].join(", ")}</p>` : ""}
  `;
}

function queueCameraRedraw(): void {
  boardDirty = true;
  overviewDirty = true;
  queueFrame();
}

function updateOverview(): void {
  const percent = renderer.camera.zoomPercent;
  const zoom = coarsePointerQuery.matches ? `${(percent / 100).toFixed(1)}×` : `${percent}%`;
  if (zoomValue.textContent !== zoom) zoomValue.textContent = zoom;
  if (!overviewPanel.hidden) renderer.drawOverview(overviewCanvas, simulation);
  overviewDirty = false;
}

function setOverviewOpen(open: boolean): void {
  if (!open && overviewPanel.contains(document.activeElement)) {
    overviewToggle.focus({ preventScroll: true });
  }
  overviewPanel.hidden = !open;
  overviewToggle.setAttribute("aria-expanded", String(open));
  if (open) {
    overviewDirty = true;
    queueFrame();
  }
}

function syncSelection(): void {
  const count = simulation.selectedKeys.size;
  selectionStatus.textContent = count === 0 ? "No selection" : `${plural(count, "cell")} selected`;
  selectionStatus.classList.toggle("armed", count > 0);
  if (inspector.open) renderSelection();
  updateCanvasDescription();
  boardDirty = true;
  queueFrame();
}

function syncInterface(): void {
  const stats = simulation.worldStats;
  sampleCount.textContent = String(simulation.samples).padStart(3, "0");
  worldSeed.textContent = simulation.seedLabel;
  thingCount.textContent = String(stats.forms);
  readyCount.textContent = String(stats.ready);
  moteCount.textContent = String(simulation.motes.length);
  sourceCount.textContent = String(stats.sources);
  energyValue.textContent = `${Math.round(stats.averageEnergy * 100)}%`;
  const sourcePhase = simulation.energyPhase === "surge" ? "Surge" : "Lull";
  cycleValue.textContent = `${sourcePhase} ${Math.ceil(simulation.energyPhaseRemaining / 1000)}s`;
  cycleValue.dataset.phase = simulation.energyPhase;
  tickCount.textContent = String(simulation.ticks).padStart(5, "0");
  clockIndicator.classList.toggle("paused", simulation.paused);
  clockLabel.textContent = simulation.paused ? "Resume" : "Pause";
  pauseButton.title = simulation.paused ? "Resume the world clock" : "Pause the world clock";
  pauseButton.setAttribute("aria-pressed", String(simulation.paused));
  if (
    armedSpecimen !== undefined &&
    !simulation.specimens.some(({ number }) => number === armedSpecimen)
  ) {
    armSpecimen();
  }
  syncSelection();
  overviewDirty = true;
}

function showToast(message: string): void {
  window.clearTimeout(toastTimer);
  statusToast.textContent = message;
  statusToast.classList.add("visible");
  toastTimer = window.setTimeout(() => statusToast.classList.remove("visible"), 1500);
}

function selectCell(cell: SimulationCell, mode: SelectionMode): void {
  simulation.selectCell(cell.key, mode);
  syncSelection();
}

function moveKeyboardCursor(key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown"): void {
  const current = simulation.cellAt(hoveredKey ?? cursorStartingKey());
  if (!current) return;

  let destination =
    key === "ArrowLeft"
      ? simulation.cellAt({ column: current.column - 1, row: current.row })
      : key === "ArrowRight"
        ? simulation.cellAt({ column: current.column + 1, row: current.row })
        : undefined;

  if (!destination && (key === "ArrowUp" || key === "ArrowDown")) {
    const targetRow = current.row + (key === "ArrowUp" ? -1 : 1);
    const visualColumn = current.column + 0.5 * (current.row & 1);
    destination = simulation.cellAt({
      column: Math.round(visualColumn - 0.5 * (targetRow & 1)),
      row: targetRow,
    });
  }

  if (destination) {
    hoveredKey = destination.key;
    renderer.keepCellInView(destination);
    queueCameraRedraw();
  }
  updateCanvasDescription();
  announceCursor();
}

function armSpecimen(number?: number): void {
  armedSpecimen = number;
  seedLabel.textContent = number === undefined ? "Seed" : "Plant";
  seedButton.title =
    number === undefined
      ? "Add a form to selected or hovered cells"
      : `Plant specimen ${number} in selected or hovered cells`;
  specimenButton.hidden = number === undefined;
  if (number !== undefined) {
    specimenButton.textContent = `Specimen ${number} ×`;
    specimenButton.setAttribute("aria-label", `Cancel specimen ${number}`);
  }
}

function runSeedAction(): void {
  const keys = actionKeys();
  if (keys.length === 0) {
    showToast("Select or point to a cell.");
    return;
  }
  const specimen = armedSpecimen;
  const seeded = simulation.seedCells(keys, specimen);
  if (seeded > 0) {
    armSpecimen();
    renderer.invalidateWorld();
  }
  syncInterface();
  showToast(
    seeded === 0
      ? "No room to plant in these cells."
      : specimen === undefined
        ? `Seeded ${plural(seeded, "form")}.`
        : `Planted specimen ${specimen} in ${plural(seeded, "cell")}.`,
  );
}

function runClearAction(): void {
  const keys = actionKeys();
  if (keys.length === 0) {
    showToast("Select or point to a cell.");
    return;
  }
  const cleared = simulation.clearCells(keys);
  if (cleared > 0) renderer.invalidateWorld();
  syncInterface();
  showToast(cleared > 0 ? `Cleared ${plural(cleared, "cell")}.` : "No forms or imprints to clear.");
}

function runPulseAction(): void {
  const keys = actionKeys();
  if (keys.length === 0) {
    showToast("Select or point to a cell.");
    return;
  }
  const pulsed = simulation.pulseCells(keys);
  if (pulsed > 0) renderer.invalidateWorld();
  syncInterface();
  showToast(pulsed > 0 ? `Pulsed ${plural(pulsed, "cell")}.` : "Void cells cannot be pulsed.");
}

function togglePause(): void {
  simulation.setPaused(!simulation.paused);
  resetFrameClock();
  if (simulation.paused) fpsValue.textContent = "–";
  syncInterface();
  showToast(simulation.paused ? "World paused." : "World resumed.");
}

function startWorld(saved?: SavedGame): void {
  simulation = saved ? Simulation.restore(saved.simulation) : new Simulation();
  armSpecimen();
  hoveredKey = null;
  keyboardMode = false;
  multiSelectMode = false;
  inspector.open = false;
  setOverviewOpen(!compactCameraQuery.matches);
  selectionModeButton.setAttribute("aria-pressed", "false");
  statusToast.classList.remove("visible");
  cellHint.classList.remove("visible");
  game.hidden = false;
  renderer.resize(simulation);
  if (saved) renderer.restorePosition(saved.camera);
  else renderer.resetCamera();
  syncInterface();
  drawWorld(performance.now());
}

function resetInput(): void {
  spacePressed = false;
  if (pointerInteraction) releasePointer(pointerInteraction.pointerId);
  for (const pointerId of touchContacts.keys()) releasePointer(pointerId);
  touchContacts.clear();
  pinchGesture = null;
  pointerInteraction = null;
  canvas.classList.remove("pan-ready", "panning");
}

function pauseGame(): void {
  gameActive = false;
  stopFrames();
  drawWorld(performance.now(), false);
}

function resumeGame(): void {
  gameActive = true;
  resetFrameClock();
  if (simulation.paused) fpsValue.textContent = "–";
  canvas.focus({ preventScroll: true });
  queueCameraRedraw();
}

function queueFrame(): void {
  if (gameActive && !document.hidden && frameId === 0) {
    frameId = window.requestAnimationFrame(frame);
  }
}

function stopFrames(): void {
  window.cancelAnimationFrame(frameId);
  frameId = 0;
  resetInput();
  renderer.finishZoom();
}

function resetFrameClock(): void {
  previousFrame = performance.now();
  fpsStart = previousFrame;
  framesSinceSample = 0;
}

function updateHover(point: Point): void {
  const nextKey = renderer.cellAtPoint(simulation, point.x, point.y)?.key ?? null;
  boardDirty ||= hoveredKey !== nextKey;
  hoveredKey = nextKey;
  canvas.classList.toggle("interactive", hoveredKey !== null && !spacePressed);
  const cell = hoveredKey ? simulation.cellAt(hoveredKey) : undefined;
  const contents = cell?.things.some(({ phase }) => phase === "ready")
    ? "ready"
    : cell?.generator
      ? "source"
      : cell?.things.length
        ? "form"
        : "empty";
  cellHint.textContent = cell
    ? `Cell ${cell.column + 1}.${cell.row + 1} · ${cell.terrain}${cell.buildable ? ` · ${contents}` : ""}`
    : "";
  cellHint.classList.toggle("visible", Boolean(cell));
  if (boardDirty) queueFrame();
}

function capturePointer(pointerId: number): void {
  try {
    canvas.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointer events do not have an active browser pointer to capture.
  }
}

function releasePointer(pointerId: number): void {
  if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
}

function currentPinch(): PinchGesture | null {
  const contacts = [...touchContacts.values()];
  const first = contacts[0];
  const second = contacts[1];
  if (!first || !second) return null;
  return {
    midpoint: {
      x: (first.lastPoint.x + second.lastPoint.x) / 2,
      y: (first.lastPoint.y + second.lastPoint.y) / 2,
    },
    distance: Math.max(
      1,
      Math.hypot(second.lastPoint.x - first.lastPoint.x, second.lastPoint.y - first.lastPoint.y),
    ),
  };
}

function beginTouch(event: PointerEvent): void {
  event.preventDefault();
  if (pointerInteraction) resetInput();
  keyboardMode = false;
  hoveredKey = null;
  cellHint.classList.remove("visible");
  boardDirty = true;
  queueFrame();
  const point = pointFor(event);
  touchContacts.set(event.pointerId, {
    startPoint: point,
    lastPoint: point,
    moved: false,
    suppressTap: false,
  });
  capturePointer(event.pointerId);
  if (touchContacts.size >= 2) {
    for (const contact of touchContacts.values()) contact.suppressTap = true;
    pinchGesture = currentPinch();
    canvas.classList.add("panning");
  }
}

function moveTouch(event: PointerEvent): void {
  const contact = touchContacts.get(event.pointerId);
  if (!contact) return;
  event.preventDefault();
  const point = pointFor(event);
  const previousPoint = contact.lastPoint;
  contact.lastPoint = point;

  if (touchContacts.size >= 2) {
    const nextPinch = currentPinch();
    if (pinchGesture && nextPinch) {
      renderer.panBy(
        nextPinch.midpoint.x - pinchGesture.midpoint.x,
        nextPinch.midpoint.y - pinchGesture.midpoint.y,
      );
      renderer.zoomAt(
        nextPinch.distance / pinchGesture.distance,
        nextPinch.midpoint,
        performance.now(),
      );
      queueCameraRedraw();
    }
    pinchGesture = nextPinch;
    return;
  }

  const anchor = contact.moved ? previousPoint : contact.startPoint;
  const horizontal = point.x - anchor.x;
  const vertical = point.y - anchor.y;
  if (!contact.moved && Math.hypot(horizontal, vertical) <= 8) return;
  contact.moved = true;
  renderer.panBy(horizontal, vertical);
  canvas.classList.add("panning");
  queueCameraRedraw();
}

function finishTouch(event: PointerEvent, cancelled = false): void {
  const contact = touchContacts.get(event.pointerId);
  if (!contact) return;
  event.preventDefault();
  const point = pointFor(event);
  touchContacts.delete(event.pointerId);
  releasePointer(event.pointerId);

  for (const remaining of touchContacts.values()) {
    remaining.suppressTap = true;
    remaining.startPoint = remaining.lastPoint;
    remaining.moved = false;
  }
  pinchGesture = currentPinch();
  if (touchContacts.size === 0) canvas.classList.remove("panning");

  if (!cancelled && !contact.moved && !contact.suppressTap) {
    const cell = renderer.cellAtPoint(simulation, point.x, point.y);
    if (cell) {
      const wasSelected = simulation.selectedKeys.has(cell.key);
      selectCell(cell, multiSelectMode ? "toggle" : "replace");
      showToast(
        multiSelectMode
          ? wasSelected
            ? "Cell deselected."
            : "Cell added to selection."
          : `Selected cell ${cell.column + 1}.${cell.row + 1}.`,
      );
    } else if (!multiSelectMode) {
      simulation.clearSelection();
      syncSelection();
    }
  }
}

canvas.addEventListener("pointerdown", (event) => {
  if (compactCameraQuery.matches && !overviewPanel.hidden) setOverviewOpen(false);
  if (event.pointerType === "touch" || (event.pointerType === "pen" && event.button === 0)) {
    beginTouch(event);
    return;
  }
  if (touchContacts.size > 0 || !event.isPrimary || ![0, 1, 2].includes(event.button)) return;
  event.preventDefault();
  canvas.focus();
  keyboardMode = false;
  const point = pointFor(event);
  updateHover(point);
  const shouldPan =
    event.button === 1 || event.button === 2 || (spacePressed && event.button === 0);
  const selectionMode: SelectionMode =
    event.ctrlKey || event.metaKey
      ? "toggle"
      : multiSelectMode
        ? "toggle"
        : event.shiftKey
          ? "add"
          : "replace";
  pointerInteraction = {
    pointerId: event.pointerId,
    mode: shouldPan ? "pan" : "select",
    button: event.button,
    selectionMode,
    seenKeys: new Set<string>(),
    lastPoint: point,
    moved: false,
  };
  capturePointer(event.pointerId);
  canvas.classList.toggle("panning", shouldPan);

  if (!shouldPan) {
    const cell = renderer.cellAtPoint(simulation, point.x, point.y);
    if (cell) {
      pointerInteraction.seenKeys.add(cell.key);
      selectCell(cell, selectionMode);
    } else if (selectionMode === "replace") {
      simulation.clearSelection();
      syncSelection();
    }
  }
});

canvas.addEventListener("pointermove", (event) => {
  if (touchContacts.has(event.pointerId)) {
    moveTouch(event);
    return;
  }
  if (event.pointerType === "touch" || touchContacts.size > 0 || !event.isPrimary) return;
  const point = pointFor(event);
  const interaction = pointerInteraction;
  if (!interaction || interaction.pointerId !== event.pointerId) {
    keyboardMode = false;
    updateHover(point);
    return;
  }

  const horizontal = point.x - interaction.lastPoint.x;
  const vertical = point.y - interaction.lastPoint.y;
  if (Math.abs(horizontal) + Math.abs(vertical) > 1.5) interaction.moved = true;
  interaction.lastPoint = point;

  if (interaction.mode === "pan") {
    renderer.panBy(horizontal, vertical);
    queueCameraRedraw();
    return;
  }

  const cell = renderer.cellAtPoint(simulation, point.x, point.y);
  if (!cell || interaction.seenKeys.has(cell.key)) return;
  interaction.seenKeys.add(cell.key);
  const dragMode = interaction.selectionMode === "toggle" ? "toggle" : "add";
  selectCell(cell, dragMode);
});

function finishPointer(event: PointerEvent, cancelled = false): void {
  if (touchContacts.has(event.pointerId)) {
    finishTouch(event, cancelled);
    return;
  }
  const interaction = pointerInteraction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  if (!cancelled && interaction.mode === "pan" && interaction.button === 2 && !interaction.moved) {
    simulation.clearSelection();
    syncSelection();
  }
  pointerInteraction = null;
  canvas.classList.remove("panning");
  releasePointer(event.pointerId);
  if (!cancelled) updateHover(pointFor(event));
}

canvas.addEventListener("pointerup", (event) => finishPointer(event));
canvas.addEventListener("pointercancel", (event) => finishPointer(event, true));
canvas.addEventListener("lostpointercapture", (event) => finishPointer(event, true));
canvas.addEventListener("pointerleave", () => {
  if (pointerInteraction || touchContacts.size > 0) return;
  hoveredKey = null;
  boardDirty = true;
  canvas.classList.remove("interactive");
  cellHint.classList.remove("visible");
  queueFrame();
});
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const point = pointFor(event);
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const horizontal = event.deltaX * scale;
    const vertical = event.deltaY * scale;
    const pans =
      !event.ctrlKey && (event.shiftKey || Math.abs(horizontal) > Math.abs(vertical) * 0.5);
    if (pans) {
      renderer.panBy(
        event.shiftKey ? -(horizontal || vertical) : -horizontal,
        event.shiftKey ? 0 : -vertical,
      );
    } else {
      const zoom = Math.max(-0.5, Math.min(0.5, -vertical * 0.0012));
      renderer.zoomAt(Math.exp(zoom), point, performance.now());
    }
    updateHover(point);
    queueCameraRedraw();
  },
  { passive: false },
);

canvas.addEventListener("keydown", (event) => {
  keyboardMode = true;
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      event.preventDefault();
      moveKeyboardCursor(event.key);
      return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    hoveredKey ??= cursorStartingKey();
    const mode: SelectionMode =
      event.ctrlKey || event.metaKey || multiSelectMode
        ? "toggle"
        : event.shiftKey
          ? "add"
          : "replace";
    const cell = simulation.cellAt(hoveredKey);
    if (cell) selectCell(cell, mode);
    announceCursor();
    return;
  }
  if (event.key === " ") {
    event.preventDefault();
    spacePressed = true;
    canvas.classList.add("pan-ready");
  }
});

window.addEventListener("keydown", (event) => {
  if (!gameActive || event.ctrlKey || event.metaKey || event.altKey) return;
  switch (event.key.toLowerCase()) {
    case "a":
      if (!event.repeat) runSeedAction();
      break;
    case "s":
      if (!event.repeat) runPulseAction();
      break;
    case "d":
      if (!event.repeat) runClearAction();
      break;
    case "p":
      if (!event.repeat) togglePause();
      break;
    case "0":
      resetCamera();
      break;
    case "+":
    case "=":
      zoomFromCenter(1.22);
      break;
    case "-":
      zoomFromCenter(0.82);
      break;
    default:
      return;
  }
  event.preventDefault();
});

window.addEventListener("keyup", (event) => {
  if (event.key !== " ") return;
  spacePressed = false;
  canvas.classList.remove("pan-ready");
});

window.addEventListener("blur", resetInput);
document.addEventListener("visibilitychange", () => {
  if (!gameActive) return;
  if (document.hidden) stopFrames();
  else {
    resetFrameClock();
    queueCameraRedraw();
  }
});
inspector.addEventListener("toggle", () => {
  if (!inspector.open) return;
  if (compactCameraQuery.matches) setOverviewOpen(false);
  renderSelection();
});

canvas.addEventListener("focus", () => {
  if (!canvas.matches(":focus-visible")) return;
  keyboardMode = true;
  hoveredKey ??= cursorStartingKey();
  boardDirty = true;
  queueFrame();
  updateCanvasDescription();
  announceCursor();
});

seedButton.addEventListener("click", runSeedAction);
specimenButton.addEventListener("click", () => {
  armSpecimen();
  canvas.focus();
});
pulseButton.addEventListener("click", runPulseAction);
clearButton.addEventListener("click", runClearAction);
pauseButton.addEventListener("click", togglePause);

function zoomFromCenter(factor: number): void {
  renderer.zoomAt(factor, { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 });
  queueCameraRedraw();
}

zoomOutButton.addEventListener("click", () => zoomFromCenter(0.82));
zoomInButton.addEventListener("click", () => zoomFromCenter(1.22));
function resetCamera(): void {
  renderer.resetCamera();
  hoveredKey = keyboardMode ? cursorStartingKey() : null;
  queueCameraRedraw();
  updateCanvasDescription();
  showToast("Camera centered.");
}

cameraResetButton.addEventListener("click", resetCamera);
selectionModeButton.addEventListener("click", () => {
  multiSelectMode = !multiSelectMode;
  selectionModeButton.setAttribute("aria-pressed", String(multiSelectMode));
  showToast(multiSelectMode ? "Multi-select on." : "Multi-select off.");
});

setOverviewOpen(!compactCameraQuery.matches);
compactCameraQuery.addEventListener("change", () => setOverviewOpen(!compactCameraQuery.matches));
overviewToggle.addEventListener("click", () => {
  const open = overviewPanel.hidden === true;
  if (open) inspector.open = false;
  setOverviewOpen(open);
});

overviewCanvas.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  const bounds = overviewCanvas.getBoundingClientRect();
  const column = Math.max(
    0,
    Math.min(
      simulation.columns - 1,
      Math.floor(((event.clientX - bounds.left) / bounds.width) * simulation.columns),
    ),
  );
  const row = Math.max(
    0,
    Math.min(
      simulation.rows - 1,
      Math.floor(((event.clientY - bounds.top) / bounds.height) * simulation.rows),
    ),
  );
  renderer.centerOn({ column, row });
  hoveredKey = hexKey({ column, row });
  if (compactCameraQuery.matches) setOverviewOpen(false);
  queueCameraRedraw();
  showToast(`Camera at ${column + 1}.${row + 1}.`);
});
overviewCanvas.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  resetCamera();
});

const resizeObserver = new ResizeObserver(() => {
  if (game.hidden) return;
  resetInput();
  renderer.resize(simulation);
  queueCameraRedraw();
  drawWorld(performance.now(), false);
});
resizeObserver.observe(canvasWrap);

function drawWorld(
  time: number,
  animate = !reducedMotionQuery.matches && !simulation.paused,
): void {
  renderer.draw(simulation, hoveredKey, time, animate);
  boardDirty = false;
  if (overviewDirty) updateOverview();
}

function frame(time: number): void {
  frameId = 0;
  const elapsed = Math.min(1000, Math.max(0, time - previousFrame));
  previousFrame = time;
  const previousSamples = simulation.samples;
  const processedTicks = simulation.advance(elapsed);
  if (processedTicks > 0) syncInterface();
  const animate = !simulation.paused && !reducedMotionQuery.matches;
  const redraw = animate || boardDirty || overviewDirty || renderer.needsZoomRedraw(time);
  if (redraw) drawWorld(time, animate);
  const collected = simulation.samples - previousSamples;
  if (collected > 0) {
    showToast(
      collected === 1
        ? `Collected specimen ${simulation.samples}.`
        : `Collected ${collected} specimens.`,
    );
  }
  if (!simulation.paused) {
    if (redraw) framesSinceSample += 1;
    const fpsElapsed = time - fpsStart;
    if (fpsElapsed >= 500) {
      fpsValue.textContent = String(Math.round((framesSinceSample * 1000) / fpsElapsed));
      framesSinceSample = 0;
      fpsStart = time;
    }
  }
  if (!simulation.paused || renderer.hasPendingZoomRedraw) queueFrame();
}

setupMenus({
  start: startWorld,
  pause: pauseGame,
  resume: resumeGame,
  leave: () => {
    game.hidden = true;
  },
  snapshot: () => ({ simulation: simulation.snapshot(), camera: renderer.position }),
  notify: showToast,
  specimens: () => simulation.specimens,
  armSpecimen: (number) => {
    armSpecimen(number);
    showToast("Select cells, then choose Plant.");
  },
  lineageHabitats: (number) => simulation.lineageHabitats(number),
  locate: (coordinate) => {
    renderer.centerOn(coordinate);
    hoveredKey = hexKey(coordinate);
    queueCameraRedraw();
    updateCanvasDescription();
    announceCursor();
    showToast(`Lineage at ${coordinate.column + 1}.${coordinate.row + 1}.`);
  },
});

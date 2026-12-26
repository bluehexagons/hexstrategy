import { hexDistance, hexKey, type HexCoordinate } from "./hex";
import { CellActivity, describeCellEvent } from "./cell-activity";
import {
  BoardRenderer,
  HYDRATION_COLORS,
  WEATHER_SWATCHES,
  type MapLayer,
  type Point,
} from "./renderer";
import {
  canClearCell,
  canSeedCell,
  collectibleForm,
  cross,
  flightRange,
  formBehavior,
  formBehaviorLabel,
  specialization,
  LANDMARK_NAMES,
  MAX_SURFACE_WATER,
  MAX_WORLD_THINGS,
  maturePulseRemaining,
  releasableCacheEnergy,
  Simulation,
  thingProgress,
  TICK_MS,
  VISIBLE_SURFACE_WATER,
  WORLD_OBJECT_NAMES,
  type Mote,
  type PlantingMatch,
  type SelectionMode,
  type SimulationCell,
  type Thing,
  type WorldObjectKind,
} from "./simulation";
import { setupMenus } from "./menus";
import type { CellAction } from "./sound";
import { setupSound } from "./sound-controls";
import type { SavedGame } from "./saves";
import {
  sunlightPercent,
  weatherLabel,
  WEATHER_FIND_OPTIONS,
  WEATHER_LABELS,
  type WeatherFindCondition,
} from "./weather";
import { HUSK_WATER_CAPACITY, WORLD_ITEM_KINDS, WORLD_ITEM_NAMES } from "./world-items";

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
  readonly startPoint: Point;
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

type MovingUnit =
  | { readonly kind: "roamer"; readonly entity: Thing }
  | { readonly kind: "mote"; readonly entity: Mote };

type InspectorMarkup = { profile: string; details: string };

const game = element("game", HTMLElement);
const showControlsButton = element("show-controls-button", HTMLButtonElement);
const statsPanel = element("world-stats", HTMLDetailsElement);
const actionButtons = element("action-buttons", HTMLDivElement);
const dismissSelection = element("dismiss-selection", HTMLButtonElement);
const inspector = element("inspector", HTMLDetailsElement);
const inspectorSummary = inspector.querySelector("summary")!;
const canvas = element("game-canvas", HTMLCanvasElement);
const overviewCanvas = element("overview-canvas", HTMLCanvasElement);
const overviewPanel = element("overview-panel", HTMLDivElement);
const overviewToggle = element("overview-toggle", HTMLButtonElement);
const objectTypeSelect = element("object-type", HTMLSelectElement);
const findObjectButton = element("find-object-button", HTMLButtonElement);
const mapLayerSelect = element("map-layer", HTMLSelectElement);
const hydrationLegend = element("hydration-legend", HTMLDivElement);
const hydrationScale = element("hydration-scale", HTMLDivElement);
const weatherLegend = element("weather-legend", HTMLUListElement);
const canvasWrap = element("canvas-wrap", HTMLDivElement);
const sampleCount = element("sample-count", HTMLElement);
const worldSeed = element("world-seed", HTMLElement);
const thingCount = element("thing-count", HTMLElement);
const finderLabel = element("finder-label", HTMLElement);
const readyCount = element("ready-count", HTMLElement);
const findReadyButton = element("find-ready-button", HTMLButtonElement);
const moteCount = element("mote-count", HTMLElement);
const sourceCount = element("source-count", HTMLElement);
const energyValue = element("energy-value", HTMLElement);
const cycleValue = element("cycle-value", HTMLElement);
const tickCount = element("tick-count", HTMLElement);
const fpsValue = element("fps-value", HTMLElement);
const soundVoices = element("sound-voices", HTMLElement);
const soundLayers = element("sound-layers", HTMLElement);
const soundSkipped = element("sound-skipped", HTMLElement);
const soundDropped = element("sound-dropped", HTMLElement);
const soundPeak = element("sound-peak", HTMLElement);
const soundRms = element("sound-rms", HTMLElement);
const clockIndicator = element("clock-indicator", HTMLSpanElement);
const clockLabel = element("clock-label", HTMLSpanElement);
const zoomValue = element("zoom-value", HTMLSpanElement);
const selectionStatus = element("selection-status", HTMLSpanElement);
const selectionContent = element("selection-content", HTMLDivElement);
const selectionProfile = element("selection-profile", HTMLDivElement);
const selectionDetails = element("selection-details", HTMLDivElement);
const cellActivityPanel = element("cell-activity", HTMLDetailsElement);
const cellActivityContent = element("cell-activity-content", HTMLDivElement);
const cellUnits = element("cell-units", HTMLDivElement);
const cellUnitList = element("cell-unit-list", HTMLUListElement);
const nextObjectButton = element("next-object-button", HTMLButtonElement);
const locateUnitButton = element("locate-unit-button", HTMLButtonElement);
const selectInspectedButton = element("select-inspected-button", HTMLButtonElement);
const deselectButton = element("deselect-button", HTMLButtonElement);
const cellHint = element("cell-hint", HTMLDivElement);
const seedButton = element("seed-button", HTMLButtonElement);
const seedLabel = element("seed-label", HTMLSpanElement);
const specimenButton = element("specimen-armed", HTMLButtonElement);
const pulseButton = element("pulse-button", HTMLButtonElement);
const collectButton = element("collect-button", HTMLButtonElement);
const releaseCacheButton = element("release-cache-button", HTMLButtonElement);
const clearButton = element("clear-button", HTMLButtonElement);
const pauseButton = element("pause-button", HTMLButtonElement);
const zoomOutButton = element("zoom-out-button", HTMLButtonElement);
const zoomInButton = element("zoom-in-button", HTMLButtonElement);
const cameraResetButton = element("camera-reset-button", HTMLButtonElement);
const selectionModeButton = element("selection-mode-button", HTMLButtonElement);
const cellActionsHeading = element("cell-actions-heading", HTMLHeadingElement);
const cellActionTarget = element("cell-action-target", HTMLParagraphElement);
const statusToast = element("status-toast", HTMLDivElement);
const mapAnnouncer = element("map-announcer", HTMLDivElement);

const cellActions = [
  { button: seedButton, accepts: canSeedCell, run: runSeedAction, limit: seedCapacity },
  { button: pulseButton, accepts: (cell: SimulationCell) => cell.buildable, run: runPulseAction },
  { button: collectButton, accepts: collectibleForm, run: runCollectAction },
  {
    button: releaseCacheButton,
    accepts: (cell: SimulationCell) => releasableCacheEnergy(cell) > 0,
    run: runReleaseCacheAction,
  },
  { button: clearButton, accepts: canClearCell, run: runClearAction },
].map(({ button, accepts, run, limit }) => ({
  button,
  accepts,
  run,
  limit,
  label: button.querySelector<HTMLElement>(".cell-action-label")!,
  count: button.querySelector<HTMLElement>(".cell-action-count")!,
}));

let simulation: Simulation;
let armedSpecimen: number | undefined;
let plantingMatches: Map<number, PlantingMatch> | undefined;
let lastMatchIndex: number | undefined;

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
let eventFrameTime = 0;
let lastReadyIndex: number | undefined;
let lastFindCell: SimulationCell | undefined;
let inspectedCell: SimulationCell | undefined;
let inspectedUnit: MovingUnit | undefined;
let listedUnits: MovingUnit[] = [];
let lastInspectorSubject: string | undefined;
let lastSelectionProfile = "";
let lastSelectionMarkup = "";
let lastActivityMarkup = "";
let lastCanvasDescription = "";
let overviewSize = { width: 0, height: 0 };
const cellActivity = new CellActivity();
const sound = setupSound();
const renderer = new BoardRenderer(canvas, queueCameraRedraw);
overviewCanvas.addEventListener("contextrestored", () => renderer.restoreGraphics());
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const coarsePointerQuery = window.matchMedia("(pointer: coarse)");
const compactCameraQuery = window.matchMedia("(max-width: 560px), (max-height: 480px)");
const arrowDirections = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const;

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

function inspectorCell(): SimulationCell | undefined {
  return (
    inspectedCell ??
    (simulation.selectedKeys.size === 1
      ? simulation.cellAt(simulation.selectedKeys.values().next().value!)
      : undefined)
  );
}

function actionKeys(): string[] {
  if (inspectedCell) {
    showToast("Choose Select hex, or stop viewing to use your selection.");
    return [];
  }
  if (simulation.selectedKeys.size > 0) return [...simulation.selectedKeys];
  if (hoveredKey) return [hoveredKey];
  showToast("Select or point to a cell.");
  return [];
}

function matchHint(cell: SimulationCell): string {
  const match = plantingMatches?.get(cell.index);
  if (!match) return "";
  const { pollen, trade } = match;
  if (trade && trade === pollen?.site)
    return `Pollen and trade at ${trade.column + 1}.${trade.row + 1}`;
  return [
    pollen ? `Pollen at ${pollen.site.column + 1}.${pollen.site.row + 1}` : "",
    trade ? `Trade at ${trade.column + 1}.${trade.row + 1}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function matchDetails(cell: SimulationCell): string {
  const match = plantingMatches?.get(cell.index);
  if (!match) return "";
  const specimen = simulation.specimens.find((s) => s.number === armedSpecimen);
  const hybrid = specimen && match.pollen ? cross(specimen.form, match.pollen.donor) : undefined;
  return `<p class="energy-links">${matchHint(cell)}</p>
    ${hybrid ? `<p>Hybrid before mutation · ${formBehaviorLabel(hybrid.genome)}<br>${specialization(hybrid)}</p>` : ""}`;
}

function describeCell(cell: SimulationCell): string {
  if (!cell.buildable)
    return `Cell ${cell.column + 1}.${cell.row + 1}, void. Forms cannot grow here.`;
  const ready = cell.things.filter(({ phase }) => phase === "ready").length;
  const growing = cell.things.filter(({ phase }) => phase === "growing").length;
  const waiting = cell.things.length - ready - growing;
  const contents =
    cell.things.length === 0
      ? "no forms"
      : `${plural(waiting, "waiting form")}, ${plural(growing, "growing form")}, ${plural(ready, "mature form")}`;
  const source = cell.generator ? " Energy source." : "";
  const landmark = cell.landmark ? ` ${LANDMARK_NAMES[cell.landmark]}.` : "";
  const cache = cell.cachedEnergy > 0 ? ` ${WORLD_OBJECT_NAMES.cache}.` : "";
  const items = itemNames(cell)
    .map((name) => ` ${name}.`)
    .join("");
  const weather = simulation.weather.at(cell);
  const pool =
    cell.surfaceWater >= VISIBLE_SURFACE_WATER
      ? ` ${WORLD_OBJECT_NAMES.pool} ${surfaceWaterPercent(cell)} percent full.`
      : "";
  const match = matchHint(cell);
  return `Cell ${cell.column + 1}.${cell.row + 1}, ${cell.terrain}, ${Math.round(cell.energy * 100)} percent energy, ${Math.round(cell.hydration * 100)} percent hydration, ${contents}, ${plural(cell.imprints.length, "imprint")}. ${weatherLabel(weather)}, ${Math.round(weather.temperature)} degrees Celsius, ${sunlightPercent(weather.sunlight)} percent sunlight.${pool}${source}${landmark}${cache}${items}${match ? " " + match : ""}`;
}

function surfaceWaterPercent(cell: SimulationCell): number {
  return Math.round((cell.surfaceWater / MAX_SURFACE_WATER) * 100);
}

function itemNames(cell: SimulationCell): string[] {
  const { items } = cell;
  return items
    ? WORLD_ITEM_KINDS.filter((kind) => items[kind]).map((kind) => WORLD_ITEM_NAMES[kind])
    : [];
}

function cursorStartingKey(): string {
  return renderer.cellAtCenter(simulation).key;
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
  const description = coarsePointerQuery.matches
    ? `Hex map. ${selection}${cursor} Tap to select, drag to pan, pinch to zoom, and use the on-screen action buttons.`
    : `Hex map. ${selection}${cursor} Use arrow keys to move, Enter to select, A to seed, S to pulse, and D to clear.`;
  if (description !== lastCanvasDescription) {
    canvas.setAttribute("aria-label", description);
    lastCanvasDescription = description;
  }
}

function secondsForTicks(ticks: number): number {
  return Math.ceil((ticks * TICK_MS) / 1000);
}

function resourcePercent(amount: number): string {
  const percent = Math.round(amount * 100);
  return amount > 0 && percent === 0 ? "&lt;1%" : `${percent}%`;
}

function objectsMarkup(cell: SimulationCell): string {
  const { landmark, cachedEnergy, items } = cell;
  const rows: { name: string; description: string }[] = [];
  if (landmark) {
    rows.push({
      name: LANDMARK_NAMES[landmark],
      description:
        landmark === "outcrop"
          ? "Shields forms from heat and slows evaporation."
          : "Keeps the ground wetter.",
    });
  }
  if (cachedEnergy > 0) {
    rows.push({
      name: WORLD_OBJECT_NAMES.cache,
      description: `${resourcePercent(cachedEnergy)} stored energy${releasableCacheEnergy(cell) > 0 ? "" : " · Waiting for room in this hex."}`,
    });
  }
  if (items) {
    const notes = {
      fruit: items.fruit
        ? `${resourcePercent(items.fruit.hydration)} water · Dries in sunlight · Spoils in ${secondsForTicks(items.fruit.expiresAt - simulation.ticks)}s`
        : "",
      egg: items.egg ? `Gen ${items.egg.offspring.generation} · ${simulation.eggStatus(cell)}` : "",
      pod: "Drifts downhill in heavy rain or runoff. Opens in a wet basin.",
      husk: items.husk
        ? `${resourcePercent((items.husk.water ?? 0) / HUSK_WATER_CAPACITY)} full · Holds water and moistens dry soil`
        : "",
      litter: items.litter
        ? `${simulation.decompositionStatus(cell)} · ${resourcePercent(items.litter.energy)} energy and ${resourcePercent(items.litter.water)} water left`
        : "",
      saltCrust:
        "Thicker crusts slow growth and raise the water needs of eggs. Rain and pools dissolve the salt.",
    };
    for (const kind of WORLD_ITEM_KINDS) {
      if (items[kind]) rows.push({ name: WORLD_ITEM_NAMES[kind], description: notes[kind] });
    }
  }
  return rows.length
    ? `<ul class="selection-objects" aria-label="World objects">${rows.map(({ name, description }) => `<li><p><strong>${name}</strong> · ${description}</p></li>`).join("")}</ul>`
    : "";
}

function formMarkup(form: Thing, cell: SimulationCell): string {
  const { pollen, trade } = simulation.partnersFor(cell, form);
  const {
    phase,
    genome,
    generation,
    lineageNumber,
    storedEnergy,
    storedHydration,
    lastMove,
    decaysAt,
  } = form;
  const range = flightRange(genome);
  const phaseLabel = phase === "ready" ? "Mature" : phase === "growing" ? "Growing" : "Waiting";
  const pulseTicks = maturePulseRemaining(form, simulation.ticks);
  const reserves = [
    storedEnergy ? `${Math.round(storedEnergy * 100)}% energy` : "",
    storedHydration ? `${Math.round(storedHydration * 100)}% water` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const progress =
    phase === "waiting"
      ? `Growth starts in ${secondsForTicks(form.waitTicks - form.waitedTicks)}s`
      : phase === "growing"
        ? `${Math.floor(thingProgress(form) * 100)}% grown`
        : pulseTicks === undefined
          ? "Pulse timer starts on the next tick"
          : pulseTicks > 0
            ? `Pulses in ${secondsForTicks(pulseTicks)}s if uncollected`
            : "Already pulsed";
  return `
    <li class="selection-form" data-phase="${phase}">
      <div class="form-heading"><strong>${phaseLabel}</strong><span>Gen ${generation}</span></div>
      <p>${formBehaviorLabel(genome)} · ${progress}</p>
      <p>${specialization(form)}</p>
      ${form.pollenHue !== undefined ? `<p>Hybrid · Pollen ${Math.round(form.pollenHue) % 360}°</p>` : ""}
      ${pollen ? `<p>Pollen partner · ${pollen.site.column + 1}.${pollen.site.row + 1}</p>` : ""}
      ${trade ? `<p>Potential trade · ${trade.site.column + 1}.${trade.site.row + 1}</p>` : ""}
      ${phase === "ready" && decaysAt !== undefined ? `<p>Dies in ${secondsForTicks(decaysAt - simulation.ticks)}s if uncollected</p>` : ""}
      <p>Hue ${Math.round(genome.hue) % 360}° · Dormancy ${genome.dormancy.toFixed(2)}${lineageNumber === undefined ? "" : ` · Lineage ${lineageNumber}`}</p>
      ${range ? `<p>Can fly up to ${range} hexes</p>` : ""}
      ${lastMove ? `<p>${lastMove.mode === "flight" ? "Flew" : "Walked"} ${plural(lastMove.distance, "hex", "hexes")} · Used ${Math.round(lastMove.cost * 100)}% energy</p>` : ""}
      ${lastMove?.droppedEnergy ? `<p>Left an energy cache at ${lastMove.from.column + 1}.${lastMove.from.row + 1}</p>` : ""}
      ${reserves ? `<p>Stored ${reserves}</p>` : ""}
    </li>`;
}

function selectionMarkup(): InspectorMarkup {
  const cells = inspectedCell ? [inspectedCell] : selectedCells();
  if (cells.length === 0) {
    return {
      profile: "",
      details: "<p>Select a hex to see its resources, objects, and forms.</p>",
    };
  }

  const things = cells.reduce((total, cell) => total + cell.things.length, 0);
  const ready = cells.reduce(
    (total, cell) => total + cell.things.filter(({ phase }) => phase === "ready").length,
    0,
  );
  const imprints = cells.reduce((total, cell) => total + cell.imprints.length, 0);
  const singleCell = cells.length === 1 ? cells[0] : undefined;
  const buildableCells = cells.filter(({ buildable }) => buildable);
  const habitatCount = Math.max(1, buildableCells.length);
  const energy = Math.round(
    (buildableCells.reduce((total, cell) => total + cell.energy, 0) * 100) / habitatCount,
  );
  const hydration = Math.round(
    (buildableCells.reduce((total, cell) => total + cell.hydration, 0) * 100) / habitatCount,
  );
  const title = singleCell
    ? `Cell ${singleCell.column + 1}.${singleCell.row + 1}`
    : `${cells.length} cells`;
  const resourceMarkup = buildableCells.length
    ? `<div class="selection-resources">
      <div class="resource-meter">
        <div><span>${singleCell ? "Energy" : "Avg. energy"}</span><strong>${energy}%</strong></div>
        <div class="resource-track" aria-hidden="true"><span style="width:${energy}%"></span></div>
      </div>
      <div class="resource-meter hydration">
        <div><span>${singleCell ? "Hydration" : "Avg. hydration"}</span><strong>${hydration}%</strong></div>
        <div class="resource-track" aria-hidden="true"><span style="width:${hydration}%"></span></div>
      </div>
    </div>`
    : "";
  if (!singleCell) {
    const voidCells = cells.length - buildableCells.length;
    const generation = cells.reduce(
      (highest, cell) => Math.max(highest, ...cell.things.map((form) => form.generation)),
      0,
    );
    return {
      profile: `<h2>${title}</h2>`,
      details: `
      ${resourceMarkup}
      <dl class="selection-stats">
        <div><dt>Forms</dt><dd>${things}</dd></div>
        <div><dt>Mature</dt><dd>${ready}</dd></div>
        <div><dt>Imprints</dt><dd>${imprints}</dd></div>
        <div><dt>Max gen</dt><dd>${generation || "—"}</dd></div>
      </dl>
      ${voidCells ? `<p>${plural(voidCells, "void cell")} cannot be seeded or pulsed.</p>` : ""}`,
    };
  }

  const ecology = `${singleCell.terrain}${singleCell.generator ? " · source" : ""}`;
  const weather = simulation.weather.at(singleCell);
  const pool =
    singleCell.surfaceWater >= VISIBLE_SURFACE_WATER
      ? `<br>${WORLD_OBJECT_NAMES.pool} · ${surfaceWaterPercent(singleCell)}% full`
      : "";
  const { sending, receiving, contested, waterlogged } = simulation.inspectInteractions(singleCell);
  const links = [
    sending ? `Sending energy to ${plural(sending, "hex", "hexes")}` : "",
    receiving ? `Receiving energy from ${plural(receiving, "hex", "hexes")}` : "",
  ].filter(Boolean);
  const hint = inspectedCell
    ? "Select this hex to use Cell Actions here."
    : !singleCell.buildable
      ? "Void cells cannot be seeded or pulsed."
      : singleCell.generator
        ? "Pulse this source to release a mote."
        : things === 0
          ? armedSpecimen !== undefined
            ? "Choose Plant to grow a copy."
            : "Seed this cell to grow a form."
          : "";
  return {
    profile: `
      <h2>${title}</h2>
      <span class="terrain-label" data-terrain="${singleCell.terrain}">${ecology}</span>`,
    details: `
    ${matchDetails(singleCell)}
    ${resourceMarkup}
    <p class="selection-weather"><strong>${weatherLabel(weather)}</strong> · ${Math.round(weather.temperature)}°C · ${sunlightPercent(weather.sunlight)}% light<br>${Math.round(weather.cover * 100)}% cloud cover · ${Math.round(weather.vapor * 100)}% cloud water${pool}</p>
    ${objectsMarkup(singleCell)}
    ${things ? `<ul class="selection-forms" aria-label="Forms">${singleCell.things.map((form) => formMarkup(form, singleCell)).join("")}</ul>` : ""}
    ${hint ? `<p>${hint}</p>` : ""}
    ${imprints > 0 ? `<p>${plural(imprints, "imprint")}</p>` : ""}
    ${links.length ? `<p class="energy-links">${links.join(" · ")}</p>` : ""}
    ${contested ? "<p>Growing forms compete for energy.</p>" : ""}
    ${waterlogged ? "<p>Deep water slows growing forms.</p>" : ""}
    `,
  };
}

function unitTitle({ kind, entity }: MovingUnit): string {
  const serial = Number(entity.id.split("-").at(-1));
  const name = kind === "roamer" ? "Roamer" : "Mote";
  return serial > 0 ? `${name} #${serial}` : name;
}

function unitMarkup(target: MovingUnit, cell: SimulationCell): InspectorMarkup {
  const location = `Hex ${cell.column + 1}.${cell.row + 1}`;
  const profile = `<h2>${unitTitle(target)}</h2><span>${location}</span>`;
  if (target.kind === "roamer") {
    const { entity: form } = target;
    const { growthRate, metabolism, spread } = form.genome;
    return {
      profile,
      details: `
      <ul class="selection-forms" aria-label="Specimen details">${formMarkup(form, cell)}</ul>
      <dl class="selection-stats">
        <div><dt>Growth rate</dt><dd>${growthRate.toFixed(2)}</dd></div>
        <div><dt>Metabolism</dt><dd>${metabolism.toFixed(2)}</dd></div>
        <div><dt>Spread</dt><dd>${Math.round(spread * 100)}%</dd></div>
      </dl>`,
    };
  }
  const { hue, age, lifespan, payload, moveEvery, carriedDormancy } = target.entity;
  return {
    profile,
    details: `
    <dl class="selection-stats mote-stats">
      <div><dt>Time left</dt><dd>${secondsForTicks(lifespan - age)}s</dd></div>
      <div><dt>Hue</dt><dd>${Math.round(hue)}°</dd></div>
      <div><dt>Energy strength</dt><dd>${payload.toFixed(2)}</dd></div>
      <div><dt>Hop interval</dt><dd>${(moveEvery * TICK_MS) / 1000}s</dd></div>
    </dl>
    <p>${carriedDormancy === undefined ? "Can pick up dormancy from a form it visits." : `Carries dormancy ${carriedDormancy.toFixed(2)}.`}</p>`,
  };
}

function renderCellUnits(cell?: SimulationCell): void {
  const units: MovingUnit[] = [];
  if (cell) {
    for (const form of cell.things) {
      if (formBehavior(form.genome) === "roaming") units.push({ kind: "roamer", entity: form });
    }
    for (const mote of simulation.motes) {
      if (mote.key === cell.key) units.push({ kind: "mote", entity: mote });
    }
  }
  if (
    units.length === listedUnits.length &&
    units.every(({ entity }, index) => entity === listedUnits[index]?.entity)
  )
    return;
  const focusIndex = Array.from(cellUnitList.children).findIndex((item) =>
    item.contains(document.activeElement),
  );
  const focusedUnit = listedUnits[focusIndex]?.entity;
  const buttons = units.map((unit) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.className = "hud-button";
    button.type = "button";
    button.textContent = unitTitle(unit);
    button.setAttribute("aria-label", `Inspect ${button.textContent}`);
    button.addEventListener("click", () => {
      const current = inspectorCell();
      if (current) openInspection(current, unit);
    });
    item.append(button);
    return item;
  });
  listedUnits = units;
  cellUnitList.replaceChildren(...buttons);
  cellUnits.hidden = units.length === 0;
  if (focusedUnit) {
    const index = units.findIndex(({ entity }) => entity === focusedUnit);
    const focusTarget = buttons[index]?.querySelector("button") ?? selectionContent;
    focusTarget.focus({ preventScroll: true });
  }
}

function renderCellActivity(cell?: SimulationCell): void {
  if (!cell?.buildable) {
    if (cellActivityPanel.contains(document.activeElement)) {
      inspectorSummary.focus({ preventScroll: true });
    }
    cellActivityPanel.hidden = true;
    return;
  }
  cellActivityPanel.hidden = false;
  if (!cellActivityPanel.open) return;
  const events = cellActivity.recent(cell);
  const markup = events
    ? `<ol role="list">${events.map((event) => `<li><span class="activity-tick">Tick ${event.tick}</span><span>${describeCellEvent(event, cell)}</span></li>`).join("")}</ol>`
    : "<p>No recent activity in this hex.</p>";
  if (markup === lastActivityMarkup) return;
  cellActivityContent.innerHTML = markup;
  lastActivityMarkup = markup;
}

function renderSelection(): void {
  const cell = inspectorCell();
  const subject = inspectedUnit?.entity.id ?? cell?.key ?? "";
  const singleHex = inspectedUnit ? undefined : cell;
  renderCellUnits(singleHex);
  renderCellActivity(singleHex);
  const { profile, details } =
    inspectedUnit && cell ? unitMarkup(inspectedUnit, cell) : selectionMarkup();
  if (profile !== lastSelectionProfile) {
    selectionProfile.innerHTML = profile;
    lastSelectionProfile = profile;
  }
  if (details !== lastSelectionMarkup) {
    selectionDetails.innerHTML = details;
    lastSelectionMarkup = details;
  }
  if (subject !== lastInspectorSubject) {
    selectionContent.scrollTop = 0;
    lastInspectorSubject = subject;
  }
}

function queueCameraRedraw(): void {
  boardDirty = true;
  overviewDirty = true;
  queueFrame();
}

function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

let meterTimer: number | undefined;
function decibels(level?: number): string {
  if (level === undefined) return "–";
  return level > 0 ? `${Math.round(20 * Math.log10(level))} dB` : "−∞ dB";
}

function updateAudioStats(): void {
  const { voices, maxVoices, layers, maxLayers, skipped, dropped, levels } = sound.readStats();
  setText(soundVoices, `${voices}/${maxVoices}`);
  setText(soundLayers, `${layers}/${maxLayers}`);
  setText(soundSkipped, String(skipped));
  setText(soundDropped, String(dropped));
  setText(soundPeak, decibels(levels?.peak));
  setText(soundRms, decibels(levels?.rms));
}

// Keep the meter responsive to commands even while the world clock is paused.
function syncAudioMeter(): void {
  if (gameActive && statsPanel.open && showControlsButton.hidden && !document.hidden) {
    if (meterTimer === undefined) {
      updateAudioStats();
      meterTimer = window.setInterval(updateAudioStats, 150);
    }
  } else if (meterTimer !== undefined) {
    window.clearInterval(meterTimer);
    meterTimer = undefined;
    sound.stopMeter();
  }
}
statsPanel.addEventListener("toggle", syncAudioMeter);

function updateOverview(): void {
  const percent = renderer.camera.zoomPercent;
  const zoom = coarsePointerQuery.matches ? `${(percent / 100).toFixed(1)}×` : `${percent}%`;
  setText(zoomValue, zoom);
  if (!overviewPanel.hidden && showControlsButton.hidden) {
    renderer.drawOverview(
      overviewCanvas,
      simulation,
      overviewSize.width > 0 && overviewSize.height > 0 ? overviewSize : undefined,
    );
  }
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

function setMapLayer(layer: MapLayer): void {
  sound.playUI("click");
  mapLayerSelect.value = layer;
  hydrationLegend.hidden = layer !== "hydration";
  weatherLegend.hidden = layer !== "weather";
  const legend =
    layer === "weather" ? weatherLegend : layer === "hydration" ? hydrationLegend : null;
  canvas.setAttribute("aria-describedby", legend ? `map-help ${legend.id}` : "map-help");
  if (legend) overviewCanvas.setAttribute("aria-describedby", legend.id);
  else overviewCanvas.removeAttribute("aria-describedby");
  renderer.setMapLayer(layer);
  queueCameraRedraw();
  showToast(`${mapLayerSelect.selectedOptions[0]!.text} view.`);
}

function toggleMapLayer(layer: "hydration" | "weather"): void {
  setMapLayer(mapLayerSelect.value === layer ? "terrain" : layer);
}

function seedCapacity(population?: number): number {
  return Math.max(0, MAX_WORLD_THINGS - (population ?? simulation.thingCount));
}

function syncCellActions(population?: number): void {
  const cells = inspectedCell ? [] : selectedCells();
  const single = cells.length === 1 ? cells[0] : undefined;
  const hasTargets = cells.length > 0;
  if (
    !hasTargets &&
    (document.activeElement === dismissSelection || actionButtons.contains(document.activeElement))
  )
    canvas.focus();
  dismissSelection.hidden = actionButtons.hidden = !hasTargets;
  const heading = hasTargets ? "Cell Actions" : inspectedCell ? "Inspecting" : "Select a hex";
  if (cellActionsHeading.textContent !== heading) cellActionsHeading.textContent = heading;
  const target = inspectedCell
    ? "Viewing only"
    : single
      ? `Cell ${single.column + 1}.${single.row + 1}`
      : cells.length > 0
        ? `${cells.length} selected`
        : "to seed or pulse";
  if (cellActionTarget.textContent !== target) cellActionTarget.textContent = target;
  for (const { button, label, count, accepts, limit } of cellActions) {
    let eligible = 0;
    for (const cell of cells) if (accepts(cell)) eligible += 1;
    const available = eligible && limit ? Math.min(eligible, limit(population)) : eligible;
    const text = cells.length > 1 ? `${available}/${cells.length}` : "";
    if (count.textContent !== text) count.textContent = text;
    count.hidden = !text;
    const accessibleLabel = label.textContent;
    const name = text
      ? `${accessibleLabel}, ${available} of ${cells.length} cells`
      : accessibleLabel;
    if (button.getAttribute("aria-label") !== name) button.setAttribute("aria-label", name);
    if (available === 0 && document.activeElement === button) {
      cellActionsHeading.focus({ preventScroll: true });
    }
    button.disabled = available === 0;
  }
}

function syncSelection(population?: number): void {
  if (inspectedUnit && inspectedCell) {
    const { kind, entity } = inspectedUnit;
    inspectedCell =
      kind === "roamer"
        ? simulation.locateForm(entity, inspectedCell)
        : simulation.motes.includes(entity)
          ? simulation.cellAt(entity.key)
          : undefined;
    if (!inspectedCell) {
      showToast(`${unitTitle(inspectedUnit)} left the world.`);
      mapAnnouncer.textContent = statusToast.textContent;
      inspectedUnit = undefined;
      hoveredKey = keyboardMode ? cursorStartingKey() : null;
    }
  }
  const count = simulation.selectedKeys.size;
  const cell = inspectorCell();
  const label = inspectedUnit
    ? `Viewing ${unitTitle(inspectedUnit)}`
    : cell
      ? `${inspectedCell ? "Viewing" : "Cell"} ${cell.column + 1}.${cell.row + 1}`
      : count === 0
        ? "No selection"
        : `${plural(count, "cell")} selected`;
  if (selectionStatus.textContent !== label) selectionStatus.textContent = label;
  selectionStatus.classList.toggle("armed", !inspectedCell && count > 0);
  selectionStatus.classList.toggle("viewing", Boolean(inspectedCell));
  const active = document.activeElement;
  if (
    (!inspectedCell &&
      (active === nextObjectButton ||
        active === selectInspectedButton ||
        (count === 0 && active === deselectButton))) ||
    (!inspectedUnit && active === locateUnitButton)
  ) {
    inspectorSummary.focus({ preventScroll: true });
  }
  const dismissLabel = inspectedCell ? "Stop viewing" : "Deselect cells";
  if (deselectButton.textContent !== dismissLabel) deselectButton.textContent = dismissLabel;
  deselectButton.hidden = !inspectedCell && count === 0;
  nextObjectButton.hidden = !inspectedCell;
  locateUnitButton.hidden = !inspectedUnit;
  selectInspectedButton.hidden = !inspectedCell;
  if (!inspectedCell && count === 0) {
    if (inspector.contains(document.activeElement)) canvas.focus();
    inspector.open = false;
    inspector.hidden = true;
  } else inspector.hidden = false;
  if (inspector.open) renderSelection();
  syncCellActions(population);
  updateCanvasDescription();
  boardDirty = true;
  queueFrame();
}

function syncInterface(): void {
  const stats = simulation.worldStats;
  setText(sampleCount, String(simulation.samples).padStart(3, "0"));
  setText(worldSeed, simulation.seedLabel);
  setText(thingCount, String(stats.forms));

  setText(moteCount, String(simulation.motes.length));
  setText(sourceCount, String(stats.sources));
  setText(energyValue, `${Math.round(stats.averageEnergy * 100)}%`);
  const sourcePhase = simulation.energyPhase === "surge" ? "Surge" : "Lull";
  setText(cycleValue, `${sourcePhase} ${Math.ceil(simulation.energyPhaseRemaining / 1000)}s`);
  if (cycleValue.dataset.phase !== simulation.energyPhase)
    cycleValue.dataset.phase = simulation.energyPhase;
  setText(tickCount, String(simulation.ticks).padStart(5, "0"));
  clockIndicator.classList.toggle("paused", simulation.paused);
  setText(clockLabel, simulation.paused ? "Resume" : "Pause");
  const pauseTitle = simulation.paused ? "Resume the world clock" : "Pause the world clock";
  if (pauseButton.title !== pauseTitle) pauseButton.title = pauseTitle;
  const pausedAttr = String(simulation.paused);
  if (pauseButton.getAttribute("aria-pressed") !== pausedAttr)
    pauseButton.setAttribute("aria-pressed", pausedAttr);
  if (armedSpecimen !== undefined) {
    const specimen = simulation.specimens.find((s) => s.number === armedSpecimen);
    if (!specimen) armSpecimen();
    else
      plantingMatches =
        stats.forms < MAX_WORLD_THINGS ? simulation.plantingMatches(specimen.form) : new Map();
  }
  const count = plantingMatches?.size ?? stats.ready;
  setText(readyCount, String(count));
  findReadyButton.disabled = count === 0;
  syncSelection(stats.forms);
  if (cellHint.classList.contains("visible")) refreshCellHint();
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
  finishSelection(cell);
}

function finishSelection(cell: SimulationCell): void {
  inspectedCell = undefined;
  inspectedUnit = undefined;
  const selected = simulation.selectedKeys.has(cell.key);
  sound.playUI(selected ? "select" : "deselect");
  if (!reducedMotionQuery.matches && selected) {
    renderer.highlightSelection(cell.key, performance.now());
  }
  syncSelection();
}

function deselectCells(): void {
  if (inspectedCell || simulation.selectedKeys.size > 0) sound.playUI("deselect");
  inspectedCell = undefined;
  inspectedUnit = undefined;
  simulation.clearSelection();
  syncSelection();
}

function stopViewing(): void {
  if (!inspectedCell) return;
  inspectedCell = undefined;
  inspectedUnit = undefined;
  hoveredKey = null;
  syncSelection();
}

function moveKeyboardCursor(key: keyof typeof arrowDirections, pan: boolean): void {
  const startingKey = inspectedCell?.key;
  stopViewing();
  const [horizontal, vertical] = arrowDirections[key];
  keyboardMode = true;
  if (pan) {
    renderer.panBy((-horizontal * canvas.clientWidth) / 3, (-vertical * canvas.clientHeight) / 3);
    hoveredKey = cursorStartingKey();
  } else {
    const current = simulation.cellAt(startingKey ?? hoveredKey ?? cursorStartingKey())!;
    hoveredKey = current.key;
    const destination = simulation.cellAt({
      column: current.column + horizontal,
      row: current.row + vertical,
    });
    if (destination) {
      sound.playUI("move");
      hoveredKey = destination.key;
      renderer.keepCellInView(destination);
    }
  }
  queueCameraRedraw();
  updateCanvasDescription();
  announceCursor();
}

function armSpecimen(number?: number): void {
  armedSpecimen = number;
  lastMatchIndex = undefined;
  plantingMatches = undefined;
  finderLabel.textContent = number === undefined ? "Find mature" : "Find match";
  findReadyButton.title =
    number === undefined
      ? "Center the camera on the next mature form"
      : "Find an empty hex near a potential pollen or trade partner";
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

// Only primary successful events contribute to the command's audible center.
// A collection can also scatter seeds, and a pulse can release motes.
let command: { action: CellAction; x: number; y: number } | undefined;

function performAction(action: CellAction, apply: () => number): number {
  const center = { action, x: 0, y: 0 };
  command = center;
  let count: number;
  try {
    count = apply();
  } finally {
    command = undefined;
  }
  if (count > 0) {
    if (action === "seed") armSpecimen();
    renderer.invalidateWorld();
    sound.playWorld(renderer.camera.zoomFraction, action, {
      x: center.x / count,
      y: center.y / count,
    });
  } else sound.playUI("blocked");
  syncInterface();
  return count;
}

function runSeedAction(keys = actionKeys()): void {
  if (keys.length === 0) return;
  const specimen = armedSpecimen;
  const seeded = performAction("seed", () => simulation.seedCells(keys, specimen));
  const limit = seeded < keys.length && simulation.thingCount >= MAX_WORLD_THINGS;
  if (seeded === 0) {
    showToast(limit ? "World population limit reached." : "No room to plant in these cells.");
    return;
  }
  const result =
    specimen === undefined
      ? `Seeded ${plural(seeded, "form")}.`
      : `Planted specimen ${specimen} in ${plural(seeded, "cell")}.`;
  showToast(limit ? `${result} World population limit reached.` : result);
}

function runClearAction(keys = actionKeys()): void {
  if (keys.length === 0) return;
  const cleared = performAction("clear", () => simulation.clearCells(keys));
  showToast(
    cleared > 0 ? `Cleared ${plural(cleared, "cell")}.` : "No forms, eggs, or imprints to clear.",
  );
}

function runPulseAction(keys = actionKeys()): void {
  if (keys.length === 0) return;
  const pulsed = performAction("pulse", () => simulation.pulseCells(keys));
  showToast(pulsed > 0 ? `Pulsed ${plural(pulsed, "cell")}.` : "Void cells cannot be pulsed.");
}

function runCollectAction(keys: string[]): void {
  const collected = performAction("collect", () => simulation.collectCells(keys));
  showToast(
    collected === 1
      ? `Collected specimen ${simulation.samples}.`
      : collected > 0
        ? `Collected ${collected} specimens.`
        : "No mature forms in the selection.",
  );
}

function runReleaseCacheAction(keys: string[]): void {
  const released = performAction("cache-release", () => simulation.releaseCaches(keys));
  showToast(
    released > 0
      ? `Released energy from ${plural(released, "cache")}.`
      : "No cache energy can be released here.",
  );
}

function togglePause(): void {
  simulation.setPaused(!simulation.paused);
  if (simulation.paused) sound.setAmbience();
  sound.playUI(simulation.paused ? "pause" : "resume");
  resetFrameClock();
  if (simulation.paused) fpsValue.textContent = "–";
  syncInterface();
  showToast(simulation.paused ? "World paused." : "World resumed.");
}

function startWorld(saved?: SavedGame): void {
  simulation = saved ? Simulation.restore(saved.simulation) : new Simulation();
  renderer.clearEvents();
  cellActivity.clear();
  cellActivityPanel.open = false;
  lastInspectorSubject = undefined;
  lastSelectionProfile = "";
  lastSelectionMarkup = "";
  lastActivityMarkup = "";
  listedUnits = [];
  cellUnitList.replaceChildren();
  cellUnits.hidden = true;
  simulation.onEvent = (kind, cell, target, form) => {
    cellActivity.record(kind, simulation.ticks, cell, target);
    const position = renderer.showEvent(kind, cell, eventFrameTime || performance.now(), target);
    if (command) {
      if (command.action === kind) {
        const { x, y } = position ?? renderer.relativePosition(cell);
        command.x += x;
        command.y += y;
      }
    } else if (position)
      sound.observe(kind, position, reducedMotionQuery.matches ? 0 : position.delayMs, form);
  };
  armSpecimen();
  hoveredKey = null;
  lastReadyIndex = undefined;
  lastFindCell = undefined;
  inspectedCell = undefined;
  inspectedUnit = undefined;
  objectTypeSelect.value = "";
  keyboardMode = false;
  multiSelectMode = false;
  statsPanel.open = false;
  sound.resetStats();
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

function setControlsHidden(hidden: boolean): void {
  game.classList.toggle("board-only", hidden);
  showControlsButton.hidden = !hidden;
  syncAudioMeter();
  canvas.focus({ preventScroll: true });
  queueCameraRedraw();
}

showControlsButton.addEventListener("click", () => {
  setControlsHidden(false);
  sound.playUI("open");
});

function pauseGame(): void {
  sound.silence();
  sound.playUI("open");
  if (!showControlsButton.hidden) setControlsHidden(false);
  gameActive = false;
  syncAudioMeter();
  stopFrames();
  drawWorld(performance.now());
}

function resumeGame(): void {
  gameActive = true;
  syncAudioMeter();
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
  refreshCellHint();
  if (boardDirty) queueFrame();
}

function refreshCellHint(): void {
  const cell = hoveredKey ? simulation.cellAt(hoveredKey) : undefined;
  let text = "";
  if (cell) {
    const details = [`Cell ${cell.column + 1}.${cell.row + 1}`, cell.terrain];
    const match = matchHint(cell);
    if (match) details.push(match);
    if (collectibleForm(cell)) details.push("mature");
    else if (cell.generator) details.push("source");
    else if (cell.things.length) details.push("form");
    if (cell.landmark) details.push(LANDMARK_NAMES[cell.landmark]);
    if (cell.cachedEnergy > 0) details.push(WORLD_OBJECT_NAMES.cache);
    if (cell.surfaceWater >= VISIBLE_SURFACE_WATER) details.push("surface pool");
    details.push(...itemNames(cell));
    if (cell.buildable && details.length === 2) details.push("empty");
    text = details.join(" · ");
  }
  if (cellHint.textContent !== text) cellHint.textContent = text;
  cellHint.classList.toggle("visible", Boolean(cell));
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
      zoomAt(nextPinch.distance / pinchGesture.distance, nextPinch.midpoint, performance.now());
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

  if (
    !cancelled &&
    !contact.moved &&
    !contact.suppressTap &&
    Math.hypot(point.x - contact.startPoint.x, point.y - contact.startPoint.y) <= 8
  ) {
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
      deselectCells();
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
    startPoint: point,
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
      deselectCells();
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

  continueDrag(interaction, point);
});

function continueDrag(interaction: PointerInteraction, point: Point): void {
  const previous = interaction.lastPoint;
  if (previous.x === point.x && previous.y === point.y) return;
  interaction.lastPoint = point;
  if (interaction.mode === "pan") {
    const start = interaction.moved ? previous : interaction.startPoint;
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    if (!interaction.moved && Math.hypot(dx, dy) <= 3) return;
    interaction.moved = true;
    renderer.panBy(dx, dy);
    queueCameraRedraw();
    return;
  }

  const dragMode = interaction.selectionMode === "toggle" ? "toggle" : "add";
  let last: SimulationCell | undefined;
  for (const cell of renderer.cellsAlongDrag(simulation, previous, point)) {
    if (interaction.seenKeys.has(cell.key)) continue;
    interaction.seenKeys.add(cell.key);
    simulation.selectCell(cell.key, dragMode);
    last = cell;
  }
  // Update the inspector and selection cue only once per pointer event.
  if (last) finishSelection(last);
}

function finishPointer(event: PointerEvent, cancelled = false): void {
  if (touchContacts.has(event.pointerId)) {
    finishTouch(event, cancelled);
    return;
  }
  const interaction = pointerInteraction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  if (!cancelled) continueDrag(interaction, pointFor(event));
  if (!cancelled && interaction.mode === "pan" && interaction.button === 2 && !interaction.moved) {
    deselectCells();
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
      zoomAt(Math.exp(zoom), point, performance.now());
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
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      moveKeyboardCursor(event.key, event.shiftKey);
      return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    hoveredKey = inspectedCell?.key ?? hoveredKey ?? cursorStartingKey();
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
  if (
    !gameActive ||
    event.target instanceof HTMLSelectElement ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return;
  switch (event.key.toLowerCase()) {
    case "f":
      if (!event.repeat) {
        sound.playUI(showControlsButton.hidden ? "back" : "open");
        setControlsHidden(showControlsButton.hidden === true);
      }
      break;
    case "x":
      if (!event.repeat && !dismissSelection.hidden) dismissSelection.click();
      break;
    case "c":
      if (!event.repeat) collectButton.click();
      break;
    case "i":
      if (!showControlsButton.hidden) setControlsHidden(false);
      if (!event.repeat && !inspector.hidden) inspectorSummary.click();
      break;
    case "m":
      if (!showControlsButton.hidden) setControlsHidden(false);
      if (!event.repeat) overviewToggle.click();
      break;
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
    case "h":
      if (!event.repeat) toggleMapLayer("hydration");
      break;
    case "w":
      if (!event.repeat) toggleMapLayer("weather");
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
  syncAudioMeter();
  if (!gameActive) return;
  if (document.hidden) stopFrames();
  else {
    resetFrameClock();
    queueCameraRedraw();
  }
});
inspector.addEventListener("toggle", () => {
  if (!inspector.open) {
    stopViewing();
    return;
  }
  if (compactCameraQuery.matches) setOverviewOpen(false);
  renderSelection();
});
cellActivityPanel.addEventListener("toggle", () => {
  if (inspector.open && cellActivityPanel.open) {
    renderCellActivity(inspectedUnit ? undefined : inspectorCell());
  }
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

for (const { button, run } of cellActions) {
  button.addEventListener("click", () => run(actionKeys()));
}
dismissSelection.addEventListener("click", deselectCells);
deselectButton.addEventListener("click", () => {
  if (inspectedCell) {
    sound.playUI("back");
    stopViewing();
  } else deselectCells();
});
selectInspectedButton.addEventListener("click", () => {
  if (inspectedCell) selectCell(inspectedCell, "replace");
});
specimenButton.addEventListener("click", () => {
  sound.playUI("deselect");
  if (lastMatchIndex !== undefined && lastMatchIndex === inspectedCell?.index) stopViewing();
  armSpecimen();
  syncInterface();
  canvas.focus();
});
pauseButton.addEventListener("click", togglePause);

function zoomAt(factor: number, point: Point, time?: number): void {
  if (renderer.zoomAt(factor, point, time)) sound.playUI(factor > 1 ? "zoomIn" : "zoomOut");
}

function zoomFromCenter(factor: number): void {
  zoomAt(factor, { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 });
  queueCameraRedraw();
}

zoomOutButton.addEventListener("click", () => zoomFromCenter(0.82));
zoomInButton.addEventListener("click", () => zoomFromCenter(1.22));
function resetCamera(): void {
  sound.playUI("click");
  stopViewing();
  renderer.resetCamera();
  hoveredKey = keyboardMode ? cursorStartingKey() : null;
  queueCameraRedraw();
  updateCanvasDescription();
  showToast("Camera centered.");
}

function centerOnCell(coordinate: HexCoordinate): void {
  sound.playUI("click");
  renderer.centerOn(coordinate);
  hoveredKey = hexKey(coordinate);
  queueCameraRedraw();
  updateCanvasDescription();
  announceCursor();
}

function matchPriority(match: PlantingMatch): number {
  return match.pollen && match.trade ? 1 : 0;
}

function findPlantingSite(): void {
  if (!plantingMatches?.size) {
    sound.playUI("blocked");
    showToast("No matching sites right now.");
    return;
  }
  const options = [...plantingMatches.values()];
  options.sort((a, b) => matchPriority(b) - matchPriority(a) || a.site.index - b.site.index);
  const next = options.findIndex((match) => match.site.index === lastMatchIndex) + 1;
  const cell = (options[next] ?? options[0]!).site;
  openInspection(cell);
  lastMatchIndex = cell.index;
  mapAnnouncer.textContent = `Cell ${cell.column + 1}.${cell.row + 1}. ${matchHint(cell)}. Choose Select hex to plant here.`;
}

findReadyButton.addEventListener("click", (event) => {
  if (plantingMatches) {
    findPlantingSite();
    return;
  }
  const cell = simulation.nextReadyCell(lastReadyIndex ?? renderer.cellAtCenter(simulation).index);
  if (!cell) return;
  stopViewing();
  lastReadyIndex = cell.index;
  if (compactCameraQuery.matches) inspector.open = false;
  if (event.detail === 0) {
    keyboardMode = true;
    canvas.focus({ preventScroll: true });
  }
  centerOnCell(cell);
  showToast(`Mature form at ${cell.column + 1}.${cell.row + 1}.`);
});

function isWorldObjectKind(value: string): value is WorldObjectKind {
  return Object.hasOwn(WORLD_OBJECT_NAMES, value);
}

function isWeatherFindCondition(value: string): value is WeatherFindCondition {
  return Object.hasOwn(WEATHER_FIND_OPTIONS, value);
}

const objectsGroup = document.createElement("optgroup");
objectsGroup.label = "Objects";
for (const [kind, name] of Object.entries(WORLD_OBJECT_NAMES)) {
  objectsGroup.append(new Option(name, kind));
}
const weatherGroup = document.createElement("optgroup");
weatherGroup.label = "Weather";
for (const [kind, name] of Object.entries(WEATHER_FIND_OPTIONS)) {
  weatherGroup.append(new Option(name, kind));
}
const unitsGroup = document.createElement("optgroup");
unitsGroup.label = "Moving units";
unitsGroup.append(new Option("Roaming specimen", "roamer"), new Option("Mote", "mote"));
objectTypeSelect.append(unitsGroup, objectsGroup, weatherGroup);
objectTypeSelect.addEventListener("change", () => {
  sound.playUI("click");
  lastFindCell = undefined;
});

function openInspection(cell: SimulationCell, unit?: MovingUnit): void {
  lastMatchIndex = undefined;
  inspectedCell = cell;
  inspectedUnit = unit;
  centerOnCell(cell);
  inspector.open = true;
  syncSelection();
  if (!inspectedCell) return;
  selectionContent.scrollTop = 0;
  if (compactCameraQuery.matches) setOverviewOpen(false);
  nextObjectButton.focus({ preventScroll: true });
  mapAnnouncer.textContent = `Viewing ${unit ? `${unitTitle(unit)} at ` : ""}cell ${cell.column + 1}.${cell.row + 1}.`;
}

function findNextUnit(kind: MovingUnit["kind"]): void {
  const origin = inspectedCell ?? renderer.cellAtCenter(simulation);
  if (kind === "roamer") {
    const previous = inspectedUnit?.kind === "roamer" ? inspectedUnit.entity : undefined;
    const match = simulation.nextRoamingForm(origin, previous);
    if (match) openInspection(match.cell, { kind, entity: match.form });
    else {
      sound.playUI("blocked");
      showToast("No roaming specimens right now.");
    }
    return;
  }
  const previous =
    inspectedUnit?.kind === "mote" ? simulation.motes.indexOf(inspectedUnit.entity) : -1;
  if (previous >= 0) {
    const mote = simulation.motes[(previous + 1) % simulation.motes.length]!;
    const cell = simulation.cellAt(mote.key);
    if (cell) openInspection(cell, { kind, entity: mote });
    return;
  }
  let closest: { cell: SimulationCell; mote: Mote } | undefined;
  let distance = Infinity;
  for (const mote of simulation.motes) {
    const cell = simulation.cellAt(mote.key);
    if (!cell) continue;
    const candidate = hexDistance(origin, cell);
    if (candidate >= distance) continue;
    closest = { cell, mote };
    distance = candidate;
  }
  if (closest) openInspection(closest.cell, { kind, entity: closest.mote });
  else {
    sound.playUI("blocked");
    showToast("No motes right now.");
  }
}

function findNextMatch(value: string): void {
  if (value === "roamer" || value === "mote") {
    findNextUnit(value);
    return;
  }
  const origin = lastFindCell ?? renderer.cellAtCenter(simulation);
  const weather = isWeatherFindCondition(value) ? value : undefined;
  const cell = weather
    ? simulation.nextWeatherCell(origin, weather)
    : simulation.nextObjectCell(origin.index, isWorldObjectKind(value) ? value : undefined);
  if (!cell) {
    sound.playUI("blocked");
    showToast(
      weather
        ? `No ${WEATHER_LABELS[weather].toLowerCase()} right now.`
        : "No matching objects right now.",
    );
    return;
  }
  lastFindCell = cell;
  openInspection(cell);
  if (weather)
    mapAnnouncer.textContent = `${weatherLabel(simulation.weather.at(cell))} at cell ${cell.column + 1}.${cell.row + 1}.`;
}

findObjectButton.addEventListener("click", () => findNextMatch(objectTypeSelect.value));
nextObjectButton.addEventListener("click", () => {
  if (lastMatchIndex !== undefined && lastMatchIndex === inspectedCell?.index) findPlantingSite();
  else findNextMatch(inspectedUnit?.kind ?? objectTypeSelect.value);
});
locateUnitButton.addEventListener("click", () => {
  if (!inspectedCell || !inspectedUnit) return;
  centerOnCell(inspectedCell);
  showToast(`${unitTitle(inspectedUnit)} at ${inspectedCell.column + 1}.${inspectedCell.row + 1}.`);
});

cameraResetButton.addEventListener("click", resetCamera);
selectionModeButton.addEventListener("click", () => {
  multiSelectMode = !multiSelectMode;
  sound.playUI(multiSelectMode ? "select" : "deselect");
  selectionModeButton.setAttribute("aria-pressed", String(multiSelectMode));
  showToast(multiSelectMode ? "Multi-select on." : "Multi-select off.");
});

setOverviewOpen(!compactCameraQuery.matches);
for (const color of HYDRATION_COLORS) {
  const band = document.createElement("span");
  band.style.backgroundColor = color;
  hydrationScale.append(band);
}
for (const { label, color } of Object.values(WEATHER_SWATCHES)) {
  const item = document.createElement("li");
  const swatch = document.createElement("span");
  swatch.style.backgroundColor = color;
  item.append(swatch, label);
  weatherLegend.append(item);
}
mapLayerSelect.addEventListener("change", () => {
  const layer = mapLayerSelect.value;
  if (layer === "terrain" || layer === "hydration" || layer === "weather") setMapLayer(layer);
});
compactCameraQuery.addEventListener("change", () => {
  if (compactCameraQuery.matches) setOverviewOpen(false);
});
reducedMotionQuery.addEventListener("change", () => {
  boardDirty = true;
  queueFrame();
});
overviewToggle.addEventListener("click", () => {
  const open = overviewPanel.hidden === true;
  sound.playUI(open ? "open" : "back");
  if (open && compactCameraQuery.matches) inspector.open = false;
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
  stopViewing();
  centerOnCell({ column, row });
  if (compactCameraQuery.matches) setOverviewOpen(false);
  showToast(`Camera at ${column + 1}.${row + 1}.`);
});
overviewCanvas.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      event.preventDefault();
      moveKeyboardCursor(event.key, true);
      break;
    case "Enter":
    case " ":
      event.preventDefault();
      resetCamera();
      break;
  }
});

const resizeObserver = new ResizeObserver(() => {
  if (game.hidden || !renderer.resize(simulation)) return;
  resetInput();
  queueCameraRedraw();
  drawWorld(performance.now());
});
resizeObserver.observe(canvasWrap);
const overviewResizeObserver = new ResizeObserver(([entry]) => {
  if (!entry) return;
  const { width, height } = entry.contentRect;
  if (width === overviewSize.width && height === overviewSize.height) return;
  overviewSize = { width, height };
  if (gameActive && !overviewPanel.hidden && width > 0 && height > 0) {
    overviewDirty = true;
    queueFrame();
  }
});
overviewResizeObserver.observe(overviewCanvas);

function drawWorld(time: number): void {
  renderer.draw(
    simulation,
    hoveredKey,
    time,
    inspectedCell?.key,
    inspectedUnit?.entity,
    reducedMotionQuery.matches,
    plantingMatches,
  );
  boardDirty = false;
  if (overviewDirty) updateOverview();
}

function frame(time: number): void {
  frameId = 0;
  const elapsed = Math.min(1000, Math.max(0, time - previousFrame));
  previousFrame = time;
  eventFrameTime = time;
  let processedTicks: number;
  try {
    processedTicks = simulation.advance(elapsed);
  } finally {
    eventFrameTime = 0;
  }
  if (processedTicks > 0) {
    const { zoomFraction } = renderer.camera;
    sound.playWorld(zoomFraction);
    if (sound.hearsAmbience) sound.setAmbience(renderer.soundscape(simulation), zoomFraction);
    syncInterface();
  }
  const animate = !simulation.paused && !reducedMotionQuery.matches;
  const redraw =
    animate ||
    boardDirty ||
    overviewDirty ||
    renderer.needsZoomRedraw(time) ||
    renderer.effectsNeedRedraw(time, reducedMotionQuery.matches);
  if (redraw) drawWorld(time);
  if (!simulation.paused) {
    if (redraw) framesSinceSample += 1;
    const fpsElapsed = time - fpsStart;
    if (fpsElapsed >= 500) {
      fpsValue.textContent = String(Math.round((framesSinceSample * 1000) / fpsElapsed));
      framesSinceSample = 0;
      fpsStart = time;
    }
  }
  if (!simulation.paused || renderer.hasPendingZoomRedraw || renderer.hasPendingEffects)
    queueFrame();
}

setupMenus({
  playUI: (effect) => sound.playUI(effect),
  start: startWorld,
  pause: pauseGame,
  hideControls: () => setControlsHidden(true),
  resume: resumeGame,
  leave: () => {
    game.hidden = true;
  },
  snapshot: () => ({ simulation: simulation.snapshot(), camera: renderer.position }),
  notify: showToast,
  specimens: () => simulation.specimens,
  canListen: () => sound.canListen,
  listen: (specimen) => sound.playSpecimen(specimen.form),
  armSpecimen: (number) => {
    stopViewing();
    armSpecimen(number);
    syncInterface();
    showToast(
      simulation.thingCount >= MAX_WORLD_THINGS
        ? "World population limit reached."
        : plantingMatches?.size
          ? "Find match · Pink diamonds for pollen, blue rings for trade."
          : "No nearby matches yet. Select any open hex to plant.",
    );
  },
  lineageHabitats: (number) => simulation.lineageHabitats(number),
  locate: (coordinate) => {
    stopViewing();
    centerOnCell(coordinate);
    showToast(`Lineage at ${coordinate.column + 1}.${coordinate.row + 1}.`);
  },
});

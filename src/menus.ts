import { BoardRenderer } from "./renderer";
import type { HexCoordinate } from "./hex";
import { AUTOSAVE_SLOT, deleteSave, listSaves, loadSave, SAVE_SLOTS, writeSave } from "./saves";
import type { SavedGame, SaveSummary, Slot } from "./saves";
import {
  Simulation,
  SPECIMEN_LIMIT,
  specimenLineage,
  TICK_MS,
  type LineageHabitat,
  type Specimen,
} from "./simulation";

type MenuRoot = "title" | "pause";
type MenuPage = MenuRoot | "slots" | "specimens" | "lineage" | "controls" | "confirm" | "loading";
const AUTOSAVE_INTERVAL_MS = 30_000;

interface GameActions {
  pause(): void;
  resume(): void;
  leave(): void;
  start(saved?: SavedGame): void;
  snapshot(): SavedGame;
  notify(message: string): void;
  specimens(): readonly Specimen[];
  armSpecimen(number: number): void;
  lineageHabitats(number: number): readonly LineageHabitat[];
  locate(coordinate: HexCoordinate): void;
}

function specimenGlyph({ form }: Specimen): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = "specimen-glyph";
  canvas.width = canvas.height = 64;
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.translate(32, 32);
  context.rotate(form.baseRotation);
  context.beginPath();
  for (const [index, { x, y }] of form.shape.entries()) {
    if (index === 0) context.moveTo(x * 52, y * 52);
    else context.lineTo(x * 52, y * 52);
  }
  context.closePath();
  context.fillStyle = form.fill;
  context.strokeStyle = form.stroke;
  context.lineWidth = 2;
  context.fill();
  context.stroke();
  return canvas;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

export function setupMenus(actions: GameActions): void {
  const boot = document.querySelector<HTMLDivElement>("#boot-screen")!;
  const dialog = document.querySelector<HTMLDialogElement>("#game-menu")!;
  const heading = dialog.querySelector<HTMLHeadingElement>("#menu-heading")!;
  const status = dialog.querySelector<HTMLParagraphElement>("#menu-status")!;
  const slotsElement = dialog.querySelector<HTMLDivElement>("#save-slots")!;
  const specimenList = dialog.querySelector<HTMLDivElement>("#specimen-list")!;
  const specimenHelp = dialog.querySelector<HTMLParagraphElement>("#specimen-help")!;
  const lineageSummary = dialog.querySelector<HTMLParagraphElement>("#lineage-summary")!;
  const lineageHabitats = dialog.querySelector<HTMLDivElement>("#lineage-habitats")!;
  const confirmDescription = dialog.querySelector<HTMLParagraphElement>("#confirm-description")!;
  const titleCanvas = dialog.querySelector<HTMLCanvasElement>("#title-canvas")!;
  const pages = [...dialog.querySelectorAll<HTMLElement>(".menu-page")];
  const button = (id: string) => dialog.querySelector<HTMLButtonElement>(`#${id}`)!;
  const continueButton = button("continue-button");
  const newGameButton = button("new-game-button");
  const confirmButton = button("confirm-button");
  const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  let root: MenuRoot = "title";
  let page: MenuPage = "title";
  let slotMode: "save" | "load" = "load";
  let slots: SaveSummary[] = [];
  let busy = false;
  let confirmation: (() => void) | undefined;
  let confirmationBack: MenuPage = "title";
  let autosaveTimer = 0;
  let autosaveWork: Promise<void> | undefined;
  let comparisonSource: HTMLButtonElement | undefined;

  async function autosave(): Promise<void> {
    const pending = writeSave(AUTOSAVE_SLOT, actions.snapshot(), true);
    autosaveWork = pending.catch(() => undefined);
    try {
      await pending;
    } finally {
      autosaveWork = undefined;
    }
  }

  function show(next: MenuPage, title: string, message = ""): void {
    page = next;
    heading.textContent = title;
    status.textContent = message;
    dialog.classList.toggle("title-mode", root === "title");
    dialog.classList.toggle("title-home", next === "title");
    for (const panel of pages) panel.hidden = panel.id !== `${next}-menu`;
    if (!dialog.open) dialog.showModal();
    heading.focus();
    dialog.scrollTop = 0;
  }

  function home(message = ""): void {
    show(root, root === "title" ? "Hex Strategy" : "Game Paused", message);
  }

  function slotTitle(): string {
    return slotMode === "save" ? "Save Game" : "Load Game";
  }

  function newestSlot(): Slot | undefined {
    return slots.reduce<SaveSummary | undefined>(
      (newest, slot) => (!newest || slot.savedAt > newest.savedAt ? slot : newest),
      undefined,
    )?.slot;
  }

  async function updateSaves(): Promise<void> {
    slots = await listSaves();
    continueButton.disabled = slots.length === 0;
    continueButton.classList.toggle("primary", slots.length > 0);
    newGameButton.classList.toggle("primary", slots.length === 0);
  }

  function confirm(title: string, description: string, label: string, proceed: () => void): void {
    confirmationBack = page;
    confirmation = proceed;
    confirmDescription.textContent = description;
    confirmButton.textContent = label;
    show("confirm", title);
    button("cancel-button").focus();
  }

  async function enter(slot?: Slot): Promise<void> {
    if (busy) return;
    const returnPage = page === "confirm" ? confirmationBack : page;
    busy = true;
    show("loading", slot === undefined ? "Creating World…" : "Loading World…");
    try {
      await nextPaint();
      const saved = slot === undefined ? undefined : await loadSave(slot);
      actions.start(saved);
      resume();
    } catch {
      const message =
        slot === undefined ? "Could not create a world." : "Could not load this save.";
      if (returnPage === "slots") show("slots", slotTitle(), message);
      else home(message);
    } finally {
      busy = false;
    }
  }

  async function changeSlot(
    slot: Slot,
    operation: "create" | "overwrite" | "delete",
  ): Promise<void> {
    if (busy) return;
    busy = true;
    const remove = operation === "delete";
    slotsElement.inert = true;
    show("slots", slotTitle(), remove ? "Deleting save…" : "Saving world…");
    try {
      if (remove) await deleteSave(slot);
      else await writeSave(slot, actions.snapshot(), operation === "overwrite");
      await updateSaves();
      renderSlots();
      status.textContent = remove
        ? `${slot === AUTOSAVE_SLOT ? "Autosave" : `Save ${slot}`} deleted.`
        : `World saved to slot ${slot}.`;
    } catch {
      const message = remove ? "Could not delete this save." : "Could not save this world.";
      await updateSaves().then(renderSlots, () => undefined);
      status.textContent = message;
    } finally {
      slotsElement.inert = false;
      busy = false;
      slotsElement.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]:enabled`)?.focus();
    }
  }

  function chooseSlot(slot: Slot, occupied: boolean): void {
    if (busy) return;
    if (slotMode === "save") {
      if (occupied) {
        confirm(
          "Overwrite Save?",
          `The world in slot ${slot} will be replaced.`,
          "Overwrite",
          () => {
            void changeSlot(slot, "overwrite");
          },
        );
      } else void changeSlot(slot, "create");
      return;
    }

    if (root === "pause") {
      confirm(
        "Load Saved World?",
        "Progress since your last save will be lost.",
        "Load Game",
        () => {
          void enter(slot);
        },
      );
    } else void enter(slot);
  }

  function renderSlots(): void {
    slotsElement.replaceChildren();
    const visibleSlots: readonly Slot[] =
      slotMode === "load" ? [AUTOSAVE_SLOT, ...SAVE_SLOTS] : SAVE_SLOTS;
    for (const slot of visibleSlots) {
      const saved = slots.find((entry) => entry.slot === slot);
      const slotLabel = slot === AUTOSAVE_SLOT ? "Autosave" : `Slot ${slot}`;
      const row = document.createElement("div");
      row.className = "save-slot";
      const select = document.createElement("button");
      select.className = "menu-button slot-button";
      select.type = "button";
      select.dataset.slot = String(slot);
      select.disabled = !saved && slotMode === "load";
      const label = document.createElement("b");
      label.textContent = slotLabel;
      const detail = document.createElement("span");
      detail.textContent = saved
        ? `World ${saved.seed.toString(16).padStart(8, "0").toUpperCase()} · Tick ${saved.ticks} · ${saved.samples} samples`
        : "Empty";
      select.append(label, detail);
      if (saved) {
        const date = document.createElement("small");
        date.textContent = savedDate.format(saved.savedAt);
        select.append(date);
      }
      select.addEventListener("click", () => chooseSlot(slot, Boolean(saved)));
      row.append(select);
      if (saved && slotMode === "load") {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "menu-button delete-save";
        remove.textContent = "Delete";
        remove.setAttribute(
          "aria-label",
          slot === AUTOSAVE_SLOT ? "Delete autosave" : `Delete save in slot ${slot}`,
        );
        remove.addEventListener("click", () => {
          confirm("Delete Save?", `${slotLabel} will be permanently deleted.`, "Delete", () => {
            void changeSlot(slot, "delete");
          });
        });
        row.append(remove);
      }
      slotsElement.append(row);
    }
  }

  async function openSlots(mode: "load" | "save"): Promise<void> {
    if (busy) return;
    busy = true;
    slotMode = mode;
    slotsElement.replaceChildren();
    show("slots", slotTitle(), "Checking save slots…");
    try {
      await autosaveWork;
      await updateSaves();
      renderSlots();
      status.textContent = "";
    } catch {
      status.textContent = "Save storage is unavailable in this browser.";
    } finally {
      busy = false;
    }
  }

  function resume(): void {
    dialog.close();
    actions.resume();
    autosaveTimer = window.setInterval(() => {
      if (document.hidden || autosaveWork) return;
      void autosave().catch(() => {
        if (!dialog.open) actions.notify("Autosave failed. Save manually from the game menu.");
      });
    }, AUTOSAVE_INTERVAL_MS);
  }

  function openSpecimens(): void {
    const specimens = actions.specimens();
    specimenHelp.textContent = specimens.length
      ? `Choose a specimen, select cells, then Plant. The collection keeps your latest ${SPECIMEN_LIMIT} samples.`
      : "Select a red form on the map to collect a specimen on the next tick.";
    specimenList.replaceChildren();
    for (const specimen of specimens) {
      const row = document.createElement("div");
      row.className = "save-slot";
      const pick = document.createElement("button");
      pick.className = "menu-button specimen-card";
      pick.type = "button";
      const text = document.createElement("span");
      const title = document.createElement("b");
      title.textContent = `Specimen ${specimen.number}`;
      const origin = document.createElement("small");
      origin.textContent = `${specimen.terrain} ${specimen.origin.column + 1}.${specimen.origin.row + 1} · Gen ${specimen.form.generation}`;
      const genome = document.createElement("small");
      genome.textContent = `Dormancy ${specimen.form.genome.dormancy.toFixed(2)} · Growth ${specimen.form.genome.growthRate.toFixed(2)}`;
      text.append(title, origin, genome);
      pick.append(specimenGlyph(specimen), text);
      pick.addEventListener("click", () => {
        resume();
        actions.armSpecimen(specimen.number);
      });
      const compare = document.createElement("button");
      compare.type = "button";
      compare.className = "menu-button compare-specimen";
      compare.textContent = "Compare";
      compare.setAttribute("aria-label", `Compare lineage of specimen ${specimen.number}`);
      compare.addEventListener("click", () => {
        comparisonSource = compare;
        openLineage(specimen);
      });
      row.append(pick, compare);
      specimenList.append(row);
    }
    show("specimens", "Specimens");
  }

  function openLineage(specimen: Specimen): void {
    const lineage = specimenLineage(specimen);
    const { column, row } = specimen.origin;
    lineageSummary.textContent = `Specimen ${specimen.number} came from ${specimen.terrain} ${column + 1}.${row + 1} and had dormancy ${specimen.form.genome.dormancy.toFixed(2)}.`;
    lineageHabitats.replaceChildren();
    for (const habitat of actions.lineageHabitats(lineage)) {
      const card = document.createElement("section");
      card.className = "lineage-habitat";
      const name = document.createElement("h2");
      name.textContent = habitat.terrain;
      card.append(name);
      const { example, forms, highestGeneration, meanDormancy } = habitat;
      if (example && meanDormancy !== null) {
        const stats = document.createElement("dl");
        stats.className = "lineage-stats";
        for (const [label, value] of [
          ["Forms", String(forms)],
          ["Max gen", String(highestGeneration)],
          ["Mean dormancy", meanDormancy.toFixed(2)],
        ] as const) {
          const stat = document.createElement("div");
          const term = document.createElement("dt");
          const data = document.createElement("dd");
          term.textContent = label;
          data.textContent = value;
          stat.append(term, data);
          stats.append(stat);
        }
        const locate = document.createElement("button");
        locate.type = "button";
        locate.className = "menu-button locate-lineage";
        locate.textContent = `Locate ${example.column + 1}.${example.row + 1}`;
        locate.setAttribute(
          "aria-label",
          `Locate ${habitat.terrain} branch at ${example.column + 1}.${example.row + 1}`,
        );
        locate.addEventListener("click", () => {
          resume();
          actions.locate(example);
        });
        card.append(stats, locate);
      } else {
        const empty = document.createElement("p");
        empty.textContent = "No living forms";
        card.append(empty);
      }
      lineageHabitats.append(card);
    }
    show("lineage", `Lineage ${lineage}`);
  }

  function returnToTitle(message = ""): void {
    actions.leave();
    root = "title";
    home(message);
  }

  async function saveAndLeave(): Promise<void> {
    if (busy) return;
    busy = true;
    show("loading", "Saving World…");
    try {
      await nextPaint();
      await autosaveWork;
      await autosave();
      const message = await updateSaves().then(
        () => "World autosaved.",
        () => "World autosaved. Open Load Game to refresh the save list.",
      );
      returnToTitle(message);
    } catch {
      home();
      confirm(
        "Return Without Saving?",
        "Autosave failed. Progress since your last save will be lost.",
        "Return Without Saving",
        () => returnToTitle(),
      );
    } finally {
      busy = false;
    }
  }

  function back(): void {
    if (busy) return;
    if (page === "lineage") {
      show("specimens", "Specimens");
      comparisonSource?.focus();
    } else if (page === "confirm" && confirmationBack === "slots") show("slots", slotTitle());
    else if (page === "pause") resume();
    else if (page !== "title") home();
  }

  newGameButton.addEventListener("click", () => {
    if (slots.some(({ slot }) => slot === AUTOSAVE_SLOT)) {
      confirm(
        "Start a New Game?",
        "Future autosaves will replace the current autosave.",
        "New Game",
        () => {
          void enter();
        },
      );
    } else void enter();
  });
  continueButton.addEventListener("click", () => {
    const slot = newestSlot();
    if (slot !== undefined) void enter(slot);
  });
  button("resume-button").addEventListener("click", resume);
  button("save-button").addEventListener("click", () => void openSlots("save"));
  button("specimens-button").addEventListener("click", openSpecimens);
  button("specimens-back-button").addEventListener("click", back);
  button("lineage-back-button").addEventListener("click", back);
  for (const source of ["title", "pause"]) {
    button(`${source}-load-button`).addEventListener("click", () => void openSlots("load"));
    button(`${source}-controls-button`).addEventListener("click", () =>
      show("controls", "Controls"),
    );
  }
  button("return-title-button").addEventListener("click", () => void saveAndLeave());
  button("slots-back-button").addEventListener("click", back);
  button("controls-back-button").addEventListener("click", back);
  button("cancel-button").addEventListener("click", back);
  confirmButton.addEventListener("click", () => confirmation?.());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    back();
  });
  function pause(): void {
    window.clearInterval(autosaveTimer);
    actions.pause();
    root = "pause";
    home();
  }

  document.querySelector<HTMLButtonElement>("#game-menu-button")!.addEventListener("click", pause);
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !boot.hidden) return;
    event.preventDefault();
    if (event.repeat) return;
    if (dialog.open) back();
    else pause();
  });

  async function bootGame(): Promise<void> {
    await nextPaint();
    const artWorld = new Simulation(undefined, true, 0x82cc8a);
    const artRenderer = new BoardRenderer(titleCanvas);
    artWorld.advance(20 * TICK_MS);
    artWorld.pulseCells(["51,33", "53,35", "57,37", "56,34"]);
    const drawTitle = () => {
      if (titleCanvas.clientWidth === 0) return;
      artRenderer.resize(artWorld);
      artRenderer.centerOn({ column: 49, row: 34 });
      artRenderer.zoomAt(2.8, { x: titleCanvas.clientWidth / 2, y: titleCanvas.clientHeight / 2 });
      artRenderer.draw(artWorld, "53,35", 0, false);
    };
    new ResizeObserver(drawTitle).observe(titleCanvas);
    home();
    boot.hidden = true;
    try {
      await updateSaves();
    } catch {
      if (page === "title") status.textContent = "Save storage is unavailable in this browser.";
    }
  }

  void bootGame();
}

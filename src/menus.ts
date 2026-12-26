import { AutosaveClock } from "./autosave";
import { sizeCanvas } from "./canvas-size";
import type { HexCoordinate } from "./hex";
import {
  SaveBlockedError,
  AUTOSAVE_SLOT,
  deleteSave,
  listSaves,
  loadSave,
  SAVE_SLOTS,
  writeSave,
} from "./saves";
import type { SavedGame, SaveSummary, Slot } from "./saves";
import { MenuArt, saveThumbnail } from "./menu-art";
import type { InterfaceEffect } from "./sound-effects";
import {
  flightRange,
  formBehaviorLabel,
  specialization,
  SPECIMEN_LIMIT,
  specimenLineage,
  type LineageHabitat,
  type Specimen,
} from "./simulation";

type MenuRoot = "title" | "pause";
type MenuPage = MenuRoot | "slots" | "specimens" | "lineage" | "controls" | "confirm" | "loading";

function storageMessage(error: unknown): string {
  return error instanceof SaveBlockedError
    ? "Close older Hex Strategy tabs, then open Load game again."
    : "This browser can’t access saves.";
}

interface GameActions {
  playUI(effect: InterfaceEffect): void;
  pause(): void;
  hideControls(): void;
  resume(): void;
  leave(): void;
  start(saved?: SavedGame): void;
  snapshot(): SavedGame;
  notify(message: string): void;
  specimens(): readonly Specimen[];
  canListen(): boolean;
  listen(specimen: Specimen): void;
  armSpecimen(number: number): void;
  lineageHabitats(number: number): readonly LineageHabitat[];
  locate(coordinate: HexCoordinate): void;
}

function progressLabel({ ticks, samples }: SaveSummary) {
  return `Tick ${ticks} · ${samples} ${samples === 1 ? "sample" : "samples"}`;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

export function setupMenus(actions: GameActions): void {
  const boot = document.querySelector<HTMLDivElement>("#boot-screen")!;
  const dialog = document.querySelector<HTMLDialogElement>("#game-menu")!;
  const art = new MenuArt(dialog.querySelector<HTMLCanvasElement>("#title-garden")!);
  const heading = dialog.querySelector<HTMLHeadingElement>("#menu-heading")!;
  const status = dialog.querySelector<HTMLParagraphElement>("#menu-status")!;
  const slotsElement = dialog.querySelector<HTMLDivElement>("#save-slots")!;
  const specimenList = dialog.querySelector<HTMLDivElement>("#specimen-list")!;
  const specimenHelp = dialog.querySelector<HTMLParagraphElement>("#specimen-help")!;
  const lineageSummary = dialog.querySelector<HTMLParagraphElement>("#lineage-summary")!;
  const lineageHabitats = dialog.querySelector<HTMLTableSectionElement>("#lineage-habitats")!;
  const confirmDescription = dialog.querySelector<HTMLParagraphElement>("#confirm-description")!;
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
  const autosaveClock = new AutosaveClock(() => {
    if (!document.hidden) tryAutosave();
  });
  let autosaveWork: Promise<void> | undefined;
  let autosaveSavedAt: number | null = null;
  let autosaveConflict = false;
  let comparisonSource: HTMLButtonElement | undefined;
  const autosaveConflictMessage =
    "Autosave changed in another tab. Save to a slot to keep this world.";
  const slotConflictMessage = "This save slot changed. Review the latest save and try again.";

  async function autosave(): Promise<boolean> {
    if (autosaveConflict) return false;
    const pending = writeSave(AUTOSAVE_SLOT, actions.snapshot(), autosaveSavedAt);
    autosaveWork = pending.then(
      () => undefined,
      () => undefined,
    );
    try {
      const savedAt = await pending;
      if (savedAt === undefined) {
        autosaveConflict = true;
        return false;
      }
      autosaveSavedAt = savedAt;
      return true;
    } finally {
      autosaveWork = undefined;
    }
  }

  function tryAutosave(): void {
    if (autosaveWork || autosaveConflict) return;
    void autosave().then(
      (saved) => {
        if (!saved && !document.hidden && !dialog.open) actions.notify(autosaveConflictMessage);
      },
      () => {
        if (!document.hidden && !dialog.open) {
          actions.notify("Autosave failed. Try Save game from the pause menu.");
        }
      },
    );
  }

  function show(next: MenuPage, title: string, message = ""): void {
    page = next;
    if (next === "title") {
      const accent = document.createElement("span");
      accent.textContent = "Hex";
      heading.replaceChildren(accent, " Strategy");
    } else heading.textContent = title;
    status.textContent = message;
    dialog.classList.toggle("title-mode", root === "title");
    dialog.classList.toggle("title-home", next === "title");
    for (const panel of pages) panel.hidden = panel.id !== `${next}-menu`;
    if (!dialog.open) dialog.showModal();
    art.show(
      root === "title" && next !== "loading"
        ? "garden"
        : next === "specimens"
          ? "portraits"
          : "off",
    );
    heading.focus();
    dialog.scrollTop = 0;
  }

  function home(message = ""): void {
    show(root, root === "title" ? "Hex Strategy" : "Game paused", message);
  }

  function slotTitle(): string {
    return slotMode === "save" ? "Save game" : "Load game";
  }

  function newestSave(): SaveSummary | undefined {
    return slots.reduce<SaveSummary | undefined>(
      (newest, slot) => (!newest || slot.savedAt > newest.savedAt ? slot : newest),
      undefined,
    );
  }

  async function updateSaves(): Promise<void> {
    slots = await listSaves();
    const latest = newestSave();
    continueButton.hidden = continueButton.disabled = !latest;
    dialog.querySelector("#continue-info")!.textContent = latest ? progressLabel(latest) : "";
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

  async function enter(
    target?: SaveSummary,
    expectedAutosave = slots.find((entry) => entry.slot === AUTOSAVE_SLOT)?.savedAt ?? null,
  ): Promise<void> {
    if (busy) return;
    const returnPage = page === "confirm" ? confirmationBack : page;
    busy = true;
    show("loading", target ? "Loading world…" : "Creating world…");
    try {
      await nextPaint();
      const saved = target ? await loadSave(target.slot, target.savedAt) : undefined;
      if (target && !saved) {
        const message = await updateSaves().then(
          () => slotConflictMessage,
          () => `${slotConflictMessage} Could not refresh the save list.`,
        );
        if (returnPage === "slots") {
          renderSlots();
          show("slots", slotTitle(), message);
        } else home(message);
        return;
      }
      actions.start(saved);
      clearSpecimens();
      autosaveClock.reset();
      autosaveSavedAt = target?.slot === AUTOSAVE_SLOT && saved ? saved.savedAt : expectedAutosave;
      autosaveConflict = false;
      resume();
    } catch {
      const message = target ? "Could not load this save." : "Could not create a world.";
      if (returnPage === "slots") {
        await updateSaves().then(renderSlots, () => undefined);
        show("slots", slotTitle(), message);
      } else home(message);
    } finally {
      busy = false;
    }
  }

  async function changeSlot(
    slot: Slot,
    operation:
      | { type: "save"; expectedSavedAt: number | null }
      | { type: "delete"; expectedSavedAt: number },
  ): Promise<void> {
    if (busy) return;
    busy = true;
    const remove = operation.type === "delete";
    slotsElement.inert = true;
    show("slots", slotTitle(), remove ? "Deleting save…" : "Saving world…");
    let message: string;
    try {
      const changed = remove
        ? await deleteSave(slot, operation.expectedSavedAt)
        : (await writeSave(slot, actions.snapshot(), operation.expectedSavedAt)) !== undefined;
      if (changed && remove && slot === AUTOSAVE_SLOT && root === "pause") {
        autosaveSavedAt = null;
        autosaveConflict = false;
      }
      message = !changed
        ? slotConflictMessage
        : remove
          ? `${slot === AUTOSAVE_SLOT ? "Autosave" : `Save ${slot}`} deleted.`
          : `Saved to slot ${slot}.`;
    } catch {
      message = remove ? "Could not delete this save." : "Could not save this world.";
    }
    await updateSaves().then(renderSlots, () => {
      message += " Could not refresh the save list.";
    });
    status.textContent = message;
    slotsElement.inert = false;
    busy = false;
    slotsElement.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]:enabled`)?.focus();
  }

  function chooseSlot(slot: Slot, saved: SaveSummary | undefined): void {
    if (busy) return;
    if (slotMode === "save") {
      if (saved) {
        confirm(
          `Overwrite slot ${slot}?`,
          `This replaces the saved world in this slot.`,
          "Overwrite",
          () => {
            void changeSlot(slot, { type: "save", expectedSavedAt: saved.savedAt });
          },
        );
      } else void changeSlot(slot, { type: "save", expectedSavedAt: null });
      return;
    }

    if (!saved) return;
    if (root === "pause") {
      confirm(
        "Load this save?",
        "Unsaved changes to the current world will be lost.",
        "Load game",
        () => {
          void enter(saved);
        },
      );
    } else void enter(saved);
  }

  function clearSlots(): void {
    for (const thumb of slotsElement.querySelectorAll("canvas")) sizeCanvas(thumb, 0, 0);
    slotsElement.replaceChildren();
  }

  function clearSpecimens(): void {
    art.clearPortraits();
    specimenList.replaceChildren();
    comparisonSource = undefined;
  }

  function renderSlots(): void {
    clearSlots();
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
        ? `World ${saved.seed.toString(16).padStart(8, "0").toUpperCase()} · ${progressLabel(saved)}`
        : "Empty";
      select.append(label, detail);
      if (saved) {
        select.prepend(saveThumbnail(saved.seed));
        const date = document.createElement("small");
        const timestamp = new Date(saved.savedAt);
        date.textContent = Number.isFinite(timestamp.getTime())
          ? savedDate.format(timestamp)
          : "Unknown date";
        select.append(date);
      }
      select.addEventListener("click", () => chooseSlot(slot, saved));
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
          confirm("Delete save?", `${slotLabel} will be permanently deleted.`, "Delete", () => {
            void changeSlot(slot, { type: "delete", expectedSavedAt: saved.savedAt });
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
    clearSlots();
    show("slots", slotTitle(), "Reading saves…");
    try {
      await autosaveWork;
      await updateSaves();
      renderSlots();
      status.textContent = "";
    } catch (error) {
      status.textContent = storageMessage(error);
    } finally {
      busy = false;
    }
  }

  function resume(): void {
    art.show("off");
    clearSlots();
    clearSpecimens();
    dialog.close();
    actions.resume();
    autosaveClock.resume();
  }

  document.addEventListener("visibilitychange", () => {
    if (autosaveClock.running) {
      if (document.hidden) tryAutosave();
      else if (autosaveConflict) actions.notify(autosaveConflictMessage);
    } else if (!document.hidden && page === "title" && !busy) {
      void updateSaves().catch(() => undefined);
    }
  });

  function openSpecimens(): void {
    const specimens = actions.specimens();
    specimenHelp.textContent = specimens.length
      ? `Choose a specimen to plant a copy. This list shows the last ${SPECIMEN_LIMIT} collected.`
      : "Select a hex with a mature form, then choose Collect in Cell Actions.";
    clearSpecimens();
    for (const specimen of specimens) {
      const row = document.createElement("div");
      row.className = "save-slot specimen-row";
      const pick = document.createElement("button");
      pick.className = "menu-button specimen-card";
      pick.type = "button";
      const text = document.createElement("span");
      const title = document.createElement("b");
      title.textContent = `Specimen ${specimen.number}${specimen.form.pollenHue !== undefined ? " · Hybrid" : ""}`;
      const origin = document.createElement("small");
      const range = flightRange(specimen.form.genome);
      origin.textContent = `${specimen.terrain} ${specimen.origin.column + 1}.${specimen.origin.row + 1} · Gen ${specimen.form.generation} · ${formBehaviorLabel(specimen.form.genome)}${range ? ` · Flies up to ${range} hexes` : ""}`;
      const genome = document.createElement("small");
      genome.textContent = `Hue ${Math.round(specimen.form.genome.hue) % 360}° · Dormancy ${specimen.form.genome.dormancy.toFixed(2)} · Growth ${specimen.form.genome.growthRate.toFixed(2)}`;
      const trait = document.createElement("small");
      trait.textContent = specialization(specimen.form);
      text.append(title, origin, trait, genome);
      pick.append(art.portrait(specimen), text);
      pick.addEventListener("click", () => {
        resume();
        actions.armSpecimen(specimen.number);
      });
      const tools = document.createElement("div");
      tools.className = "specimen-tools";
      const listen = document.createElement("button");
      listen.type = "button";
      listen.className = "menu-button listen-specimen";
      listen.textContent = "Listen";
      listen.setAttribute("aria-label", `Listen to specimen ${specimen.number}`);
      listen.disabled = !actions.canListen();
      if (listen.disabled) listen.title = "Enable sound and turn up Ecology to listen";
      listen.addEventListener("click", () => actions.listen(specimen));
      const compare = document.createElement("button");
      compare.type = "button";
      compare.className = "menu-button compare-specimen";
      compare.textContent = "Compare";
      compare.setAttribute("aria-label", `Compare lineage of specimen ${specimen.number}`);
      compare.addEventListener("click", () => {
        comparisonSource = compare;
        openLineage(specimen);
      });
      tools.append(listen, compare);
      row.append(pick, tools);
      specimenList.append(row);
    }
    show("specimens", "Specimens");
  }

  function openLineage(specimen: Specimen): void {
    const lineage = specimenLineage(specimen);
    const { column, row: originRow } = specimen.origin;
    lineageSummary.textContent = `Specimen ${specimen.number} came from ${specimen.terrain} ${column + 1}.${originRow + 1} and had dormancy ${specimen.form.genome.dormancy.toFixed(2)}.`;
    lineageHabitats.replaceChildren();
    for (const habitat of actions.lineageHabitats(lineage)) {
      const row = lineageHabitats.insertRow();
      const name = document.createElement("th");
      name.scope = "row";
      name.className = "terrain-label";
      name.dataset.terrain = habitat.terrain;
      name.textContent = habitat.terrain;
      row.append(name);
      const { example, forms, highestGeneration, meanDormancy } = habitat;
      row.insertCell().textContent = String(forms);
      row.insertCell().textContent = forms > 0 ? String(highestGeneration) : "—";
      row.insertCell().textContent = meanDormancy?.toFixed(2) ?? "—";
      const action = row.insertCell();
      if (example) {
        const locate = document.createElement("button");
        locate.type = "button";
        locate.className = "menu-button locate-lineage";
        locate.textContent = "Locate";
        locate.setAttribute(
          "aria-label",
          `Locate ${habitat.terrain} branch at ${example.column + 1}.${example.row + 1}`,
        );
        locate.addEventListener("click", () => {
          resume();
          actions.locate(example);
        });
        action.append(locate);
      }
    }
    show("lineage", `Lineage ${lineage}`);
  }

  function returnToTitle(message = ""): void {
    clearSlots();
    clearSpecimens();
    actions.leave();
    root = "title";
    home(message);
  }

  function confirmLeaveWithoutSaving(message: string): void {
    home();
    confirm("Return without autosaving?", message, "Return to title", () => {
      returnToTitle();
      void updateSaves().catch(() => undefined);
    });
  }

  async function saveAndLeave(): Promise<void> {
    if (busy) return;
    busy = true;
    show("loading", "Saving world…");
    try {
      await nextPaint();
      await autosaveWork;
      if (!(await autosave())) {
        confirmLeaveWithoutSaving(`${autosaveConflictMessage} Choose Cancel to go back.`);
        return;
      }
      const message = await updateSaves().then(
        () => "Game saved.",
        () => "Game saved. Open Load game to reload the save list.",
      );
      returnToTitle(message);
    } catch {
      confirmLeaveWithoutSaving(
        "Autosave failed. Unsaved changes to the current world will be lost.",
      );
    } finally {
      busy = false;
    }
  }

  function back(): void {
    if (busy || page === "title") return;
    actions.playUI("back");
    if (page === "lineage") {
      show("specimens", "Specimens");
      comparisonSource?.focus();
    } else if (page === "confirm" && confirmationBack === "slots") show("slots", slotTitle());
    else if (page === "pause") resume();
    else home();
  }

  async function startFromTitle(mode: "new" | "continue"): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await updateSaves();
    } catch {
      if (mode === "continue") {
        if (page === "title") status.textContent = "Could not read saves. Try Load game to retry.";
        return;
      }
    } finally {
      busy = false;
    }
    if (page !== "title") return;
    if (mode === "continue") {
      const save = newestSave();
      if (save) void enter(save);
      else status.textContent = "No saves are available.";
      return;
    }
    const existingAutosave = slots.find(({ slot }) => slot === AUTOSAVE_SLOT);
    if (existingAutosave) {
      confirm(
        "Start a new game?",
        "Future autosaves will replace the current autosave.",
        "New game",
        () => {
          void enter(undefined, existingAutosave.savedAt);
        },
      );
    } else void enter();
  }
  newGameButton.addEventListener("click", () => void startFromTitle("new"));
  continueButton.addEventListener("click", () => void startFromTitle("continue"));
  button("hide-controls-button").addEventListener("click", () => {
    resume();
    actions.hideControls();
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
  // Back, sound switches and map jumps handle feedback in their command handlers.
  dialog.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const choice = event.target.closest("button:enabled");
      if (
        !choice ||
        choice.matches(".secondary, .sound-toggle, #quiet-mode, .locate-lineage, .listen-specimen")
      )
        return;
      if (choice.id === "resume-button" || choice.id === "hide-controls-button")
        actions.playUI("back");
      else actions.playUI(choice.closest(".save-slots") ? "click" : "open");
    },
    true,
  );
  dialog.addEventListener("keydown", (event) => {
    if (page !== root || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [
      ...dialog.querySelectorAll<HTMLButtonElement>(`#${root}-menu button:enabled:not([hidden])`),
    ];
    const current = choices.findIndex((choice) => choice === document.activeElement);
    const down = event.key === "ArrowDown";
    const index = current < 0 ? (down ? 0 : choices.length - 1) : current + (down ? 1 : -1);
    event.preventDefault();
    choices[(index + choices.length) % choices.length]?.focus();
    actions.playUI("move");
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    back();
  });
  function pause(): void {
    autosaveClock.pause();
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
    home();
    boot.hidden = true;
    try {
      await updateSaves();
    } catch (error) {
      if (page === "title") status.textContent = storageMessage(error);
    } finally {
      newGameButton.disabled = false;
    }
  }

  void bootGame();
}

import { BoardRenderer } from "./renderer";
import { deleteSave, listSaves, loadSave, SAVE_SLOTS, writeSave } from "./saves";
import type { SavedGame, SaveSummary, Slot } from "./saves";
import { Simulation, TICK_MS } from "./simulation";

type MenuRoot = "title" | "pause";
type MenuPage = MenuRoot | "slots" | "controls" | "confirm" | "loading";

interface GameActions {
  pause(): void;
  resume(): void;
  leave(): void;
  start(saved?: SavedGame): void;
  snapshot(): SavedGame;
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
      dialog.close();
      actions.resume();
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
      status.textContent = remove ? `Save ${slot} deleted.` : `World saved to slot ${slot}.`;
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
    for (const slot of SAVE_SLOTS) {
      const saved = slots.find((entry) => entry.slot === slot);
      const row = document.createElement("div");
      row.className = "save-slot";
      const select = document.createElement("button");
      select.className = "menu-button slot-button";
      select.type = "button";
      select.dataset.slot = String(slot);
      select.disabled = !saved && slotMode === "load";
      const label = document.createElement("b");
      label.textContent = `Slot ${slot}`;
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
        remove.setAttribute("aria-label", `Delete save in slot ${slot}`);
        remove.addEventListener("click", () => {
          confirm(
            "Delete Save?",
            `The world in slot ${slot} will be permanently deleted.`,
            "Delete",
            () => {
              void changeSlot(slot, "delete");
            },
          );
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
  }

  function back(): void {
    if (busy) return;
    if (page === "confirm" && confirmationBack === "slots") show("slots", slotTitle());
    else if (page === "pause") resume();
    else if (page !== "title") home();
  }

  newGameButton.addEventListener("click", () => void enter());
  continueButton.addEventListener("click", () => {
    const slot = newestSlot();
    if (slot !== undefined) void enter(slot);
  });
  button("resume-button").addEventListener("click", resume);
  button("save-button").addEventListener("click", () => void openSlots("save"));
  for (const source of ["title", "pause"]) {
    button(`${source}-load-button`).addEventListener("click", () => void openSlots("load"));
    button(`${source}-controls-button`).addEventListener("click", () =>
      show("controls", "Controls"),
    );
  }
  button("return-title-button").addEventListener("click", () => {
    confirm(
      "Return to Main Menu?",
      "Progress since your last save will be lost.",
      "Main Menu",
      () => {
        actions.leave();
        root = "title";
        home();
      },
    );
  });
  button("slots-back-button").addEventListener("click", back);
  button("controls-back-button").addEventListener("click", back);
  button("cancel-button").addEventListener("click", back);
  confirmButton.addEventListener("click", () => confirmation?.());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    back();
  });
  function pause(): void {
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

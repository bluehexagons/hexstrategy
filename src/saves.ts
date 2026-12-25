import type { CameraPosition } from "./renderer";
import type { SimulationSnapshot } from "./simulation";

export const SAVE_SLOTS = [1, 2, 3] as const;
export const AUTOSAVE_SLOT = 0;
export type Slot = typeof AUTOSAVE_SLOT | (typeof SAVE_SLOTS)[number];
const SAVE_SUMMARY_INDEX = "save-summary";

export interface SavedGame {
  readonly simulation: SimulationSnapshot;
  readonly camera: CameraPosition;
}

interface SaveRecord extends SavedGame {
  readonly version: 1;
  readonly slot: Slot;
  readonly savedAt: number;
}

export interface SaveSummary {
  readonly slot: Slot;
  readonly savedAt: number;
  readonly seed: number;
  readonly ticks: number;
  readonly samples: number;
}

type SaveSummaryKey = [slot: Slot, savedAt: number, seed: number, ticks: number, samples: number];

function isSaveSummaryKey(key: IDBValidKey): key is SaveSummaryKey {
  if (!Array.isArray(key) || key.length !== 5) return false;
  const [slot, ...details] = key;
  return (
    (slot === AUTOSAVE_SLOT || SAVE_SLOTS.some((candidate) => candidate === slot)) &&
    details.every((detail) => typeof detail === "number")
  );
}

export class SaveBlockedError extends Error {}
let blockedUpgrade: IDBOpenDBRequest | undefined;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // Later opens would queue silently behind a blocked upgrade.
    if (blockedUpgrade) {
      reject(new SaveBlockedError());
      return;
    }
    const request = indexedDB.open("hexstrategy", 2);
    request.addEventListener("blocked", () => {
      blockedUpgrade = request;
      reject(new SaveBlockedError());
    });
    request.addEventListener("upgradeneeded", (event) => {
      const store =
        event.oldVersion === 0
          ? request.result.createObjectStore("worlds", { keyPath: "slot" })
          : request.transaction!.objectStore("worlds");
      // Put every field the menu needs in the key so listing saves skips the world snapshots.
      store.createIndex(SAVE_SUMMARY_INDEX, [
        "slot",
        "savedAt",
        "simulation.seed",
        "simulation.ticks",
        "simulation.samples",
      ]);
    });
    request.addEventListener("success", () => {
      const database = request.result;
      if (blockedUpgrade === request) {
        blockedUpgrade = undefined;
        database.close();
        return;
      }
      database.addEventListener("versionchange", () => database.close());
      resolve(database);
    });
    request.addEventListener("error", () => {
      if (blockedUpgrade === request) blockedUpgrade = undefined;
      reject(request.error);
    });
  });
}

async function accessSaves<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => Pick<IDBRequest<T>, "result">,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("worlds", mode);
      const request = operation(transaction.objectStore("worlds"));
      transaction.addEventListener("complete", () => resolve(request.result));
      transaction.addEventListener("abort", () =>
        reject(transaction.error ?? new Error("Save transaction aborted")),
      );
    });
  } finally {
    database.close();
  }
}

export function listSaves(): Promise<SaveSummary[]> {
  return accessSaves("readonly", (store) => {
    const summaries: SaveSummary[] = [];
    const request = store.index(SAVE_SUMMARY_INDEX).openKeyCursor();
    request.addEventListener("success", () => {
      const cursor = request.result;
      if (!cursor) return;
      const key = cursor.key;
      if (isSaveSummaryKey(key)) {
        const [slot, savedAt, seed, ticks, samples] = key;
        summaries.push({ slot, savedAt, seed, ticks, samples });
      }
      cursor.continue();
    });
    return { result: summaries };
  });
}

export async function loadSave(
  slot: Slot,
  expectedSavedAt: number,
): Promise<(SavedGame & Pick<SaveSummary, "savedAt">) | undefined> {
  const record: SaveRecord | undefined = await accessSaves("readonly", (store) => store.get(slot));
  if (!record || record.savedAt !== expectedSavedAt) return undefined;
  if (record.version !== 1) throw new Error("Save uses an unsupported format");
  const { camera, simulation } = record;
  if (
    !Number.isFinite(camera?.center?.x) ||
    !Number.isFinite(camera?.center?.y) ||
    !Number.isFinite(camera?.zoom) ||
    camera.zoom <= 0
  ) {
    throw new Error("Saved camera position is invalid");
  }
  return { camera, simulation, savedAt: record.savedAt };
}

function changeSave<T>(
  slot: Slot,
  expectedSavedAt: number | null,
  change: (store: IDBObjectStore) => T,
): Promise<T | undefined> {
  return accessSaves("readwrite", (store) => {
    // Keep the version check in the transaction that writes or deletes the slot.
    const read: IDBRequest<SaveRecord | undefined> = store.get(slot);
    let result: T | undefined;
    read.addEventListener("success", () => {
      if ((read.result?.savedAt ?? null) !== expectedSavedAt) return;
      result = change(store);
    });
    return {
      get result() {
        return result;
      },
    };
  });
}

export function writeSave(
  slot: Slot,
  game: SavedGame,
  expectedSavedAt: number | null,
): Promise<number | undefined> {
  return changeSave(slot, expectedSavedAt, (store) => {
    const previous = expectedSavedAt ?? 0;
    const savedAt = Number.isFinite(new Date(previous).getTime())
      ? Math.max(Date.now(), previous + 1)
      : Date.now();
    const record: SaveRecord = { ...game, version: 1, slot, savedAt };
    store.put(record);
    return savedAt;
  });
}

export async function deleteSave(slot: Slot, expectedSavedAt: number): Promise<boolean> {
  const deleted = await changeSave(slot, expectedSavedAt, (store) => {
    store.delete(slot);
    return true;
  });
  return deleted === true;
}

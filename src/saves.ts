import type { CameraPosition } from "./renderer";
import type { SimulationSnapshot } from "./simulation";

export const SAVE_SLOTS = [1, 2, 3] as const;
export const AUTOSAVE_SLOT = 0;
export type Slot = typeof AUTOSAVE_SLOT | (typeof SAVE_SLOTS)[number];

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

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("hexstrategy", 1);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore("worlds", { keyPath: "slot" });
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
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

export async function listSaves(): Promise<SaveSummary[]> {
  const records: SaveRecord[] = await accessSaves("readonly", (store) => store.getAll());
  return records.map(({ slot, savedAt, simulation }) => ({
    slot,
    savedAt,
    seed: simulation.seed,
    ticks: simulation.ticks,
    samples: simulation.samples,
  }));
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
    !Number.isFinite(camera.center.x) ||
    !Number.isFinite(camera.center.y) ||
    !Number.isFinite(camera.zoom) ||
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
    const savedAt = Math.max(Date.now(), (expectedSavedAt ?? 0) + 1);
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

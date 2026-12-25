import { afterEach, expect, it, vi } from "vitest";
import { listSaves, loadSave, SaveBlockedError } from "./saves";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("releases the menu on a blocked upgrade and closes the late connection", async () => {
  const close = vi.fn();
  const request = Object.assign(new EventTarget(), { result: { close } });
  const retryRequest = Object.assign(new EventTarget(), {
    error: new Error("Storage unavailable"),
  });
  const open = vi.fn().mockReturnValueOnce(request).mockReturnValueOnce(retryRequest);
  vi.stubGlobal("indexedDB", { open });
  const pending = listSaves();
  request.dispatchEvent(new Event("blocked"));
  await expect(pending).rejects.toThrow(SaveBlockedError);
  await expect(listSaves()).rejects.toThrow(SaveBlockedError);
  expect(open).toHaveBeenCalledTimes(1);
  request.dispatchEvent(new Event("success"));
  expect(close).toHaveBeenCalledOnce();
  const retry = listSaves();
  retryRequest.dispatchEvent(new Event("error"));
  await expect(retry).rejects.toThrow("Storage unavailable");
  expect(open).toHaveBeenCalledTimes(2);
});

it("rejects a save record whose camera payload is missing", async () => {
  const close = vi.fn();
  const tx = Object.assign(new EventTarget(), {});
  const database = Object.assign(new EventTarget(), {
    close,
    transaction: () => ({
      addEventListener: tx.addEventListener.bind(tx),
      objectStore: () => ({
        get: () => {
          const getRequest = {
            result: { version: 1, slot: 1, savedAt: 100, camera: undefined, simulation: {} },
          };
          queueMicrotask(() => tx.dispatchEvent(new Event("complete")));
          return getRequest;
        },
      }),
    }),
  });
  const openRequest = Object.assign(new EventTarget(), { result: database });
  vi.stubGlobal("indexedDB", {
    open: () => {
      queueMicrotask(() => openRequest.dispatchEvent(new Event("success")));
      return openRequest;
    },
  });

  await expect(loadSave(1, 100)).rejects.toThrow("Saved camera position is invalid");
  expect(close).toHaveBeenCalledOnce();
});

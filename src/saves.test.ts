import { afterEach, expect, it, vi } from "vitest";
import { listSaves, SaveBlockedError } from "./saves";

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

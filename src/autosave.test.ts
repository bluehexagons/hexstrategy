import { afterEach, expect, it, vi } from "vitest";
import { AutosaveClock } from "./autosave";

afterEach(() => {
  vi.useRealTimers();
});

it("counts play across menu visits and starts a fresh interval for each world", () => {
  vi.useFakeTimers();
  const save = vi.fn();
  const clock = new AutosaveClock(save);
  for (let visit = 0; visit < 3; visit++) {
    clock.resume();
    clock.resume();
    vi.advanceTimersByTime(9000);
    clock.pause();
    vi.advanceTimersByTime(60000);
  }
  expect(save).not.toHaveBeenCalled();
  clock.resume();
  vi.advanceTimersByTime(3000);
  expect(save).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(45000);
  expect(save).toHaveBeenCalledTimes(2);
  clock.pause();
  clock.reset();
  clock.resume();
  vi.advanceTimersByTime(29999);
  expect(save).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  expect(save).toHaveBeenCalledTimes(3);
  clock.pause();
});

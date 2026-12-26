import { channels, GameSound } from "./sound";

function preference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Settings still work for this page when storage is blocked.
  }
}

export function setupSound(): GameSound {
  const sound = new GameSound();
  let enabled = preference("hexstrategy.sound") !== "off";
  const quiet = document.querySelector<HTMLButtonElement>("#quiet-mode")!;
  sound.quiet = preference("hexstrategy.sound.quiet") === "on";
  quiet.setAttribute("aria-pressed", String(sound.quiet));
  quiet.addEventListener("click", () => {
    sound.quiet = !sound.quiet;
    quiet.setAttribute("aria-pressed", String(sound.quiet));
    savePreference("hexstrategy.sound.quiet", sound.quiet ? "on" : "off");
    sound.silence();
    sound.playUI("select");
  });
  const previousWorld = preference("hexstrategy.sound.world");
  for (const channel of channels) {
    const input = document.querySelector<HTMLInputElement>(`#${channel}-volume`)!;
    const readout = input.nextElementSibling!;
    const key = `hexstrategy.sound.${channel}`;
    const stored = preference(key) ?? (channel !== "interface" ? previousWorld : null);
    const parsed = stored !== null && stored.trim() !== "" ? Number(stored) : Number.NaN;
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) input.value = String(parsed);
    function updateLevel(): void {
      sound.volume[channel] = input.valueAsNumber / 100;
      readout.textContent = `${input.value}%`;
      input.setAttribute("aria-valuetext", readout.textContent);
    }
    updateLevel();
    input.addEventListener("input", updateLevel);
    input.addEventListener("change", () => {
      savePreference(key, input.value);
      sound.previewLevel(channel);
    });
  }
  const switches = document.querySelectorAll<HTMLButtonElement>(".sound-toggle");
  function updateSwitches(): void {
    for (const button of switches) {
      button.setAttribute("aria-pressed", String(enabled));
      button.title = enabled ? "Mute sound effects" : "Enable sound effects";
    }
  }
  sound.setActive(enabled && !document.hidden);
  updateSwitches();
  for (const button of switches) {
    button.addEventListener("click", () => {
      enabled = !enabled;
      sound.setActive(enabled && !document.hidden, "open");
      updateSwitches();
      savePreference("hexstrategy.sound", enabled ? "on" : "off");
    });
  }
  for (const type of ["pointerdown", "keydown", "click"]) {
    document.addEventListener(
      type,
      (event) => {
        if (event.target instanceof Element && event.target.closest(".sound-toggle")) return;
        if (sound.needsUnlock) void sound.unlock();
      },
      true,
    );
  }
  // Listen to summary activation, not automatic closures during selection changes.
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const details = event.target.closest("summary")?.parentElement;
    if (details instanceof HTMLDetailsElement) sound.playUI(details.open ? "back" : "open");
  });
  document.addEventListener("visibilitychange", () => {
    sound.setActive(enabled && !document.hidden);
  });
  return sound;
}

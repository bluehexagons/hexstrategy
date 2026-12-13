const INTERVAL_MS = 30_000;

// Count time spent in the world across any number of menu visits.
export class AutosaveClock {
  private timer?: ReturnType<typeof setTimeout>;
  private deadline = 0;
  private remaining = INTERVAL_MS;

  private readonly save: () => void;
  constructor(save: () => void) {
    this.save = save;
  }

  get running(): boolean {
    return this.timer !== undefined;
  }

  resume(): void {
    if (this.running) return;
    this.deadline = performance.now() + this.remaining;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.reset();
      this.resume();
      this.save();
    }, this.remaining);
  }

  pause(): void {
    if (!this.running) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.remaining = Math.max(0, this.deadline - performance.now());
  }

  reset(): void {
    this.pause();
    this.remaining = INTERVAL_MS;
  }
}

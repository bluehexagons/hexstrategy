import { ambienceChannel, layers, SAMPLE_RATE, type Layer } from "./ambience";

interface StereoSamples {
  layer: Layer;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}

// Transfer each layer as it finishes. Playback stays on the game clock, so a
// late worker result can never start a loop in a paused, muted or replaced world.
export class AmbienceBank {
  private readonly samples = new Map<Layer, StereoSamples>();
  private readonly buffers = new Map<Layer, AudioBuffer>();
  private requested = false;
  private loading = false;

  prepare(): void {
    if (this.requested || typeof Worker === "undefined") return;
    this.requested = true;
    try {
      const worker = new Worker(new URL("./ambience-worker.ts", import.meta.url), {
        type: "module",
      });
      this.loading = true;
      const finish = () => {
        this.loading = false;
        worker.terminate();
      };
      worker.addEventListener("message", ({ data }: MessageEvent<StereoSamples>) => {
        if (!this.buffers.has(data.layer)) this.samples.set(data.layer, data);
        if (this.samples.size + this.buffers.size === layers.length) finish();
      });
      worker.addEventListener("error", finish);
      worker.addEventListener("messageerror", finish);
    } catch {
      // Restricted browsers can synthesize individual layers on demand.
      this.loading = false;
    }
  }

  get(context: AudioContext, layer: Layer, immediate = false): AudioBuffer | undefined {
    const cached = this.buffers.get(layer);
    if (cached) return cached;
    const pair = this.samples.get(layer);
    if (!pair && this.loading && !immediate) return undefined;
    const left = pair?.left ?? ambienceChannel(layer, 0);
    const buffer = context.createBuffer(2, left.length, SAMPLE_RATE);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(pair?.right ?? ambienceChannel(layer, 1), 1);
    this.samples.delete(layer);
    this.buffers.set(layer, buffer);
    return buffer;
  }
}

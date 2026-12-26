// A unity gain node keeps the playback path unchanged as the stats panel opens
// and closes. The analyser reads the mono sum without feeding it back to output.
export class MixMeter {
  readonly input: GainNode;
  private analyser?: AnalyserNode;
  private samples?: Float32Array<ArrayBuffer>;

  constructor(private readonly context: AudioContext) {
    this.input = context.createGain();
    this.input.connect(context.destination);
  }

  read(): { peak: number; rms: number } | undefined {
    if (this.context.state !== "running") return undefined;
    try {
      if (!this.analyser) {
        const analyser = this.context.createAnalyser();
        analyser.fftSize = this.context.sampleRate > 48000 ? 16384 : 8192;
        this.samples = new Float32Array(analyser.fftSize);
        this.input.connect(analyser);
        this.analyser = analyser;
      }
      const samples = this.samples!;
      this.analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      let energy = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const value = samples[i]!;
        const abs = value < 0 ? -value : value;
        if (abs > peak) peak = abs;
        energy += value * value;
      }
      return { peak, rms: Math.sqrt(energy / samples.length) };
    } catch {
      // The meter is optional even on devices that support playback.
      this.disconnect();
      return undefined;
    }
  }

  disconnect(): void {
    if (!this.analyser) return;
    try {
      this.input.disconnect(this.analyser);
    } catch {
      // The device may already have closed.
    }
    this.analyser = undefined;
    this.samples = undefined;
  }
}

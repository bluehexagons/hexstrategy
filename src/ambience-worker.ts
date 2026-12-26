import { ambienceChannel, layers } from "./ambience";

for (const layer of layers) {
  const left = ambienceChannel(layer, 0);
  const right = ambienceChannel(layer, 1);
  globalThis.postMessage({ layer, left, right }, { transfer: [left.buffer, right.buffer] });
}
globalThis.close();

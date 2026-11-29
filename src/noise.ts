export function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value);
}

export function hashNoise(column: number, row: number, seed: number): number {
  let hash = Math.imul(column, 374_761_393) ^ Math.imul(row, 668_265_263) ^ seed;
  hash = Math.imul(hash ^ (hash >>> 13), 1_274_126_177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4_294_967_295;
}

export function valueNoise(column: number, row: number, scale: number, seed: number): number {
  const horizontal = column / scale;
  const vertical = row / scale;
  const left = Math.floor(horizontal);
  const top = Math.floor(vertical);
  const x = smooth(horizontal - left);
  const y = smooth(vertical - top);
  const upper = lerp(hashNoise(left, top, seed), hashNoise(left + 1, top, seed), x);
  const lower = lerp(hashNoise(left, top + 1, seed), hashNoise(left + 1, top + 1, seed), x);
  return lerp(upper, lower, y);
}

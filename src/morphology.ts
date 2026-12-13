import { clamp } from "./noise";
import type { Genome, ShapePoint } from "./simulation";

// Use moments of the inherited point cloud instead of hashing its coordinates.
// Moving a point nudges the profile, and inserting one does not shuffle every feature.
export function anatomyTraits(genome: Genome, shape: readonly ShapePoint[]) {
  let xSum = 0,
    ySum = 0,
    skew = 0,
    breadth = 0,
    length = 0;
  for (const { x, y } of shape) {
    xSum += x;
    ySum += y;
    skew += x * y;
    breadth += Math.abs(x);
    length += Math.abs(y);
  }
  const n = Math.max(1, shape.length);
  const span = clamp(0.5 + (2.7 * xSum) / n + 0.65 * (genome.spread - 0.3));
  const depth = clamp(0.5 + (3 * ySum) / n + 0.36 * (genome.growthRate - 1));
  const curl = clamp((12 * skew) / n, -1, 1);
  const roundness = clamp(0.49 + 6 * (breadth / n - 0.2) + 0.78 * (genome.dormancy - 1));
  const taper = clamp(0.5 + 4 * (length / n - 0.2) + 0.4 * (genome.metabolism - 1));
  const pairs = clamp(Math.round((n - 3) * 0.32 + genome.spread * 3), 1, 5);
  return {
    // Opposite ends of each axis specialize in different resources.
    canopy: clamp(1.6 * (span - 0.5) + 0.16 * (pairs - 3), -1, 1),
    reservoir: clamp(1.6 * (roundness - 0.5) + 0.4 * (depth - 0.5), -1, 1),
    feelers: clamp(1.4 * (taper - 0.5) + 0.6 * curl, -1, 1),
    span,
    depth,
    curl,
    roundness,
    taper,
    pairs,
    petals: clamp(Math.round(2 + genome.spread * 10 + n * 0.27), 4, 12),
    ribs: 3 + Math.round((genome.metabolism - 0.45) * 4),
    nucleus: 0.05 + 0.027 * genome.dormancy,
    width: 0.82 + 0.28 * span,
    height: 0.91 + 0.16 * taper,
  };
}

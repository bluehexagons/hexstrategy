// Each attribute write resets the context. Shrink first on rotation so the
// intermediate buffer never combines the long sides of both orientations.
export function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number): void {
  if (height < canvas.height) canvas.height = height;
  if (width !== canvas.width) canvas.width = width;
  if (height !== canvas.height) canvas.height = height;
}

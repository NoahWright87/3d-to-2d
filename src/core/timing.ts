/** When to sample an animation. A loop leaves out its last moment, which is its first one again. */
export function frameTimes(seconds: number, fps: number, loop: boolean): number[] {
  const count = Math.max(loop ? 1 : 2, Math.round(seconds * fps));
  return Array.from({ length: count }, (_, i) => (i / (loop ? count : count - 1)) * seconds);
}

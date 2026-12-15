/** CSS transitions and Web Animations share the same per-window duration multiplier. */
export const motionProperty = "--typst-motion-factor";

export function validMotionFactor(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 2;
}

export function motionDuration(ms: number, win?: Window | null): number {
  if (win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0;
  // The plugin writes the property inline. Avoid a layout/style flush on hover.
  const raw = win?.document?.documentElement?.style?.getPropertyValue?.(motionProperty);
  const factor = raw?.trim() ? Number(raw) : 1;
  return ms * (validMotionFactor(factor) ? factor : 1);
}

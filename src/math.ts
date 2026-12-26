import { MathUtils } from 'three';

export const { clamp, lerp } = MathUtils;
/** 0 below `a`, 1 above `b`, and a soft S-curve between them. */
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Eases `from` towards `to`, equally fast at any frame rate. */
export const damp = (from: number, to: number, rate: number, dt: number) =>
  lerp(from, to, 1 - Math.exp(-rate * dt));

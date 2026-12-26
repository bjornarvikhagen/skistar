import { smooth } from '../../math';

/** Face the unloading turn. Local -z goes from the DJ towards the lift, +x towards the pistes. */
export const PARTY = { x: 37, s: -24, turn: Math.PI - 1.1 };
const cos = Math.cos(PARTY.turn);
const sin = Math.sin(PARTY.turn);

export const across = (x: number, s: number) => (x - PARTY.x) * cos + (s - PARTY.s) * sin;
export const back = (x: number, s: number) => (x - PARTY.x) * sin - (s - PARTY.s) * cos;

/** A level terrace cut into the summit snow, feathered out before the runs start. */
export function terrace(x: number, s: number) {
  const u = across(x, s);
  const v = back(x, s);
  return smooth(7, 1, Math.max(-21 - u, u - 15, -14 - v, v - 13.6));
}

export const BALCONY = 4.65;
export const DECK = 0.95;
export const WINGS = [
  {
    left: -21,
    right: -13.6,
    front: -10.8,
    parasols: [
      [-18, -3.8],
      [-18, -8],
    ],
  },
  {
    left: 11.5,
    right: 15,
    front: -9.5,
    parasols: [
      [13.3, -3.5],
      [13.3, -7.4],
    ],
  },
];

export const ENTRANCE = [
  { x0: -13.6, x1: -5.5, z: -13.15 },
  { x0: 5.5, x1: 11.5, z: -13.15 },
];

import * as THREE from 'three';
import { lerp, smooth } from '../math';
import type { Arm, Torso } from './onfoot';

/*
 * Putting skis on, as one movement in seconds: off the shoulder and upright in front, apart, down on the snow on either
 * side, one boot in, the other boot in, and the skis together. Played backwards it takes them off.
 * Everything here is in the space of the root, left and right in that order.
 */
export const STEP_IN = 2.6;
/** From here on there is a pole in each hand. */
export const POLES_APART = 2.15;
/** When the bindings click, for the sound. */
export const CLICKS = [1.62, 2.02];

const DOWN = { from: 0.68, to: 1.2 };
/** How far apart the skis lie while stepping in, and stand together, from the middle. */
const WIDE = 0.27;
const TOGETHER = 0.15;
/** from the binding to the tail */
const TAIL = 0.8;
const AHEAD = 0.5;

const X = new THREE.Vector3(1, 0, 0);
const v = new THREE.Vector3();
const q = new THREE.Quaternion();
const sideOf = (i: number) => (i ? 1 : -1);

/** How far a ski has tipped from upright to flat. */
const flat = (t: number) => smooth(DOWN.from, DOWN.to, t);
/** How much of the boot is in its binding. */
export const isIn = (t: number, i: number) => smooth(CLICKS[i] - 0.36, CLICKS[i], t);
/** How much of the skiing stance has taken over from standing. */
export const stance = (t: number) => smooth(CLICKS[1], STEP_IN, t);
/** How much the body has tilted from upright to square with the slope. */
export const tilt = (t: number) => smooth(DOWN.from, DOWN.to, t);

/** Moves a ski that starts on the shoulder (`at`, `turn`) to where it is at `t`. */
export function placeSki(t: number, i: number, at: THREE.Vector3, turn: THREE.Quaternion) {
  const side = sideOf(i);
  const lift = smooth(0, 0.55, t);
  const lay = flat(t);
  const upright = (1 - lay) * (Math.PI / 2);
  const apart = lerp(lerp(0.06, WIDE, smooth(0.5, 0.75, t)), TOGETHER, smooth(CLICKS[1] + 0.05, STEP_IN, t));
  v.set(side * apart, TAIL * Math.sin(upright), -AHEAD * (1 - lay));
  at.lerp(v, lift);
  at.x += 0.24 * Math.sin(lift * Math.PI); // around the shoulder, not through it
  at.z -= 0.16 * Math.sin(lift * Math.PI);
  turn.slerp(q.setFromAxisAngle(X, upright), lift);
}

/** Moves an ankle from where it stands to the binding: up, over the toe piece and down. */
export function placeAnkle(t: number, i: number, at: THREE.Vector3, binding: THREE.Vector3) {
  const go = isIn(t, i);
  at.lerp(binding, go);
  at.y += 0.17 * Math.sin(go * Math.PI);
}

/** Bends down with the skis, then stands on one leg at a time. */
export function bendTorso(t: number, { hips, pelvis, spine, chest, head }: Torso) {
  const rest = 1 - stance(t);
  const bend = smooth(0.55, 1.05, t) * (1 - smooth(1.15, 1.5, t)) * rest;
  const looks = smooth(0.3, 0.8, t) * rest;
  const right = smooth(1.05, 1.3, t) * (1 - smooth(1.6, 1.8, t));
  const left = smooth(1.6, 1.8, t) * (1 - smooth(2.05, 2.35, t));
  hips.x += (right - left) * 0.09;
  hips.y -= bend * 0.16 + (right + left) * 0.03;
  hips.z += bend * 0.13;
  pelvis.multiply(q.setFromAxisAngle(X, -bend * 0.35));
  spine.multiply(q.setFromAxisAngle(X, -bend * 0.65));
  chest.multiply(q.setFromAxisAngle(X, -bend * 0.8 - looks * 0.08));
  head.multiply(q.setFromAxisAngle(X, -looks * 0.3));
}

/** Hands hold the skis until they lie nearly flat, then help to keep the balance. */
export function placeHand(
  t: number,
  i: number,
  arm: Arm,
  hold: Arm,
  skiAt: THREE.Vector3,
  skiTurn: THREE.Quaternion,
) {
  const side = sideOf(i);
  const letsGo = 1 - smooth(0.95, 1.15, t);
  const balance = smooth(1.0, 1.35, t) * (1 - stance(t));
  arm.wrist.x += side * 0.2 * balance;
  arm.wrist.y += 0.12 * balance;
  arm.wrist.z -= 0.12 * balance;
  // the right hand never lets go of the skis on the shoulder; the left one, with the poles, comes to help
  if (i) {
    const carries = 1 - smooth(0.1, 0.5, t);
    arm.wrist.lerp(hold.wrist, carries);
    arm.elbow.lerp(hold.elbow, carries);
    arm.grip.lerp(hold.grip, carries);
  }
  const holds = smooth(i ? 0.1 : 0.3, i ? 0.5 : 0.62, t) * letsGo;
  v.set(side * 0.05, 0.05, -0.24)
    .applyQuaternion(skiTurn)
    .add(skiAt);
  arm.wrist.lerp(v, holds);
  arm.elbow.lerp(v.set(side * 0.8, -0.6, 0.3), holds);
}

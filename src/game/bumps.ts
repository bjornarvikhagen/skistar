import * as THREE from 'three';
import type { Skier } from '../skier/skier';

/** Someone to crash into: another player, or one of the people who ski here. */
export interface Bumpable {
  readonly name: string;
  readonly at: THREE.Vector3;
  readonly vel: THREE.Vector3;
  readonly isDown: boolean;
  readonly isSolid: boolean;
}

/** From the middle of one skier to the middle of the other when they touch, in metres. */
const REACH = 0.8;
/** Closing in faster than this, in metres per second, both fall. Slower is a shove. */
const HARD = 2.5;
/** How much they bounce apart: 0 not at all, 1 like billiard balls. */
const BOUNCE = 0.3;

const away = new THREE.Vector3();
const against = new THREE.Vector3();

/**
 * One physics step of the player against someone else. Both have the same weight, so each takes half of the blow.
 * Returns the other half when they crashed.
 */
export function bump(me: Skier, other: Bumpable): [x: number, z: number] | null {
  const { at, vel, isDown } = other;
  if (!other.isSolid || me.crashed || me.frozen || Math.abs(me.pos.y - at.y) > (isDown ? 0.6 : 1.5)) {
    return null;
  }
  away.copy(me.pos).sub(at).setY(0);
  const distance = away.length();
  if (distance >= REACH) {
    return null;
  }
  if (distance < 1e-3) {
    away.set(Math.cos(me.yaw), 0, Math.sin(me.yaw)); // exactly on top of each other: one goes right
  }
  away.normalize();
  const closing = -against.copy(me.vel).sub(vel).dot(away);
  if (closing > HARD && !me.isSafe) {
    const blow = away.multiplyScalar((closing * (1 + BOUNCE)) / 2);
    me.vel.add(blow);
    me.crash(`Crashed into ${other.name}`);
    return [-blow.x, -blow.z];
  }
  me.pos.addScaledVector(away, (REACH - distance) / 2);
  if (closing > 0) {
    me.vel.addScaledVector(away, closing / 2);
  }
  return null;
}

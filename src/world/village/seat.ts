import type * as THREE from 'three';

/** Somewhere to sit down. */
export interface Seat {
  /** the floor under the middle of it */
  at: THREE.Vector3;
  /** the way people on it look: 0 is down the mountain, positive to the right */
  yaw: number;
  /** metres from the floor */
  height: number;
}

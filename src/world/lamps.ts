import * as THREE from 'three';
import { LAMP_RANGE, NIGHT_LIGHTS } from '../lamplight';
import { BOUNDS } from './mountain';

/** metres on each side of a spot on the map */
const CELL = 2;
const WIDTH = (BOUNDS.right - BOUNDS.left) / CELL;
const LENGTH = (BOUNDS.bottom - BOUNDS.top) / CELL;

/** The map of where lamplight falls at night. */
export class Lamps {
  private light = new Float32Array(WIDTH * LENGTH * 3);

  /** A lamp over x, s that lights a round patch of snow. */
  add(x: number, s: number, radius: number, colour: THREE.ColorRepresentation, strength = 1) {
    const { r, g, b } = new THREE.Color(colour).multiplyScalar(strength);
    const [i0, j0] = [(x - BOUNDS.left) / CELL - 0.5, (s - BOUNDS.top) / CELL - 0.5];
    const reach = radius / CELL;
    for (let j = Math.max(0, Math.ceil(j0 - reach)); j <= Math.min(LENGTH - 1, j0 + reach); j++) {
      for (let i = Math.max(0, Math.ceil(i0 - reach)); i <= Math.min(WIDTH - 1, i0 + reach); i++) {
        const away = Math.hypot(i - i0, j - j0) / reach;
        const falls = Math.max(0, 1 - away * away) ** 2;
        const at = (j * WIDTH + i) * 3;
        this.light[at] += r * falls;
        this.light[at + 1] += g * falls;
        this.light[at + 2] += b * falls;
      }
    }
  }

  /** Call when all lamps are there. */
  finish() {
    const pixels = new Uint8Array(WIDTH * LENGTH * 4).fill(255);
    for (let i = 0; i < WIDTH * LENGTH; i++) {
      for (let k = 0; k < 3; k++) {
        pixels[i * 4 + k] = 255 * Math.min(1, Math.sqrt(this.light[i * 3 + k] / LAMP_RANGE));
      }
    }
    const map = new THREE.DataTexture(pixels, WIDTH, LENGTH);
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    NIGHT_LIGHTS.tLamps.value = map;
    NIGHT_LIGHTS.uLampArea.value.set(
      BOUNDS.left,
      BOUNDS.top,
      1 / (BOUNDS.right - BOUNDS.left),
      1 / (BOUNDS.bottom - BOUNDS.top),
    );
  }
}

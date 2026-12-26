import * as THREE from 'three';

export type SkyKey = 'day' | 'golden' | 'dusk';
export const SKIES: { key: SkyKey; name: string }[] = [
  { key: 'day', name: 'Midday' },
  { key: 'golden', name: 'Golden hour' },
  { key: 'dusk', name: 'Dusk' },
];

/** The light of a time of day. */
export interface Look {
  sun: THREE.Color;
  /** where the sun is, in radians: 0 is straight down the mountain, positive to the right */
  azimuth: number;
  /** lowest the sun may stand, in radians */
  minEl: number;
  exposure: number;
  /** how thick the haze is, how bright, and how much it glows towards the sun */
  fog: number;
  fogMul: number;
  sunFog: number;
  /** strength of the light from the sky, and how bright the far mountains are */
  env: number;
  ground: number;
}
export const LOOKS: Record<SkyKey, Look> = {
  day: {
    sun: new THREE.Color(1, 0.955, 0.88).multiplyScalar(8.4),
    azimuth: 0.95,
    minEl: 0,
    exposure: 0.42,
    fog: 0.00052,
    fogMul: 0.92,
    sunFog: 1.25,
    env: 0.82,
    ground: 1.15,
  },
  golden: {
    sun: new THREE.Color(1, 0.74, 0.45).multiplyScalar(9.5),
    azimuth: -0.62,
    minEl: 0.27,
    exposure: 0.5,
    fog: 0.00075,
    fogMul: 0.95,
    sunFog: 1.9,
    env: 0.95,
    ground: 0.9,
  },
  dusk: {
    sun: new THREE.Color(1, 0.56, 0.46).multiplyScalar(6.4),
    azimuth: 0.5,
    minEl: 0.24,
    exposure: 0.62,
    fog: 0.00068,
    fogMul: 1.0,
    sunFog: 1.5,
    env: 1.0,
    ground: 0.8,
  },
};

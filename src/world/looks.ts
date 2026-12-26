import * as THREE from 'three';

export type SkyKey = 'day' | 'golden' | 'dusk' | 'night';
/** Times of day to choose from, and what the clock says then. */
export const SKIES: { key: SkyKey; name: string; hour: number }[] = [
  { key: 'day', name: 'Midday', hour: 12.5 },
  { key: 'golden', name: 'Golden hour', hour: 16.4 },
  { key: 'dusk', name: 'Dusk', hour: 18 },
  { key: 'night', name: 'Night', hour: 21.5 },
];

export type WeatherKey = 'changing' | 'clear' | 'snow';
export const WEATHERS: { key: WeatherKey; name: string }[] = [
  { key: 'changing', name: 'Changing' },
  { key: 'clear', name: 'Clear' },
  { key: 'snow', name: 'Snowfall' },
];

/** The light of a time of day. */
export interface Look {
  /** the sun, or the moon at night */
  sun: THREE.Color;
  exposure: number;
  /** how thick the haze is, how bright, and how much it glows towards the sun */
  fog: number;
  fogMul: number;
  sunFog: number;
  /** strength of the light from the sky, and how bright the snow below makes it */
  env: number;
  ground: number;
}
export const LOOKS: Record<SkyKey, Look> = {
  day: {
    sun: new THREE.Color(1, 0.955, 0.88).multiplyScalar(8.4),
    exposure: 0.42,
    fog: 0.00052,
    fogMul: 0.92,
    sunFog: 1.25,
    env: 0.82,
    ground: 1.15,
  },
  golden: {
    sun: new THREE.Color(1, 0.74, 0.45).multiplyScalar(9.5),
    exposure: 0.5,
    fog: 0.00075,
    fogMul: 0.95,
    sunFog: 1.9,
    env: 0.95,
    ground: 0.9,
  },
  dusk: {
    sun: new THREE.Color(1, 0.56, 0.46).multiplyScalar(6.4),
    exposure: 0.62,
    fog: 0.00068,
    fogMul: 1.0,
    sunFog: 1.5,
    env: 1.0,
    ground: 0.8,
  },
  night: {
    sun: new THREE.Color(0.6, 0.75, 1).multiplyScalar(1.15),
    exposure: 0.92,
    fog: 0.0006,
    fogMul: 1.0,
    sunFog: 1.2,
    env: 1.0,
    ground: 0.9,
  },
};

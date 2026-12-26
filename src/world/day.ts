import * as THREE from 'three';
import skies from '../../public/assets/skies.json';
import { clamp, lerp, smooth } from '../math';
import { LOOKS, type Look, SKIES, type SkyKey } from './looks';

/** The sky photos. Night has none of its own: it is the dusk one, nearly dark. */
export type PhotoKey = 'day' | 'golden' | 'dusk';

/** Seconds that an hour takes, by day and by night. A whole day is about a quarter of an hour. */
const HOUR = 44;
const NIGHT_HOUR = 18;

/** Which light belongs to which hour. In between, one becomes the other. */
const HOURS: [hour: number, key: SkyKey][] = [
  [0, 'night'],
  [5.4, 'night'],
  [6.6, 'dusk'],
  [8, 'golden'],
  [10, 'day'],
  [14.4, 'day'],
  [16.4, 'golden'],
  [18, 'dusk'],
  [19.3, 'night'],
  [24, 'night'],
];
/** Where the sun is: hour, radians from straight down the mountain (positive to the right), and radians up. */
const SUN: [hour: number, azimuth: number, elevation: number][] = [
  [5.6, -1.45, -0.12],
  [6.6, -1.25, 0.045],
  [8, -0.95, 0.16],
  [10, -0.35, 0.55],
  [12.5, 0.45, 0.8357],
  [14.4, 0.8, 0.6],
  [16.4, 1.08, 0.1185],
  [18, 1.28, 0.0446],
  [18.9, 1.4, -0.12],
];
const MOON = { from: 18.9, to: 29.6, left: -0.75, right: 0.95, elevation: 0.62 };
/** the light never comes in flatter than this, or everything would be shadow */
const LOWEST = 0.24;
/** what the dusk photo is multiplied by at night, and the colours that were measured from photos for the other skies */
export const NIGHT_TINT = new THREE.Color(0.036, 0.054, 0.1);
const NIGHT = { average: [0.06, 0.085, 0.145], horizon: [0.045, 0.07, 0.14] };
const measured = (key: SkyKey) => (key === 'night' ? NIGHT : skies[key]);
export const photoOf = (key: SkyKey): PhotoKey => (key === 'night' ? 'dusk' : key);

/** The way to something in the sky. `azimuth` 0 is straight down the mountain, positive to the right. */
export const towards = (azimuth: number, elevation: number, out = new THREE.Vector3()) =>
  out.set(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  );

/** The clock of the mountain, and what it means for the light. */
export class Day {
  /** 0 to 24 */
  hour = SKIES[0].hour;

  // what `read` finds out
  readonly from: { key: SkyKey } = { key: 'day' };
  readonly to: { key: SkyKey } = { key: 'day' };
  /** how far it is from the one to the other, 0 to 1 */
  mix = 0;
  /** 0 by day, 1 at night */
  night = 0;
  azimuth = 0;
  /** where the disc of the sun or the moon is, and where the light comes from */
  readonly disc = new THREE.Vector3();
  readonly light = new THREE.Vector3();
  isMoon = false;
  readonly average = new THREE.Color();
  readonly horizon = new THREE.Color();
  readonly look: Look = { ...LOOKS.day, sun: new THREE.Color() };

  constructor() {
    this.read();
  }

  /** The name of this time of day. */
  get key(): SkyKey {
    return this.mix < 0.5 ? this.from.key : this.to.key;
  }

  update(dt: number) {
    const isNight = this.hour > 19.3 || this.hour < 5.4;
    this.set(this.hour + dt / (isNight ? NIGHT_HOUR : HOUR));
  }
  set(hour: number) {
    this.hour = hour % 24;
    this.read();
  }

  private read() {
    const { hour, look } = this;
    const next = HOURS.findIndex(([h]) => h > hour);
    const [h0, a] = HOURS[next - 1];
    const [h1, b] = HOURS[next];
    this.from.key = a;
    this.to.key = b;
    this.mix = a === b ? 0 : smooth(h0, h1, hour);
    const share = (key: SkyKey) => (a === key ? 1 - this.mix : 0) + (b === key ? this.mix : 0);
    this.night = share('night');
    const [from, to] = [LOOKS[a], LOOKS[b]];
    for (const name of ['exposure', 'fog', 'fogMul', 'sunFog', 'env', 'ground'] as const) {
      look[name] = lerp(from[name], to[name], this.mix);
    }
    const [colours, others] = [measured(a), measured(b)];
    this.average.fromArray(colours.average).lerp(SCRATCH.fromArray(others.average), this.mix);
    this.horizon.fromArray(colours.horizon).lerp(SCRATCH.fromArray(others.horizon), this.mix);
    this.findLight(a, b);
  }

  private findLight(a: SkyKey, b: SkyKey) {
    const { hour, look } = this;
    const late = hour < 12 ? hour + 24 : hour;
    this.isMoon = late > MOON.from && late < MOON.to;
    if (this.isMoon) {
      const way = (late - MOON.from) / (MOON.to - MOON.from);
      this.azimuth = lerp(MOON.left, MOON.right, way);
      const elevation = MOON.elevation * (0.45 + 0.55 * Math.sin(way * Math.PI));
      towards(this.azimuth, elevation, this.disc);
      this.light.copy(this.disc);
      look.sun.copy(LOOKS.night.sun).multiplyScalar(smooth(0, 0.08, way) * (1 - smooth(0.95, 1, way)));
      return;
    }
    const i = clamp(SUN.findIndex(([h]) => h > hour) - 1, 0, SUN.length - 2);
    const [h0, az0, el0] = SUN[i];
    const [h1, az1, el1] = SUN[i + 1];
    const t = clamp((hour - h0) / (h1 - h0), 0, 1);
    this.azimuth = lerp(az0, az1, t);
    const elevation = lerp(el0, el1, t);
    towards(this.azimuth, elevation, this.disc);
    towards(this.azimuth, Math.max(elevation, LOWEST), this.light);
    // sunlight ends with the disc; night has no sun of its own to mix in
    const [from, to] = [a === 'night' ? 'dusk' : a, b === 'night' ? 'dusk' : b] as const;
    look.sun.copy(LOOKS[from].sun).lerp(LOOKS[to].sun, this.mix);
    look.sun.multiplyScalar(smooth(-0.1, 0.03, elevation));
  }
}
const SCRATCH = new THREE.Color();

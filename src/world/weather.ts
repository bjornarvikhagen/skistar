import { clamp, damp, smooth } from '../math';
import type { WeatherKey } from './looks';
import { rng } from './noise';

/** Seconds of sunshine before the first snow, then how long clear and snowy spells last. */
const FIRST = 260;
const CLEAR = [200, 380];
const SNOWY = [80, 150];

/** Clouds and snow that come and go. */
export class Weather {
  mode: WeatherKey = 'changing';
  /** 0 is a blue sky, 1 is grey all over */
  cloud = 0;
  /** how thick it snows, 0 to 1 */
  snow = 0;
  /** how much new snow lies on the mountain, 0 to 1; it makes slopes come loose */
  fresh = 0;
  private random = rng(515);
  private isSnowing = false;
  private left = FIRST;

  /** `now` skips the change. */
  set(mode: WeatherKey, now = false) {
    this.mode = mode;
    if (mode === 'changing') {
      this.left = FIRST;
      this.isSnowing = false;
    }
    if (now) {
      this.cloud = this.snow = mode === 'snow' ? 1 : 0;
    }
  }

  update(dt: number) {
    if (this.mode === 'changing') {
      this.left -= dt;
      if (this.left < 0) {
        this.isSnowing = !this.isSnowing;
        const [least, most] = this.isSnowing ? SNOWY : CLEAR;
        this.left = least + (most - least) * this.random();
      }
    }
    const snows = this.mode === 'snow' || (this.mode === 'changing' && this.isSnowing);
    this.cloud = damp(this.cloud, snows ? 1 : 0, 0.14, dt);
    // first it clouds over, then the snow comes
    this.snow = smooth(0.45, 0.95, this.cloud);
    this.fresh = clamp(this.fresh + dt * (this.snow > 0.5 ? 1 / 60 : -1 / 240), 0, 1);
  }
}

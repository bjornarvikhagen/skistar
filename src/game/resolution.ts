import { clamp } from '../math';

/** frames looked at before deciding anything */
const WINDOW = 45;
/** Real pixels per CSS pixel. Below the first only when it is needed to get past 55 frames a second. */
const SOFT = 1;
const SOFTEST = 0.75;
const PLAYABLE = 1 / 55;
/** Seconds for a frame that is quick enough to draw only at every other refresh of a fast screen. */
const EVEN = 1 / 58;
/** how many times in a row it has to be too slow for that */
const TRIES = 3;

/**
 * Finds the sharpest picture that the graphics chip can draw at the full speed of the screen. If a fast screen is too
 * fast for it, `every` becomes 2: an even 60 frames a second looks smoother than anything between 60 and 120.
 */
export class Resolution {
  scale: number;
  /** draw a frame at every refresh of the screen, or at every second one */
  every: 1 | 2 = 1;
  private tooSlow = 0;
  private most: number;
  private times: number[] = [];
  /** seconds without trouble, and how many it takes before trying a sharper picture */
  private calm = 0;
  private patience = 5;
  private justChanged = false;

  /** Starts at the sharpest it may be. */
  constructor(sharpest: number) {
    this.scale = sharpest;
    this.most = sharpest;
  }

  /** Call once a frame, with how often the screen refreshes. Returns true when `scale` has changed. */
  frame(seconds: number, refresh: number) {
    const period = refresh * this.every;
    if (seconds > 0.2) {
      this.times = []; // a pause, not a slow frame
      return false;
    }
    this.times.push(seconds);
    if (this.times.length < WINDOW) {
      return false;
    }
    const time = usual(this.times);
    this.times = [];
    if (this.justChanged) {
      this.justChanged = false; // changing takes a moment itself
      return false;
    }
    const before = this.scale;
    const isLate = time > period * 1.05;
    this.tooSlow = isLate && this.scale <= SOFT ? this.tooSlow + 1 : 0;
    if (this.tooSlow === TRIES && this.every === 1 && refresh * 2 < EVEN) {
      this.every = 2;
      this.patience = 2;
      this.calm = this.tooSlow = 0;
      return false;
    }
    if (isLate) {
      this.soften(time, period);
    } else {
      this.calm += time * WINDOW;
      if (this.calm > this.patience) {
        this.scale = Math.min(this.most, this.scale * 1.08);
        this.calm = 0;
      }
    }
    this.justChanged = this.scale !== before;
    return this.justChanged;
  }

  private soften(time: number, period: number) {
    this.calm = 0;
    const least = Math.min(this.scale, time < PLAYABLE ? SOFT : SOFTEST);
    const wanted = this.scale * clamp(Math.sqrt(period / time) * 0.98, 0.8, 0.94);
    const next = Math.max(least, wanted);
    if (next < this.scale) {
      this.scale = next;
      this.patience = Math.min(60, this.patience * 1.6); // so it doesn't keep going back and forth
    }
  }
}

/** The average without the few slowest: a single hiccup says nothing about the resolution. */
function usual(times: number[]) {
  const most = times.sort((a, b) => a - b).slice(0, Math.floor(times.length * 0.9));
  return most.reduce((sum, time) => sum + time, 0) / most.length;
}

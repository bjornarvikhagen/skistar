import { clamp, lerp } from '../math';

/** Dancing speed until the music has shown its own. */
const SECONDS_PER_BEAT = 60 / 116;

/**
 * Counts beats. It listens to a value that jumps up on every beat and falls again, as `U.uBeat` does, and keeps an even
 * count in between, so that dancers neither jerk nor stop when the music is quiet for a moment.
 */
export class BeatCounter {
  /** beats so far; whole numbers are on the beat */
  count = 0;
  private period = SECONDS_PER_BEAT;
  private since = 0;
  private low = 0;
  private isReady = true;

  /** `strength` is 0 to 1. */
  update(dt: number, strength: number) {
    this.count += dt / this.period;
    this.since += dt;
    this.low = Math.min(this.low + dt * 0.4, strength);
    if (strength < this.low + 0.08) {
      this.isReady = true;
    }
    if (this.isReady && strength > 0.3 && strength > this.low + 0.2) {
      this.hear();
    }
    return this.count;
  }

  private hear() {
    this.isReady = false;
    // the time between two beats, or a few when some were missed or came double
    const beats = Math.max(1, Math.round(this.since / this.period));
    const period = this.since / beats;
    if (period > 0.36 && period < 0.8) {
      this.period = lerp(this.period, period, 0.18);
    }
    this.since = 0;
    const off = this.count - Math.round(this.count);
    this.count -= clamp(off, -0.25, 0.25) * 0.35;
  }
}

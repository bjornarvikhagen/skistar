/** Physics runs in equal steps, however long a frame takes. */
export const STEP = 1 / 120;
const LONGEST_FRAME = 0.1;

export class StepClock {
  private waiting = 0;

  run(dt: number, step: () => void) {
    this.waiting = Math.min(this.waiting + dt, LONGEST_FRAME);
    while (this.waiting >= STEP - 1e-6) {
      step();
      this.waiting -= STEP;
    }
  }
}

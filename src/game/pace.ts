/** Learns how often the screen refreshes, and evens out the time between frames to match. */
export class Pace {
  /** seconds between two refreshes of the screen */
  period = 1 / 60;

  /** Watches frames go by until `until` settles. Call it while loading, when there is little to draw. */
  measure(until: Promise<unknown>) {
    const times: number[] = [];
    let done = false;
    const note = (now: number) => {
      times.push(now);
      if (!done) {
        requestAnimationFrame(note);
      }
    };
    requestAnimationFrame(note);
    const finish = () => {
      done = true;
      this.period = refreshPeriod(times) ?? this.period;
    };
    until.then(finish, finish);
  }

  /** Browsers report frame times with some noise. Whole refreshes make movement perfectly even. */
  even(seconds: number) {
    const refreshes = Math.round(seconds / this.period);
    const exact = refreshes * this.period;
    return refreshes > 0 && Math.abs(seconds - exact) < this.period * 0.2 ? exact : seconds;
  }
}

/** Loading makes many frames late but never early, so the short ones show the true rate. */
export function refreshPeriod(times: number[]) {
  const gaps = times
    .slice(1)
    .map((time, i) => (time - times[i]) / 1000)
    .filter((gap) => gap > 0.003)
    .sort((a, b) => a - b);
  if (gaps.length < 20) {
    return;
  }
  const rate = 1 / gaps[Math.floor(gaps.length * 0.2)];
  const usual = Math.max(1, Math.round(rate / 60)) * 60;
  return 1 / (Math.abs(rate - usual) < usual * 0.04 ? usual : rate);
}

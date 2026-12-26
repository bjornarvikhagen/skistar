/** The parts that keep the game smooth, tried on imaginary screens and graphics chips. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, test } from 'node:test';

// the game leaves out `.ts` when it imports its own files, Node wants it
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
const { Resolution } = await import('../src/game/resolution.ts');
const { Pace, refreshPeriod } = await import('../src/game/pace.ts');

/** Plays for a while on a chip that needs `cost(scale)` seconds a frame. Returns every scale it went through. */
function play(resolution, hertz, seconds, cost) {
  const scales = [resolution.scale];
  for (let time = 0; time < seconds; ) {
    const frame = Math.max(resolution.every / hertz, cost(resolution.scale));
    time += frame;
    if (resolution.frame(frame, 1 / hertz)) {
      scales.push(resolution.scale);
    }
  }
  return scales;
}
const chip = (fixed, perPixel) => (scale) => (fixed + perPixel * scale * scale) / 1000;

describe('resolution', () => {
  test('stays sharp when the chip keeps up', () => {
    assert.deepEqual(play(new Resolution(1.5), 120, 60, chip(2, 2)), [1.5]);
  });
  test('softens until it is fast enough, but not further', () => {
    const resolution = new Resolution(1.5);
    play(resolution, 120, 10, chip(3, 4));
    const frames = [];
    play(resolution, 120, 180, (scale) => {
      frames.push(scale);
      return chip(3, 4)(scale);
    });
    const tooSlow = frames.filter((scale) => chip(3, 4)(scale) > 1.06 / 120);
    assert.ok(tooSlow.length < frames.length * 0.05, `${tooSlow.length} of ${frames.length} frames too slow`);
    assert.ok(Math.min(...frames) > 1.02, `${Math.min(...frames)}`);
  });
  test('gets sharp again after a hard stretch', () => {
    const resolution = new Resolution(1.5);
    play(resolution, 60, 5, chip(10, 10));
    assert.ok(resolution.scale < 1.1);
    play(resolution, 60, 90, chip(2, 2));
    assert.equal(resolution.scale, 1.5);
  });
  test('does not keep going back and forth', () => {
    assert.ok(play(new Resolution(1.5), 120, 180, chip(3, 4)).length < 16);
  });
  test('stays clear at 60 when 120 is out of reach, and goes lower only on slow machines', () => {
    const decent = new Resolution(1.5);
    play(decent, 120, 60, chip(12, 2));
    assert.ok(decent.scale >= 1, `${decent.scale}`);
    const slow = new Resolution(1.5);
    play(slow, 60, 60, chip(20, 15));
    assert.equal(slow.scale, 0.75);
  });
  test('settles on an even 60 when 120 is out of reach, and is sharp again', () => {
    const resolution = new Resolution(1.5);
    play(resolution, 120, 60, chip(9, 3));
    assert.equal(resolution.every, 2);
    assert.equal(resolution.scale, 1.5);
  });
  test('keeps 120 when it can, and never halves an ordinary screen', () => {
    const quick = new Resolution(1.5);
    play(quick, 120, 60, chip(3, 4));
    assert.equal(quick.every, 1);
    const slow = new Resolution(1.5);
    play(slow, 60, 60, chip(20, 15));
    assert.equal(slow.every, 1);
  });
  test('never goes above the sharpness of the screen, and ignores pauses', () => {
    const resolution = new Resolution(1);
    assert.deepEqual(play(resolution, 60, 60, chip(1, 1)), [1]);
    for (let i = 0; i < 200; i++) {
      assert.equal(resolution.frame(2, 1 / 60), false);
    }
  });
});

describe('pace', () => {
  /** Frame times in milliseconds as a browser reports them: a bit noisy, with some frames missed. */
  const watch = (hertz) => {
    const times = [];
    for (let i = 0, refresh = 0; i < 80; i++) {
      refresh += i % 7 === 0 ? 3 : 1;
      times.push((refresh * 1000) / hertz + Math.sin(i * 12.9) * 0.1);
    }
    return times;
  };
  for (const hertz of [60, 75, 120, 144, 240]) {
    test(`recognises a ${hertz} Hz screen`, () => {
      assert.ok(Math.abs(1 / refreshPeriod(watch(hertz)) - hertz) < hertz * 0.04);
    });
  }
  test('gives no answer from too few frames', () => {
    assert.equal(refreshPeriod([0, 16, 33]), undefined);
  });
  test('evens out noise, and leaves odd times alone', () => {
    const pace = new Pace();
    pace.period = 1 / 120;
    assert.equal(pace.even(0.0081), 1 / 120);
    assert.equal(pace.even(0.0169), 2 / 120);
    assert.equal(pace.even(0.0125), 0.0125);
  });
});

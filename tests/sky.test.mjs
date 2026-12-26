/** The clock and the weather: days go round, light changes smoothly, and snow comes and goes. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// the game leaves out `.ts` when it imports its own files, Node wants it
registerHooks({
  resolve: (name, context, next) =>
    name.endsWith('.json')
      ? {
          ...next(name, { ...context, importAttributes: { type: 'json' } }),
          importAttributes: { type: 'json' },
        }
      : next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
const { Day } = await import('../src/world/day.ts');
const { Weather } = await import('../src/world/weather.ts');

test('a whole day goes by: every time of day comes once, and the light never jumps', () => {
  const day = new Day();
  const seen = [day.key];
  const dt = 1 / 30;
  let before = { night: day.night, light: day.light.clone() };
  for (let t = 0; t < 1200; t += dt) {
    day.update(dt);
    if (day.key !== seen.at(-1)) {
      seen.push(day.key);
    }
    assert.ok(Math.abs(day.night - before.night) < 0.02, `night jumps at ${day.hour}`);
    assert.ok(day.light.angleTo(before.light) < 0.02 || day.night > 0.3, `the sun jumps at ${day.hour}`);
    before = { night: day.night, light: day.light.clone() };
  }
  // the morning goes through the same light as the evening, the other way round
  assert.deepEqual(seen.slice(0, 7), ['day', 'golden', 'dusk', 'night', 'dusk', 'golden', 'day']);
});

test('the weather: clear for the first minutes, then snow, and the new snow settles again', () => {
  const weather = new Weather();
  const at = [];
  for (let t = 0; t < 1500; t++) {
    weather.update(1);
    at.push(weather.snow);
    assert.ok(weather.fresh >= 0 && weather.fresh <= 1);
  }
  assert.equal(Math.max(...at.slice(0, 240)), 0);
  const starts = at.filter((snow, i) => snow > 0.5 && at[i - 1] <= 0.5).length;
  assert.ok(starts >= 2 && starts < 8, `${starts} times`);
  weather.set('snow', true);
  assert.ok(weather.snow > 0.95);
  weather.set('clear', true);
  assert.equal(weather.snow, 0);
});

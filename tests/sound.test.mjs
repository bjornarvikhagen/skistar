/** The sounds that are made from scratch: all of them can be heard, none of them crackle. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// the game leaves out `.ts` when it imports its own files, Node wants it
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
const { makeSamples } = await import('../src/audio/samples.ts');
const { loops, hits } = makeSamples();
const power = (samples) => Math.sqrt(samples.reduce((sum, value) => sum + value ** 2, 0) / samples.length);

test('sounds that go on are equally loud and have no seam', () => {
  for (const [name, samples] of Object.entries(loops)) {
    assert.ok(
      samples.every((value) => Math.abs(value) <= 1),
      name,
    );
    assert.ok(power(samples) > 0.07 && power(samples) < 0.17, `${name} ${power(samples)}`);
    const most = samples.reduce(
      (step, value, i) => Math.max(step, i ? Math.abs(value - samples[i - 1]) : 0),
      0,
    );
    const seam = Math.abs(samples[0] - samples.at(-1));
    assert.ok(seam <= most, `${name} ${seam}`);
  }
});

test('single sounds come in different versions, and end in silence', () => {
  for (const [name, versions] of Object.entries(hits)) {
    assert.ok(versions.length > 1, name);
    assert.notDeepEqual(versions[0], versions[1]);
    for (const samples of versions) {
      assert.ok(
        samples.every((value) => Math.abs(value) <= 1),
        name,
      );
      assert.ok(power(samples) > 0.02, name);
      assert.ok(Math.abs(samples.at(-1)) < 0.01, name);
    }
  }
});

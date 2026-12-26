/** The tracks behind the skis: what can be seen of them never reaches from one place to another. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Vector3 } from 'three';

// the game leaves out `.ts` when it imports its own files, Node wants it
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
const { Trails } = await import('../src/world/trails.ts');

/** The longest piece that shows, in metres, and how many there are. */
function pieces(trails) {
  const { index, attributes } = trails.mesh.geometry;
  const [a, b] = [new Vector3(), new Vector3()];
  let longest = 0;
  let count = 0;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k));
    if (corners.some((corner) => attributes.dat.getW(corner) > 0.01)) {
      count++;
      for (const k of [0, 1, 2]) {
        a.fromBufferAttribute(attributes.position, corners[k]);
        b.fromBufferAttribute(attributes.position, corners[(k + 1) % 3]);
        longest = Math.max(longest, a.distanceTo(b));
      }
    }
  }
  return { longest, count };
}
/** Skis straight down from a place. */
function ski(trails, x, s, metres) {
  for (let gone = 0; gone < metres; gone += 0.15) {
    for (const i of [0, 1]) {
      trails.mark(i, new Vector3(x + i * 0.3, 0, -s - gone), 0.1, 0.8, () => 0);
    }
  }
}

test('tracks stay where the skis were', () => {
  const trails = new Trails();
  const check = (what) => {
    const { longest, count } = pieces(trails);
    assert.ok(count > 100, what);
    assert.ok(longest < 1, `${what}: a piece of ${longest.toFixed(1)} m`);
  };
  ski(trails, 5, 300, 30);
  check('from the start');
  ski(trails, 40, 2030, 30);
  check('somewhere else');
  trails.lift(0);
  trails.lift(1);
  ski(trails, 40, 2063, 30);
  check('after a jump');
  ski(trails, 5, 300, 900);
  check('longer than it can remember');
  trails.clear();
  ski(trails, 5, 1300, 30);
  check('after starting over');
});

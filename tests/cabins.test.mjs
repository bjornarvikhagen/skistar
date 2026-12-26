/** Checks on every cabin that people can walk in through the door, and only there. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Vector3 } from 'three';

// the game leaves out `.ts` when it imports its own files, Node wants it, and it only knows plain types by itself
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
  load: (url, context, next) =>
    url.endsWith('.ts') && !url.includes('node_modules')
      ? {
          format: 'module',
          shortCircuit: true,
          source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }),
        }
      : next(url, context),
});
const { Mountain } = await import('../src/world/mountain.ts');
const { DOOR, STEPS } = await import('../src/world/village/plan.ts');

const RADIUS = 0.3;
const mountain = new Mountain();
const label = (cabin) => `${cabin.kind} at ${Math.round(cabin.x)}, ${cabin.s}`;
const groundAt = (cabin, { x, z }) => cabin.floorAt(x, z) ?? mountain.ground(x, -z);

/** One step of a walker, in the world. */
function step(cabin, p, dx, dz) {
  p.x += dx;
  p.z += dz;
  cabin.push(p, RADIUS);
  p.y = groundAt(cabin, p);
}
const outside = (cabin) => {
  const p = cabin.out(new Vector3(cabin.door, 0, -cabin.outer.z - 3));
  p.y = groundAt(cabin, p);
  return p;
};

for (const cabin of mountain.cabins) {
  test(`${label(cabin)}: from the snow to everything inside`, () => {
    const size = 0.1;
    const key = (p) => `${Math.round(p.x / size)},${Math.round(p.z / size)}`;
    const queue = [outside(cabin)];
    const seen = new Map([[key(queue[0]), queue[0]]]);
    while (queue.length) {
      const from = queue.pop();
      for (const [dx, dz] of [
        [size, 0],
        [-size, 0],
        [0, size],
        [0, -size],
      ]) {
        const p = from.clone();
        step(cabin, p, dx, dz);
        if (Math.hypot(p.x - cabin.x, p.z + cabin.s) < 8 && !seen.has(key(p))) {
          seen.set(key(p), p);
          queue.push(p);
        }
      }
    }
    const reached = [...seen.values()].map((p) => cabin.into(p.clone()));
    const { stove, tables, stools, benches, beds, counters, people } = cabin.layout;
    for (const { x, z } of [stove, ...tables, ...stools, ...benches, ...beds, ...counters, ...people]) {
      const near = Math.min(...reached.filter((p) => p.y > -0.05).map((p) => Math.hypot(p.x - x, p.z - z)));
      assert.ok(near < 1.2, `nobody gets closer than ${near} m to what is at ${x}, ${z}`);
    }
  });

  test(`${label(cabin)}: walls are solid, and the snow stays outside`, () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let crossings = 0;
    const p = outside(cabin);
    let heading = 0;
    for (let i = 0; i < 40000; i++) {
      if (i === 20000) {
        p.copy(cabin.out(new Vector3(cabin.door, 0, -1)));
      }
      heading += (random() - 0.5) * 0.7;
      const before = p.clone();
      step(cabin, p, Math.sin(heading) * 0.15, Math.cos(heading) * 0.15);
      if (Math.hypot(p.x - cabin.x, p.z + cabin.s) > 7) {
        p.copy(before);
        heading += Math.PI;
      }
      const at = cabin.into(p.clone());
      if (i !== 20000 && cabin.isInside(p) !== cabin.isInside(before)) {
        crossings++;
        assert.ok(
          Math.abs(at.x - cabin.door) < DOOR.half && at.z < 0,
          `through the wall at ${at.x}, ${at.z}`,
        );
      }
      assert.ok(Math.abs(p.y - before.y) < 0.24, `a step of ${p.y - before.y} m at ${at.x}, ${at.z}`);
    }
    assert.ok(crossings > 1, 'nobody found the door');
    for (let x = -1; x <= 1; x += 0.1) {
      for (let z = -1; z <= 1; z += 0.1) {
        const at = cabin.out(new Vector3(x * cabin.outer.x, 0, z * cabin.outer.z));
        assert.ok(mountain.ground(at.x, -at.z) < cabin.y - 0.15, 'snow on the floor');
      }
    }
  });

  test(`${label(cabin)}: clear of the runs, and closed to skis and cameras`, () => {
    for (let angle = 0; angle < 6.28; angle += 0.2) {
      const [x, s] = [cabin.x + 7 * Math.sin(angle), cabin.s + 7 * Math.cos(angle)];
      assert.ok(cabin.kind !== 'hut' || mountain.edgeAt(x, s) > 0.5, 'stands on a run');
    }
    const skis = cabin.out(new Vector3(cabin.door, 0, -cabin.outer.z - STEPS.landing / 2));
    assert.ok(cabin.keepOut(skis, 0.35));
    assert.equal(cabin.keepOut(skis, 0.3), false);
    const head = cabin.out(new Vector3(0, 1.6, 0));
    for (const [x, y, z] of [
      [12, 2, 0],
      [-12, 2, 0],
      [0, 2, 12],
      [2.4, 2, -12],
      [0, 12, 0],
      [5, 6, 0],
    ]) {
      const to = cabin.out(new Vector3(x, y, z));
      const free = cabin.sightLine(head, to);
      assert.ok(cabin.isInside(head.clone().lerp(to, free)), `sees through to ${x}, ${y}, ${z}`);
    }
    const through = cabin.out(new Vector3(cabin.door, 1.6, -9));
    assert.equal(cabin.sightLine(cabin.out(new Vector3(cabin.door, 1.6, -1)), through), 1);
  });
}

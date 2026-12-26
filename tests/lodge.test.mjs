/** Checks that people can walk around in the lodge, and only leave it by the door. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import * as plan from '../src/world/lodge/plan.ts';

const RADIUS = 0.3;
const SNOW = -plan.FLOOR_ABOVE_SNOW;
const groundAt = (x, z) => plan.floorAt(x, z) ?? SNOW;

/** One step of a walker; the ground is snow beside the lodge. */
function step(p, dx, dz) {
  p.x += dx;
  p.z += dz;
  plan.push(p, RADIUS);
  p.y = groundAt(p.x, p.z);
}

/** Every place that can be reached on foot from the door, on a grid of 10 cm. */
function explore() {
  const size = 0.1;
  const key = (p) => `${Math.round(p.x / size)},${Math.round(p.z / size)}`;
  const start = new Vector3(0, SNOW, plan.PORCH_EDGE - 1.5);
  const seen = new Map([[key(start), start]]);
  const queue = [start];
  while (queue.length) {
    const from = queue.pop();
    for (const [dx, dz] of [
      [size, 0],
      [-size, 0],
      [0, size],
      [0, -size],
    ]) {
      const p = from.clone();
      step(p, dx, dz);
      if (Math.hypot(p.x, p.z) < 18 && !seen.has(key(p))) {
        seen.set(key(p), p);
        queue.push(p);
      }
    }
  }
  return [...seen.values()];
}
const reached = explore();
const nearest = (x, z) => Math.min(...reached.map((p) => Math.hypot(p.x - x, p.z - z)));

test('you can walk from the snow to the map, the gear and every place to be', () => {
  for (const { kind, x, z } of plan.THINGS) {
    assert.ok(nearest(x, z) < 0.12, `${kind} is ${nearest(x, z)} m out of reach`);
  }
  for (const { kind, x, z } of plan.SPOTS) {
    // chairs and benches are solid, so standing beside them counts
    const near = kind === 'sit' || kind === 'bar' ? 0.75 : 0.12;
    assert.ok(nearest(x, z) < near, `${kind} at ${x}, ${z} is ${nearest(x, z)} m out of reach`);
  }
});

test('nobody passes through walls', () => {
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  let crossings = 0;
  for (let walker = 0; walker < 150; walker++) {
    const inside = walker % 2 === 0;
    const p = inside ? new Vector3(0, 0, -3) : new Vector3(0, SNOW, -12);
    let heading = random() * 6.28;
    for (let i = 0; i < 1500; i++) {
      heading += (random() - 0.5) * 0.7;
      const before = p.clone();
      step(p, Math.sin(heading) * 0.2, Math.cos(heading) * 0.2);
      if (Math.hypot(p.x, p.z) > 20) {
        p.copy(before);
        heading += Math.PI;
      }
      if (plan.isInside(p) !== plan.isInside(before)) {
        crossings++;
        const atDoor = Math.abs(p.x) < plan.DOOR.half && p.z < -plan.ROOM_SHAPE.z + 0.5;
        assert.ok(atDoor, `went through the wall at ${p.x}, ${p.z}`);
      }
      const { x, z, wall } = plan.ROOM_SHAPE;
      const inWall = Math.abs(p.x) < x + wall && Math.abs(p.z) < z + wall && !plan.isInside(p);
      assert.ok(!inWall || Math.abs(p.x) < plan.DOOR.half, `stands in the wall at ${p.x}, ${p.z}`);
    }
  }
  assert.ok(crossings > 10, 'nobody found the door');
});

test('the steps lead up to the floor without jumps', () => {
  let last = SNOW;
  for (let z = plan.PORCH_EDGE - 2; z < 0; z += 0.03) {
    const y = groundAt(0, z);
    assert.ok(Math.abs(y - last) < 0.2, `jumps ${y - last} m at ${z}`);
    last = y;
  }
  assert.equal(last, 0);
  assert.equal(plan.floorAt(0, plan.ROOM_SHAPE.z + 1), null);
  assert.equal(plan.floorAt(14, 0), null);
});

test('a camera is stopped by walls and roof but not by the open door', () => {
  const head = new Vector3(0, 1.6, 0);
  const free = (x, y, z) => plan.sightLine(head, new Vector3(x, y, z));
  assert.equal(free(3, 2.4, 3), 1);
  assert.equal(free(0, 1.6, -9), 1);
  for (const to of [
    [14, 2, 0],
    [-14, 2, 0],
    [0, 2, 12],
    [5, 2, -12],
    [0, 14, 0],
    [6, 7, 0],
  ]) {
    const end = head.clone().lerp(new Vector3(...to), free(...to));
    assert.ok(plan.isInside(end), `sees through to ${to}`);
    assert.ok(free(...to) > 0.3, `stops too early towards ${to}`);
  }
  assert.equal(plan.sightLine(new Vector3(0, 1.6, -14), new Vector3(4, 3, -18)), 1);
});

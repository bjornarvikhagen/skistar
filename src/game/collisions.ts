import type * as THREE from 'three';
import type { Skier } from '../skier/skier';
import type { World } from './world';

/** Slower than this, in metres per second, a skier just stops against things. */
const GENTLE = 5;

/** from the door to the far corners of the stairs, in metres */
const STAIRS_REACH = 4.9;
/** how far the skis turn in every step against something, in radians */
const TURN = 0.03;

/** Something the skier is close to. */
export interface Near {
  thing: { x: number; z: number };
  /** metres left until they touch */
  gap: number;
}

function hitHouse({ lodge }: World, pos: THREE.Vector3) {
  if (pos.distanceTo(lodge.doorway) < STAIRS_REACH) {
    return 'Took the stairs';
  }
  return pos.distanceTo(lodge.group.position) < lodge.radius ? 'Hugged the lodge' : 'Knocked on the door';
}

/** Lets a skier run into trees, rocks and houses. Returns what they are near but didn't hit. */
export function collide(world: World, skier: Skier): Near[] {
  const near: Near[] = [];
  const { pos, speed } = skier;
  if (skier.crashed || skier.frozen) {
    return near;
  }
  if (speed < GENTLE) {
    glance(world, skier);
    return near;
  }
  const free = pos.clone();
  const party = world.stage.keepOut(free, 0.35);
  if (party || world.keepOut(free, 0.35)) {
    const wall = pos.clone().multiplyScalar(2).sub(free); // as far inside as they have to go out
    pos.copy(free);
    skier.crash(party ? 'Crashed the party' : hitHouse(world, pos), wall);
    return near;
  }
  const check = (thing: Near['thing'], radius: number, why: string) => {
    const gap = Math.hypot(pos.x - thing.x, pos.z - thing.z) - radius;
    if (gap >= 0) {
      near.push({ thing, gap });
    } else if (!skier.crashed) {
      skier.crash(why, thing);
    }
  };
  world.forest.around(pos.x, pos.z, (tree, radius) => {
    if (pos.y <= tree.y + tree.height * 0.8) {
      check(tree, radius + 0.22, 'Hugged a tree');
    }
  });
  for (const thing of world.props.obstacles) {
    if (Math.abs(thing.z - pos.z) <= 9 && pos.y <= thing.top) {
      check(thing, thing.r * 0.86 + 0.15, thing.hitBy);
    }
  }
  return near;
}

/** Slides along whatever is in the way, and turns the skis along with it. */
function glance(world: World, skier: Skier) {
  const { pos, vel } = skier;
  const [x, z] = [pos.x, pos.z];
  world.push(pos, 0.3, true);
  const [outX, outZ] = [pos.x - x, pos.z - z];
  const out = Math.hypot(outX, outZ);
  if (out < 1e-5) {
    return;
  }
  const into = Math.min(0, (vel.x * outX + vel.z * outZ) / out);
  vel.x -= (outX / out) * into;
  vel.z -= (outZ / out) * into;
  // right of the way out, or left of it?
  const across = Math.cos(skier.yaw) * outX + Math.sin(skier.yaw) * outZ;
  skier.yaw += (across < 0 ? -1 : 1) * TURN;
}

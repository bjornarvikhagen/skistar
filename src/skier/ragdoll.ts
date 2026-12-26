import * as THREE from 'three';
import { clamp } from '../math';
import type { Slope } from '../world/mountain';

/** Joints that carry the falling body, in the order the arrays use. Left and right are always next to each other. */
export const JOINTS = [
  'hipL',
  'hipR',
  'shL',
  'shR',
  'waist',
  'head',
  'elL',
  'elR',
  'haL',
  'haR',
  'knL',
  'knR',
  'anL',
  'anR',
] as const;
export type Joint = (typeof JOINTS)[number];
const J = Object.fromEntries(JOINTS.map((name, i) => [name, i])) as Record<Joint, number>;

/** How thick the body is at each joint, in metres. */
const RADIUS = [0.13, 0.13, 0.115, 0.115, 0.13, 0.15, 0.06, 0.06, 0.055, 0.055, 0.085, 0.085, 0.085, 0.085];
/** One over mass, roughly: how easily each joint is pushed around. */
const LIGHTNESS = [0.5, 0.5, 0.55, 0.55, 0.5, 0.9, 1.5, 1.5, 1.9, 1.9, 1.0, 1.0, 0.8, 0.8];

const GRAVITY = 9.81;
const SUBSTEP = 1 / 240;
/** times per substep that the bones are pulled back to their length */
const ROUNDS = 7;
const TOP_SPEED = 30;

/** Moves a point out of anything with walls. Returns whether it was inside. */
export type Walls = (p: THREE.Vector3, radius: number) => boolean;
/** Calls `visit` for every tree, rock and tower near a place: upright cylinders. */
export type Solids = (
  x: number,
  z: number,
  visit: (x: number, z: number, radius: number, top: number) => void,
) => void;

interface LooseSki {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  turn: THREE.Quaternion;
  spin: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
// reused every substep to avoid making thousands of vectors a second
const tmp = new THREE.Vector3();
const across = new THREE.Vector3();
const front = new THREE.Vector3();
const normal = new THREE.Vector3();
const turn = new THREE.Quaternion();

/**
 * A limp body: point masses held together by bones, joint limits and snow.
 *
 * It uses Verlet integration: a joint has no speed of its own, only a place now (`p`) and a place before. Moving
 * `p` therefore also changes the speed; moving both only shifts the joint. Spin and momentum carry over by themselves.
 */
export class Ragdoll {
  readonly p = JOINTS.map(() => new THREE.Vector3());
  private before = JOINTS.map(() => new THREE.Vector3());
  readonly skis: LooseSki[] = [0, 1].map(() => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    turn: new THREE.Quaternion(),
    spin: new THREE.Vector3(),
  }));
  readonly vel = new THREE.Vector3();
  /** seconds since the body came to rest */
  calm = 0;
  /** hardest knock in the last step, in metres per second */
  hit = 0;
  private time = 0;
  private steps = 0;
  /** pairs of joints at a fixed distance */
  private bones: { a: number; b: number; length: number }[] = [];
  /** pairs of joints that can't come closer or further apart than this */
  private limits: { a: number; b: number; min: number; max: number }[] = [];
  private walls?: Walls;
  private obstacles: { x: number; z: number; r: number; top: number }[] = [];

  constructor(bind: THREE.Vector3[]) {
    const distance = (a: Joint, b: Joint) => bind[J[a]].distanceTo(bind[J[b]]);
    const bone = (a: Joint, b: Joint) => this.bones.push({ a: J[a], b: J[b], length: distance(a, b) });
    const limit = (a: Joint, b: Joint, min: number, max = Infinity) =>
      this.limits.push({ a: J[a], b: J[b], min, max });
    /** the same, as shares of the distance when standing up */
    const flex = (a: Joint, b: Joint, min: number, max: number) =>
      limit(a, b, distance(a, b) * min, distance(a, b) * max);

    bone('hipL', 'hipR');
    bone('waist', 'hipL');
    bone('waist', 'hipR');
    bone('shL', 'shR');
    bone('waist', 'shL');
    bone('waist', 'shR');
    bone('head', 'shL');
    bone('head', 'shR');
    for (const [s, other] of [
      ['L', 'R'],
      ['R', 'L'],
    ] as const) {
      bone(`sh${s}`, `el${s}`);
      bone(`el${s}`, `ha${s}`);
      bone(`hip${s}`, `kn${s}`);
      bone(`kn${s}`, `an${s}`);
      // the torso bends and twists a little
      flex(`sh${s}`, `hip${s}`, 0.72, 1.03);
      flex(`sh${s}`, `hip${other}`, 0.76, 1.05);
      // knees and elbows don't fold flat
      limit(`hip${s}`, `an${s}`, 0.38);
      limit(`sh${s}`, `ha${s}`, 0.2);
      // body parts don't pass through each other
      limit(`ha${s}`, 'waist', 0.21);
      limit(`ha${s}`, 'head', 0.19);
      limit(`el${s}`, 'waist', 0.2);
      limit(`el${s}`, 'head', 0.2);
      limit(`kn${s}`, 'waist', 0.3);
      limit(`kn${s}`, `sh${s}`, 0.27);
      limit(`kn${s}`, `hip${other}`, 0.24);
      limit(`an${s}`, `kn${other}`, 0.2);
      limit(`an${s}`, 'waist', 0.4);
    }
    // no splits
    limit('knL', 'knR', 0.17, 0.75);
    limit('anL', 'anR', 0.19, 1.05);
    flex('head', 'waist', 0.86, 1.02);
  }

  /** Begins a fall with every joint somewhere, at some speed. */
  start(at: THREE.Vector3[], speed: THREE.Vector3[]) {
    at.forEach((p, i) => {
      this.p[i].copy(p);
      this.before[i].copy(p).addScaledVector(speed[i], -SUBSTEP);
    });
    this.time = this.calm = this.hit = this.steps = 0;
    this.obstacles = [];
  }

  step(dt: number, track: Slope, solids?: Solids, walls?: Walls) {
    this.walls = walls;
    this.time += dt;
    this.hit = 0;
    if (this.steps++ % 8 === 0) {
      this.findObstacles(solids);
    }
    const waist = this.p[J.waist];
    const start = waist.clone();
    const substeps = Math.max(1, Math.round(dt / SUBSTEP));
    for (let i = 0; i < substeps; i++) {
      this.substep(track);
    }
    this.vel.lerp(
      tmp
        .copy(waist)
        .sub(start)
        .divideScalar(substeps * SUBSTEP),
      0.2,
    );
    this.calm = this.vel.length() < 1.3 ? this.calm + dt : 0;
    for (const ski of this.skis) {
      slideSki(ski, dt, track);
      this.hitWall(ski);
    }
  }

  private findObstacles(solids?: Solids) {
    const waist = this.p[J.waist];
    this.obstacles = [];
    solids?.(waist.x, waist.z, (x, z, r, top) => {
      if (Math.hypot(x - waist.x, z - waist.z) < r + 3.5) {
        this.obstacles.push({ x, z, r, top });
      }
    });
  }

  private substep(track: Slope) {
    this.move();
    this.brace();
    for (let round = 0; round < ROUNDS; round++) {
      this.holdTogether();
      this.bendTheRightWay();
    }
    for (let i = 0; i < this.p.length; i++) {
      this.hitObstacles(i);
      this.hitWalls(i);
      this.hitSnow(i, track);
    }
  }

  private move() {
    const { p, before } = this;
    const average = normal.set(0, 0, 0);
    let mass = 0;
    for (let i = 0; i < p.length; i++) {
      average.addScaledVector(tmp.copy(p[i]).sub(before[i]), 1 / LIGHTNESS[i]);
      mass += 1 / LIGHTNESS[i];
    }
    average.divideScalar(mass);
    // flailing dies out as the fall goes on; the slide itself keeps its speed
    const settle = 1 - Math.exp(-(0.35 + clamp(this.time - 0.7, 0, 2) * 3.2) * SUBSTEP);
    for (let i = 0; i < p.length; i++) {
      const motion = tmp.copy(p[i]).sub(before[i]).lerp(average, settle);
      const distance = motion.length();
      const most = TOP_SPEED * SUBSTEP;
      if (distance > most) {
        motion.multiplyScalar(most / distance);
      }
      motion.y -= GRAVITY * SUBSTEP * SUBSTEP;
      before[i].copy(p[i]);
      p[i].add(motion);
    }
  }

  /** The first instinct is to curl up and cover the face; then the body goes loose. */
  private brace() {
    const { p } = this;
    const strength = clamp(1.1 - this.time * 0.9, 0.12, 1) * SUBSTEP;
    across.copy(p[J.shR]).sub(p[J.shL]).normalize();
    front.copy(across).cross(tmp.copy(p[J.head]).sub(p[J.waist]).normalize()).negate();
    for (const s of [0, 1]) {
      const side = s ? 1 : -1;
      tmp
        .copy(p[J.head])
        .addScaledVector(front, 0.3)
        .addScaledVector(across, side * 0.13);
      this.pull(J.haL + s, tmp, strength * 5);
      tmp
        .copy(p[J.waist])
        .addScaledVector(front, 0.36)
        .addScaledVector(across, side * 0.14);
      this.pull(J.knL + s, tmp, strength * 3);
    }
  }

  /** Muscles: pulls a joint towards a place, and the waist the other way. Uses up `to`. */
  private pull(joint: number, to: THREE.Vector3, strength: number) {
    const force = to.sub(this.p[joint]).multiplyScalar(strength);
    this.shift(joint, force, 1, 0.8);
    this.shift(J.waist, force.multiplyScalar((-LIGHTNESS[J.waist] / LIGHTNESS[joint]) * 0.5), 1, 0.8);
  }

  /** Moves a joint. `calmly` is the share of the move that does not turn into speed, 0 to 1. */
  private shift(joint: number, by: THREE.Vector3, amount: number, calmly: number) {
    this.p[joint].addScaledVector(by, amount);
    this.before[joint].addScaledVector(by, amount * calmly);
  }

  private holdTogether() {
    for (const { a, b, length } of this.bones) {
      this.setDistance(a, b, length, 1, 0);
    }
    for (const { a, b, min, max } of this.limits) {
      const distance = this.p[a].distanceTo(this.p[b]);
      if (distance < min) {
        this.setDistance(a, b, min, 0.6, 0.85); // limits stop motion, they don't throw it back
      } else if (distance > max) {
        this.setDistance(a, b, max, 0.6, 0.85);
      }
    }
  }

  private setDistance(a: number, b: number, wanted: number, strength: number, calmly: number) {
    const apart = tmp.copy(this.p[b]).sub(this.p[a]);
    const distance = apart.length() || 1e-6;
    apart.multiplyScalar((((distance - wanted) / distance) * strength) / (LIGHTNESS[a] + LIGHTNESS[b]));
    this.shift(a, apart, LIGHTNESS[a], calmly);
    this.shift(b, apart, -LIGHTNESS[b], calmly);
  }

  /** Knees only bend forwards, and the back folds much further forwards than backwards. */
  private bendTheRightWay() {
    const { p } = this;
    across.copy(p[J.hipR]).sub(p[J.hipL]).normalize();
    for (const s of [0, 1]) {
      const [hip, knee, ankle] = [J.hipL + s, J.knL + s, J.anL + s];
      front.copy(across).cross(tmp.copy(p[ankle]).sub(p[hip])).normalize();
      const bend =
        tmp.copy(p[knee]).sub(p[hip]).dot(front) * 0.5 + tmp.copy(p[knee]).sub(p[ankle]).dot(front) * 0.5;
      if (bend < 0.025) {
        const missing = 0.025 - bend;
        this.shift(knee, front, missing * 0.6, 0.85);
        this.shift(hip, front, missing * -0.2, 0.85);
        this.shift(ankle, front, missing * -0.2, 0.85);
      }
    }
    const waist = p[J.waist];
    const up = tmp.copy(waist).multiplyScalar(2).sub(p[J.hipL]).sub(p[J.hipR]).normalize();
    front.copy(across).cross(up).negate();
    const lean = tmp.copy(p[J.shL]).add(p[J.shR]).multiplyScalar(0.5).sub(waist).dot(front);
    if (lean < -0.09) {
      const missing = (-0.09 - lean) * 0.4;
      this.shift(J.shL, front, missing, 0.85);
      this.shift(J.shR, front, missing, 0.85);
      this.shift(J.waist, front, -missing, 0.85);
    }
  }

  /** A loose ski bounces off a house. */
  private hitWall({ pos, vel }: LooseSki) {
    tmp.copy(pos);
    if (this.walls?.(pos, 0.3)) {
      normal.copy(pos).sub(tmp).setY(0).normalize();
      vel.addScaledVector(normal, -1.3 * Math.min(0, vel.dot(normal)));
    }
  }

  /** The house pushes back like a tree does, but it has corners. */
  private hitWalls(i: number) {
    const p = this.p[i];
    tmp.copy(p);
    if (this.walls?.(p, RADIUS[i])) {
      normal.copy(p).sub(tmp).setY(0).normalize();
      this.bounce(i);
    }
  }

  private hitObstacles(i: number) {
    const p = this.p[i];
    for (const { x, z, r, top } of this.obstacles) {
      const distance = Math.hypot(p.x - x, p.z - z) || 1e-5;
      const deep = r + RADIUS[i] - distance;
      if (deep <= 0 || p.y > top) {
        continue;
      }
      normal.set((p.x - x) / distance, 0, (p.z - z) / distance);
      p.addScaledVector(normal, deep);
      this.bounce(i);
    }
  }

  /** Takes away the speed a joint has into `normal`. */
  private bounce(i: number) {
    const motion = tmp.copy(this.p[i]).sub(this.before[i]);
    const into = motion.dot(normal);
    motion.addScaledVector(normal, -into).multiplyScalar(0.93);
    this.before[i].copy(this.p[i]).sub(motion);
    this.hit = Math.max(this.hit, Math.abs(into) / SUBSTEP);
  }

  private hitSnow(i: number, track: Slope) {
    const p = this.p[i];
    const deep = track.height(p.x, -p.z) + RADIUS[i] - p.y;
    if (deep <= 0) {
      return;
    }
    track.normal(p.x, -p.z, normal);
    const push = deep * normal.y;
    p.addScaledVector(normal, push);
    const motion = tmp.copy(p).sub(this.before[i]);
    this.hit = Math.max(this.hit, (push - motion.dot(normal)) / SUBSTEP);
    motion.addScaledVector(normal, -motion.dot(normal));
    // sliding friction, plus ploughing through the top layer
    const friction = (0.5 * push) / (motion.length() || 1e-9);
    const ploughing = (1.1 + this.time * 0.55) * SUBSTEP;
    motion.multiplyScalar(Math.max(0, 1 - friction - ploughing));
    this.before[i].copy(p).sub(motion);
  }
}

/** A ski on its own: flies, lands, turns flat and slides to a stop. */
function slideSki(ski: LooseSki, dt: number, track: Slope) {
  const { pos, vel, spin } = ski;
  vel.y -= GRAVITY * dt;
  pos.addScaledVector(vel, dt);
  const spinning = spin.length();
  if (spinning > 1e-4) {
    const axis = tmp.copy(spin).divideScalar(spinning);
    ski.turn.premultiply(turn.setFromAxisAngle(axis, spinning * dt)).normalize();
  }
  const snow = track.height(pos.x, -pos.z);
  if (pos.y > snow + 0.02) {
    return;
  }
  pos.y = snow + 0.01;
  track.normal(pos.x, -pos.z, normal);
  const into = vel.dot(normal);
  if (into < 0) {
    vel.addScaledVector(normal, -into * 1.15);
  }
  const speed = vel.length();
  if (speed > 1e-4) {
    vel.multiplyScalar(Math.max(0, 1 - ((5.2 + speed * 0.35) * dt) / speed));
  }
  spin.multiplyScalar(Math.exp(-7 * dt));
  const top = tmp.copy(UP).applyQuaternion(ski.turn);
  if (top.dot(normal) < 0) {
    top.negate(); // lies on its top
  }
  const flat = turn.setFromUnitVectors(top, normal).multiply(ski.turn);
  ski.turn.slerp(flat, 1 - Math.exp(-12 * dt)).normalize();
}

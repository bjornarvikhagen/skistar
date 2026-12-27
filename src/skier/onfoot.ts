import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../math';
import type { Pose } from './pose';
import type { Rig } from './rig';

/*
 * How the body moves when it is not skiing: walking, standing, sitting, dancing, talking and so on. Like the rest of the
 * rider it is all calculated. `SkierModel` works out the skiing pose first, and this file then pulls each part towards
 * what it wants, as far as `pose` says.
 *
 * Feet are kept in the world while they stand, so they don't slide. Everything else is relative to the root.
 */

/** Turns for the torso, and where the hips are. */
export interface Torso {
  hips: THREE.Vector3;
  pelvis: THREE.Quaternion;
  spine: THREE.Quaternion;
  chest: THREE.Quaternion;
  head: THREE.Quaternion;
}
export interface Leg {
  ankle: THREE.Vector3;
  boot: THREE.Quaternion;
  /** the way the knee points */
  knee: THREE.Vector3;
}
export interface Arm {
  wrist: THREE.Vector3;
  /** the way the elbow points */
  elbow: THREE.Vector3;
  /** along something held in the fist, away from the thumb */
  grip: THREE.Vector3;
}

interface Foot {
  /** the ground under the ankle, in the world */
  at: THREE.Vector3;
  yaw: number;
  /** toes up is positive, in radians */
  pitch: number;
  lift: number;
  swinging: boolean;
  /** where this step began and will end */
  from: THREE.Vector3;
  fromYaw: number;
  to: THREE.Vector3;
  /** how the ground tilts here: along the foot and across it */
  slope: number;
  roll: number;
}

const ANKLE = 0.1; // above the sole
const HEEL = 0.07;
const BALL = -0.11;
const LEG = 0.796; // a leg that is almost straight
const UPPER_ARM = 0.27;
const FOREARM = 0.23;
const TURN = Math.PI * 2;
/** How far apart the feet are, from the middle. */
const APART = 0.1;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const euler = new THREE.Euler();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const turnTo = (x: number, y: number, z: number) => q1.setFromEuler(euler.set(x, y, z, 'YXZ'));

/** A number from -1 to 1 that is always the same for the same two numbers. */
const chance = (k: number, seed: number) => {
  const s = Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
/** Rests on one value, then moves on to the next, about every `period` seconds: how people shift weight or look around. */
function restless(time: number, period: number, seed: number, moving = 0.5) {
  const t = time / period + chance(1, seed) * 5;
  const k = Math.floor(t);
  const go = smooth(0, moving / period, t - k);
  return lerp(chance(k, seed), chance(k + 1, seed), go);
}

export class OnFoot {
  /** height of the ground at a place in the world; without it the ground is flat, at the root */
  ground: ((x: number, z: number) => number) | null = null;
  /** metres from what you sit on down to the soles, where the root is */
  seat = 0.45;
  /** sitting with skis on: nothing under the feet, as on a chairlift */
  hanging = false;
  /** something to look at, in the world */
  look: THREE.Vector3 | null = null;
  /** beats since the music began; the whole numbers are the beats */
  beat = 0;
  /** which way to dance: 0 bounce, 1 step and touch, 2 twist */
  style = 0;
  /** skis on the shoulder, 0 to 1 */
  carrying = 0;
  /** putting skis on or off: `step-in.ts` moves the arms */
  isChanging = false;
  /** takes a bite or a sip twice as often as other people */
  hungry = false;
  /** how much the mug is at the mouth right now, 0 to 1 */
  sip = 0;
  /** makes everyone look around and shift their weight differently */
  seed = 1;

  private time = 0;
  /** 0 to 1 through two steps: the left foot lands at 0, the right one at 0.5 */
  private phase = 0;
  private stepping = false;
  /** how many times a foot has come down, for the sound */
  footfalls = 0;
  private speed = 0;
  private velocity = new THREE.Vector3();
  private last = new THREE.Vector3(0, Number.NaN, 0);
  private drop = 0;
  private yaw = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private feet: Foot[] = [0, 1].map(() => ({
    at: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    lift: 0,
    swinging: false,
    from: new THREE.Vector3(),
    fromYaw: 0,
    to: new THREE.Vector3(),
    slope: 0,
    roll: 0,
  }));

  constructor(
    private rig: Rig,
    private pose: Pose,
    private root: THREE.Object3D,
  ) {}

  /** True if anything here has a say in the pose. Skiing never gets here. */
  get active() {
    const { walk, sit, dance, talk, warm, mug, wave } = this.pose;
    return walk + sit + dance + talk + warm + mug + wave + this.carrying > 1e-4;
  }

  /** Where a foot touches the ground now, in the world. For footprints, sounds and tests. */
  sole(i: number) {
    const { at, pitch, yaw, swinging } = this.feet[i];
    return { at, yaw, pitch, isDown: !swinging };
  }

  update(dt: number, time: number) {
    this.time = time;
    this.follow(dt);
    if (this.pose.walk > 0) {
      this.walk(dt);
    } else {
      this.last.y = Number.NaN;
    }
  }

  // --- feet -------------------------------------------------------------------------------------------------------

  private groundAt(x: number, z: number) {
    return this.ground ? this.ground(x, z) : this.root.position.y;
  }

  /** How fast the root moves, however it is moved. */
  private follow(dt: number) {
    const { position, quaternion } = this.root;
    v1.set(0, 0, -1).applyQuaternion(quaternion);
    this.yaw = Math.atan2(v1.x, -v1.z);
    const moved = v2.copy(position).sub(this.last);
    if (Number.isNaN(moved.y) || moved.length() > 1.2) {
      this.standAt();
    } else if (dt > 0) {
      moved.y = 0;
      moved.divideScalar(dt);
      this.velocity.lerp(moved, 1 - Math.exp(-18 * dt));
    }
    this.last.copy(position);
    this.speed = this.velocity.length();
  }

  /** Where a foot belongs when standing, in the world. */
  private home(i: number, out: THREE.Vector3) {
    const side = (i ? 1 : -1) * (APART + 0.012) * this.root.scale.x;
    out.copy(this.root.position);
    out.x += Math.cos(this.yaw) * side;
    out.z += Math.sin(this.yaw) * side;
    return out;
  }

  /** Puts both feet down where the root is. */
  private standAt() {
    this.velocity.set(0, 0, 0);
    this.stepping = false;
    this.phase = 0.2;
    this.drop = 0;
    this.feet.forEach((foot, i) => {
      this.home(i, foot.at);
      foot.yaw = this.yaw + (i ? 1 : -1) * 0.13;
      foot.at.y = this.groundAt(foot.at.x, foot.at.z);
      foot.pitch = foot.lift = 0;
      foot.swinging = false;
      this.tiltFoot(foot);
    });
  }

  /** Lays the sole on the slope. */
  private tiltFoot(foot: Foot) {
    if (!this.ground) {
      foot.slope = foot.roll = 0;
      return;
    }
    const { x, z } = foot.at;
    const fx = Math.sin(foot.yaw) * 0.12;
    const fz = -Math.cos(foot.yaw) * 0.12;
    const along = this.ground(x + fx, z + fz) - this.ground(x - fx, z - fz);
    const across = this.ground(x - fz * 0.6, z + fx * 0.6) - this.ground(x + fz * 0.6, z - fx * 0.6);
    // across the edge of a step the foot stays level
    foot.slope = Math.abs(along) > 0.24 ? 0 : clamp(Math.atan(along / 0.24), -0.7, 0.7);
    foot.roll = Math.abs(across) > 0.144 ? 0 : clamp(Math.atan(across / 0.144), -0.45, 0.45);
  }

  private walk(dt: number) {
    const { speed } = this;
    const jog = smooth(1.9, 2.9, speed);
    const moving = speed > 0.12;
    const rate = moving ? clamp(0.62 + 0.36 * speed, 0.7, 1.62) : 1.15;
    const down = lerp(0.62, 0.4, jog); // the share of the time that a foot is on the ground
    const isAway = (foot: Foot, i: number) =>
      this.home(i, v1).setY(foot.at.y).distanceTo(foot.at) > 0.075 ||
      Math.abs(wrap(foot.yaw - this.yaw - (i ? 0.13 : -0.13))) > 0.6;
    if (!this.stepping) {
      const first = this.feet.findIndex(isAway);
      if (moving || first >= 0) {
        this.stepping = true;
        // begin with the foot that is furthest behind
        const behind = (i: number) => v1.copy(this.feet[i].at).sub(this.root.position).dot(this.velocity);
        const i = moving ? Number(behind(1) < behind(0)) : first;
        this.phase = (down + 1e-4 + (i ? 0.5 : 0)) % 1;
      }
    }
    if (this.stepping) {
      this.phase = (this.phase + rate * dt) % 1;
    }
    const stride = smooth(0.1, 0.9, speed);
    this.feet.forEach((foot, i) => {
      const p = (this.phase + i * 0.5) % 1;
      if (this.stepping && p >= down && !foot.swinging && (moving || isAway(foot, i))) {
        foot.swinging = true;
        foot.from.copy(foot.at);
        foot.fromYaw = foot.yaw;
      } else if (foot.swinging && p < down) {
        foot.swinging = false;
        foot.lift = 0;
        this.footfalls++;
        this.tiltFoot(foot);
      }
      if (foot.swinging) {
        this.swing(foot, i, (p - down) / (1 - down), (1 - p) / rate, (down / rate) * 0.46, jog);
      }
      const wanted = this.stepping ? footPitch(p, down, jog) * stride : 0;
      foot.pitch = damp(foot.pitch, wanted, 30, dt);
    });
    if (!moving && this.stepping && !this.feet.some((foot, i) => foot.swinging || isAway(foot, i))) {
      this.stepping = false;
    }
  }

  /** The ground for a foot at `p`: on stairs that is the step its toes are on. */
  private stepAt({ x, z }: THREE.Vector3) {
    const here = this.groundAt(x, z);
    if (!this.ground) {
      return here;
    }
    const toes = this.ground(x + Math.sin(this.yaw) * 0.13, z - Math.cos(this.yaw) * 0.13);
    const rise = toes - here;
    return rise > 0.13 && rise < 0.4 ? toes : here;
  }

  /** Carries a foot forwards to where the body will need it. `u` goes from 0 to 1. */
  private swing(foot: Foot, i: number, u: number, left: number, ahead: number, jog: number) {
    const { to, from, at } = foot;
    const side = i ? 1 : -1;
    this.home(i, to).addScaledVector(this.velocity, left + ahead);
    to.y = this.stepAt(to);
    const go = smooth(0, 1, u);
    at.lerpVectors(from, to, go);
    at.y = Math.max(at.y, this.stepAt(at));
    foot.yaw = foot.fromYaw + wrap(this.yaw + side * lerp(0.13, 0.07, jog) - foot.fromYaw) * go;
    const length = v1.copy(to).sub(from).length();
    const high = lerp(0.045 + Math.min(length, 1) * 0.02, 0.16, jog);
    foot.lift = high * Math.sin(Math.PI * u) ** 1.2 * (1 + (0.5 - u) * jog);
    foot.slope *= 0.9;
    foot.roll *= 0.9;
  }

  /** From the world to the space of the root. */
  private toRoot(p: THREE.Vector3) {
    return p
      .sub(this.root.position)
      .applyQuaternion(q2.copy(this.root.quaternion).invert())
      .divide(this.root.scale);
  }

  /** Where the ankle is when the foot rolls over its heel or its ball, in the root's space. */
  private ankleOf(foot: Foot, pitch: number, out: THREE.Vector3) {
    const pivot = pitch > 0 ? HEEL : BALL;
    out.set(0, ANKLE, -pivot).applyAxisAngle(X, pitch);
    out.z += pivot;
    out.applyQuaternion(this.tiltOf(foot)).applyAxisAngle(Y, -foot.yaw).multiply(this.root.scale);
    out.add(foot.at);
    out.y += foot.lift;
    return this.toRoot(out);
  }
  private tiltOf(foot: Foot) {
    return q2.setFromEuler(euler.set(foot.slope, 0, foot.roll, 'YXZ'));
  }

  /** Leg `i` in its place. Call after the torso is posed. */
  leg(i: number, leg: Leg) {
    const { pose } = this;
    const out = i ? 1 : -1;
    if (pose.walk > 0) {
      const foot = this.feet[i];
      const pitch = this.reachBack(foot, i);
      this.ankleOf(foot, pitch, v1);
      leg.ankle.lerp(v1, pose.walk);
      turnFoot(foot, pitch, q1).premultiply(q2.copy(this.root.quaternion).invert());
      leg.boot.slerp(q1, pose.walk);
      const relative = wrap(foot.yaw - this.yaw);
      leg.knee.lerp(v2.set(Math.sin(relative) + out * 0.07, 0.05, -Math.cos(relative)), pose.walk);
    }
    if (pose.dance > 0) {
      this.danceLeg(i, out, v1, v2);
      leg.ankle.lerp(v1, pose.dance);
      leg.boot.slerp(turnTo(v2.x, v2.y, 0), pose.dance);
      leg.knee.lerp(v3.set(out * 0.25 - Math.sin(v2.y), 0.05, -1), pose.dance);
    }
    if (pose.sit > 0) {
      if (!this.hanging) {
        this.sitAnkle(i, out, v1);
        leg.ankle.lerp(v1, pose.sit);
        leg.boot.slerp(turnTo(0, -out * 0.12, 0), pose.sit);
      }
      leg.knee.lerp(v3.set(out * 0.12, 0.5, -1), pose.sit);
    }
  }

  /** A foot that is left behind lifts its heel more, instead of pulling the hips down. */
  private reachBack(foot: Foot, i: number) {
    if (foot.swinging) {
      return foot.pitch;
    }
    const hip = this.rig.hip(i, v3);
    const isTooFar = (pitch: number) => this.ankleOf(foot, pitch, v1).distanceTo(hip) > LEG;
    if (!isTooFar(foot.pitch) || this.ankleOf(foot, 0, v1).z < hip.z) {
      return foot.pitch;
    }
    let near = -1;
    let far = foot.pitch;
    for (let k = 0; k < 7; k++) {
      const middle = (near + far) / 2;
      if (isTooFar(middle)) {
        far = middle;
      } else {
        near = middle;
      }
    }
    foot.pitch = near; // the swing goes on from here
    return near;
  }

  // --- torso ------------------------------------------------------------------------------------------------------

  torso(torso: Torso, dt: number) {
    const { pose } = this;
    this.sip = this.sipping();
    if (pose.walk > 0) {
      this.walkTorso(torso, dt);
    }
    if (pose.dance > 0) {
      this.danceTorso(torso);
    }
    if (pose.sit > 0) {
      this.sitTorso(torso);
    }
    this.turnHead(torso, dt);
  }

  private walkTorso({ hips, pelvis, spine, chest, head }: Torso, dt: number) {
    const { pose, speed, time, seed } = this;
    const on = pose.walk;
    const jog = smooth(1.9, 2.9, speed);
    const stride = smooth(0.1, 1.1, speed);
    const still = (1 - stride) * (1 - pose.dance);
    // the left foot carries the weight in the middle of its time on the ground
    const swing = Math.cos(this.phase * TURN);
    const weight = Math.cos((this.phase - lerp(0.31, 0.2, jog)) * TURN);
    const bob = Math.cos((this.phase - lerp(0.31, 0.2, jog)) * TURN * 2);
    const lean = restless(time, 6.5, seed, 1.3) * still; // resting on one leg, then on the other
    const breath = Math.sin(time * lerp(1.7, 3.4, stride));
    const uphill = this.uphill();

    // hips stay over the feet, not over the root: people lean into a hill
    v1.set(
      -weight * lerp(0.02, 0.012, jog) * stride + lean * 0.045,
      0.945 - 0.012 * stride - 0.05 * jog + bob * lerp(0.013, -0.03, jog) * stride - Math.abs(lean) * 0.006,
      0.01 - uphill * 0.05,
    );
    v1.y = this.settle(v1, dt, jog);
    hips.lerp(v1, on);
    const hipTurn = -swing * lerp(0.1, 0.13, jog) * stride;
    const hipDrop = -weight * 0.045 * stride - lean * 0.055;
    const forward = 0.025 * stride + 0.13 * jog + clamp(uphill * 0.35, -0.08, 0.22);
    pelvis.slerp(turnTo(-forward * 0.5, hipTurn + lean * 0.05, hipDrop), on);
    spine.slerp(turnTo(-forward * 0.8 - 0.01, -hipTurn * 0.1, -hipDrop * 0.3), on);
    chest.slerp(
      turnTo(
        -forward - 0.03 + breath * 0.008 + pose.warm * -0.1,
        -hipTurn * lerp(0.85, 1.1, jog) - lean * 0.04,
        -hipDrop * 0.55 + Math.sin(time * 0.6 + seed) * 0.008,
      ),
      on,
    );
    // the head stays steady while the rest swings
    head.slerp(turnTo(-0.02 + forward * 0.25 - jog * 0.03, 0, lean * 0.03), on);
  }

  /** How steep it is ahead: positive is up. */
  private uphill() {
    if (!this.ground) {
      return 0;
    }
    const { x, y, z } = this.root.position;
    const rise = this.ground(x + Math.sin(this.yaw) * 0.5, z - Math.cos(this.yaw) * 0.5) - y;
    return clamp(rise / 0.5, -0.8, 0.8);
  }

  /** Lowers the hips just enough for the legs to reach the ground. */
  private settle(hips: THREE.Vector3, dt: number, jog: number) {
    let limit = hips.y;
    this.feet.forEach((foot, i) => {
      if (foot.swinging) {
        return;
      }
      // a foot behind can lift its heel, so it asks for less
      const ankle = this.ankleOf(foot, foot.pitch, v2);
      const isBehind = ankle.z > hips.z + 0.02;
      const across = Math.hypot(ankle.x - hips.x - (i ? 0.092 : -0.092), ankle.z - hips.z);
      const room = Math.sqrt(Math.max(0.09, (LEG - 0.01) ** 2 - (isBehind ? across * 0.72 : across) ** 2));
      limit = Math.min(limit, ankle.y + room + 0.052);
    });
    const wanted = hips.y - limit;
    this.drop = Math.max(damp(this.drop, wanted, wanted > this.drop ? 40 : 11, dt), wanted * (1 - jog * 0.3));
    return hips.y - this.drop;
  }

  private sitTorso({ hips, pelvis, spine, chest, head }: Torso) {
    const { pose, time, seed } = this;
    const on = pose.sit;
    const lean = restless(time, 8, seed + 3, 1.6);
    const breath = Math.sin(time * 1.6) * 0.008;
    // some lean on their knees, some sit back
    const habit = clamp(0.08 + chance(7, seed) * 0.14 + lean * 0.06 + pose.warm * 0.2, -0.1, 0.4);
    const forward = this.hanging ? -0.1 : habit;
    hips.lerp(v1.set(lean * 0.012, this.seat + 0.105, 0), on);
    pelvis.slerp(turnTo(0.2 - forward * 0.35, lean * 0.03, lean * 0.03), on);
    spine.slerp(turnTo(0.06 - forward * 0.8, lean * 0.05, -lean * 0.015), on);
    chest.slerp(turnTo(-0.08 - forward + breath, lean * 0.09, -lean * 0.03), on);
    head.slerp(turnTo(-0.02 - forward * 0.15, 0, 0), on);
  }

  /** Looks at something, or around, and moves with what the person does. */
  private turnHead({ chest, head }: Torso, dt: number) {
    const { pose, time, seed } = this;
    const calm = Math.max(pose.walk, pose.sit);
    let yaw = restless(time, 3.4, seed + 11, 0.45) * 0.42 + restless(time, 9.5, seed + 5, 0.7) * 0.3;
    let pitch = restless(time, 4.6, seed + 17, 0.5) * 0.07;
    const away = smooth(0.3, 1.5, this.speed) * 0.65 * pose.walk;
    yaw *= 1 - away;
    pitch = pitch * (1 - away) - away * 0.05;
    if (this.look) {
      const to = this.toRoot(v1.copy(this.look)).sub(this.rig.headAt(v2));
      // eyes leave the other's face now and then
      yaw = -Math.atan2(to.x, -to.z) + restless(time, 2.7, seed + 23, 0.25) * 0.09;
      pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) + restless(time, 3.1, seed + 29, 0.3) * 0.04;
    }
    yaw *= 1 - pose.dance * 0.6;
    this.lookYaw = damp(this.lookYaw, clamp(yaw, -1.15, 1.15), 7, dt);
    this.lookPitch = damp(this.lookPitch, clamp(pitch, -0.5, 0.45), 7, dt);
    const nod = this.speaking(3) * 0.05 * pose.talk + this.sip * 0.2 * pose.mug;
    const tilt = restless(time, 5.2, seed + 31, 0.8) * 0.05 * calm + this.speaking(4) * 0.04 * pose.talk;
    const share = Math.max(calm, this.look ? Math.max(pose.talk, pose.wave) : 0);
    chest.premultiply(turnTo(0, this.lookYaw * 0.24 * share, 0));
    head
      .premultiply(turnTo(0, this.lookYaw * share, 0))
      .multiply(turnTo(this.lookPitch * share + nod, 0, tilt));
  }

  // --- sitting ----------------------------------------------------------------------------------------------------

  private sitAnkle(i: number, out: number, at: THREE.Vector3) {
    const { seat, seed, time } = this;
    // one foot a little further out; each person their own way
    const ahead = 0.4 + chance(i, seed) * 0.06 + (seat < 0.4 ? 0.1 : 0);
    at.set(out * (0.125 + chance(i + 4, seed) * 0.03), Math.max(ANKLE, seat - 0.335), -ahead);
    // someone taps along
    if (i && chance(3, seed) > 0.2) {
      at.y += Math.max(0, Math.sin(time * 3.1)) * 0.004;
    }
    return at;
  }

  /** A ski that hangs from a foot on the chairlift. */
  hang(i: number, at: THREE.Vector3, turn: THREE.Quaternion) {
    const { pose, seat, time, seed } = this;
    if (!this.hanging || pose.sit <= 0) {
      return;
    }
    const out = i ? 1 : -1;
    const sway = Math.sin(time * 1.1 + i * 1.3 + seed) * 0.05 + Math.sin(time * 0.53 + seed) * 0.05;
    const tips = 0.13 + Math.sin(time * 0.8 + i * 2 + seed) * 0.05;
    v1.set(out * 0.12, seat - 0.48, -0.47 - sway * 0.6);
    at.lerp(v1, pose.sit);
    const toes = out * 0.02 + Math.sin(time * 0.4 + seed) * 0.05;
    turn.slerp(turnTo(tips - sway, toes, out * -0.04), pose.sit);
  }

  // --- dancing ----------------------------------------------------------------------------------------------------

  /** Down on the beat, up between: -1 to 1. */
  private pulse(shift = 0) {
    return Math.cos((this.beat + shift) * TURN);
  }
  /** From side to side, `beats` each way, resting a little at the ends. */
  private sideways(beats: number) {
    const s = Math.sin((this.beat / beats) * Math.PI);
    return Math.sign(s) * Math.abs(s) ** 0.7;
  }

  private danceTorso({ hips, pelvis, spine, chest, head }: Torso) {
    const { pose, style, seed } = this;
    const on = pose.dance;
    const down = this.pulse() * 0.5 + 0.5;
    const side = this.sideways(style === 1 ? 2 : 1);
    const slow = Math.sin((this.beat / 8) * TURN + seed);
    const height = 0.915 - down * (style === 1 ? 0.035 : 0.05);
    if (style === 1) {
      hips.lerp(v1.set(this.stepSide() * 0.17, height, 0), on);
      pelvis.slerp(turnTo(-0.05, side * 0.12, -side * 0.07), on);
      spine.slerp(turnTo(-0.06, side * 0.04, side * 0.04), on);
      chest.slerp(turnTo(-0.09 - down * 0.05, -side * 0.16, side * 0.09), on);
      head.slerp(turnTo(-down * 0.1, side * 0.1, -side * 0.06), on);
    } else if (style === 2) {
      hips.lerp(v1.set(side * 0.03, height - 0.05 - 0.02 * slow, 0.02), on);
      pelvis.slerp(turnTo(-0.06, side * 0.42, -side * 0.06), on);
      spine.slerp(turnTo(-0.1, side * 0.1, side * 0.05), on);
      chest.slerp(turnTo(-0.13, -side * 0.34, side * 0.1), on);
      head.slerp(turnTo(-0.02 - down * 0.06, slow * 0.15, -side * 0.05), on);
    } else {
      hips.lerp(v1.set(side * 0.05, height, 0.02), on);
      pelvis.slerp(turnTo(-0.06 - down * 0.05, side * 0.08, side * 0.09), on);
      spine.slerp(turnTo(-0.07 - down * 0.05, slow * 0.1, -side * 0.02), on);
      chest.slerp(turnTo(-0.06 - down * 0.1, slow * 0.18 - side * 0.05, -side * 0.12), on);
      head.slerp(turnTo(0.05 - down * 0.17, slow * 0.25, -side * 0.08), on);
    }
  }

  /** The hips of step and touch: over the left foot, then over the right one. -1 to 1. */
  private stepSide() {
    const t = (((this.beat - 0.5) % 4) + 4) % 4;
    return smooth(0, 1.5, t) * 2 - 1 - smooth(2, 3.5, t) * 2;
  }

  /** Ankle and (pitch, yaw) of a dancing foot. */
  private danceLeg(i: number, out: number, ankle: THREE.Vector3, turn: THREE.Vector3) {
    const { style, beat } = this;
    let pitch = 0;
    let yaw = -out * 0.16;
    let x = out * 0.125;
    let z = i ? 0.015 : -0.015;
    let lift = 0;
    if (style === 1) {
      // four beats: right foot out, left foot to it, left foot out, right foot to it
      const t = (((beat - 0.5) % 4) + 4) % 4;
      const step = (at: number) => smooth(0.05, 0.75, t - at);
      const hop = (at: number) => Math.sin(clamp((t - at - 0.05) / 0.7, 0, 1) * Math.PI);
      const wide = 0.28;
      const near = 0.06; // the foot that follows ends beside the other
      const first = i ? step(0) : step(2);
      const second = i ? step(3) : step(1);
      x = i ? lerp(-near, wide, first - second) : lerp(near, -wide, 1 - second + first);
      lift = 0.045 * (i ? hop(0) + hop(3) : hop(1) + hop(2));
      // it only touches with its toes
      const touching = i
        ? Math.max(1 - step(0) * 4, 0) * (1 - second) + second
        : second - smooth(0, 0.3, t - 2);
      pitch = -0.45 * clamp(touching, 0, 1);
      z += clamp(touching, 0, 1) * 0.03;
    } else if (style === 2) {
      yaw += this.sideways(1) * 0.62;
      pitch = -0.22;
      x = out * 0.13;
      z = i ? 0.07 : -0.07;
    } else {
      // heels bounce, one after the other
      const s = Math.sin(beat * Math.PI + (i ? 0 : Math.PI));
      pitch = -0.42 * Math.max(0, s) ** 1.2 * (0.5 - this.pulse() * 0.5);
    }
    ankle.set(0, ANKLE, -BALL).applyAxisAngle(X, pitch);
    if (style === 2) {
      ankle.applyAxisAngle(Y, yaw); // turning on the ball of the foot
      ankle.z += BALL;
    } else {
      ankle.z += BALL;
      ankle.applyAxisAngle(Y, yaw);
    }
    ankle.x += x;
    ankle.z += z;
    ankle.y += lift;
    turn.set(pitch, yaw, 0);
  }

  private danceArm(out: number, arm: Arm) {
    const { style, seed, pose } = this;
    const on = pose.dance;
    const down = this.pulse() * 0.5 + 0.5;
    const lag = this.pulse(-0.12) * 0.5 + 0.5;
    const side = this.sideways(style === 1 ? 2 : 1);
    if (style === 1) {
      // loose arms with bent elbows, swinging across
      const across = out * side;
      this.fromChest(out * 0.24 + side * 0.09, -0.24 + across * 0.05 - lag * 0.03, -0.24 - across * 0.07, v1);
      v2.set(-out * 0.25, -0.5, 0.75);
    } else if (style === 2) {
      this.fromChest(out * 0.27 - side * 0.05, -0.17 + out * side * 0.04, -0.2 + out * side * 0.13, v1);
      v2.set(-out * 0.3, -0.35, 0.85);
    } else {
      // hands in the air for eight beats, then lower for eight
      const up = smooth(-0.25, 0.25, Math.sin((this.beat / 16) * TURN + seed * 1.7));
      this.fromChest(out * 0.25 + side * 0.03, -0.17 - lag * 0.06, -0.27, v1);
      const high = 0.42 - down * 0.09 + out * side * 0.05;
      v1.lerp(this.fromChest(out * (0.3 + lag * 0.03) + side * 0.07, high, -0.17, v3), up);
      v2.set(-out * 0.2, lerp(-0.55, -0.9, up), lerp(0.7, 0.25, up));
    }
    arm.wrist.lerp(v1, on);
    arm.grip.lerp(v2, on);
    arm.elbow.lerp(v3.set(out * 0.8, -0.6, 0.5), on);
  }

  // --- arms -------------------------------------------------------------------------------------------------------

  private fromChest(x: number, y: number, z: number, out: THREE.Vector3) {
    const chest = this.rig.frame('chest');
    return out.set(x, y, z).applyQuaternion(chest.turn).add(chest.at);
  }

  /** Arm `i`, after the torso is in place. */
  arm(i: number, arm: Arm) {
    const { pose } = this;
    const out = i ? 1 : -1;
    if (pose.walk > 0) {
      this.swingArm(i, out, arm);
    }
    if (pose.dance > 0) {
      this.danceArm(out, arm);
    }
    if (pose.sit > 0) {
      this.restArm(i, out, arm);
    }
    if (this.carrying > 0 && i === 1 && !this.isChanging) {
      this.holdSkis(arm);
    }
    if (pose.decks > 0) {
      this.playDecks(i, out, arm);
    }
    if (pose.warm > 0) {
      this.warmHand(i, out, arm);
    }
    if (pose.talk > 0) {
      this.gesture(i, out, arm);
    }
    if (pose.mug > 0 && i === 1) {
      this.holdMug(arm);
    }
    if (pose.wave > 0 && i === 1) {
      this.waveHand(arm);
    }
  }

  /** Arms swing against the legs. */
  private swingArm(i: number, out: number, arm: Arm) {
    const { speed, pose, time, seed } = this;
    const jog = smooth(1.9, 2.9, speed);
    const stride = smooth(0.1, 1.3, speed);
    const hasPoles = this.carrying > 0.5 && i === 0;
    // the left foot lands at phase 0, with the right hand in front
    const swing = out * Math.cos((this.phase - 0.03) * TURN);
    const life = Math.sin(time * 0.9 + i * 2 + seed) * 0.02;
    const wide = lerp(0.36, 0.55, jog) * (hasPoles ? 0.5 : 1);
    const shoulder = (swing * wide - 0.02 - jog * 0.12) * stride + 0.03 + life;
    const elbow = lerp(0.3, 0.36 + swing * 0.16, stride) * (1 - jog) + jog * (1.5 + swing * 0.2);
    this.fromChest(out * 0.165, 0.175, -0.01, v1);
    // hands hang a little away from the jacket, and come in when they are in front
    v1.x += out * (lerp(0.085, 0.045, stride) - Math.max(0, swing) * 0.05 * stride - jog * 0.05);
    v1.y -= UPPER_ARM * Math.cos(shoulder) + FOREARM * Math.cos(shoulder + elbow);
    v1.z -= UPPER_ARM * Math.sin(shoulder) + FOREARM * Math.sin(shoulder + elbow);
    arm.wrist.lerp(v1, pose.walk);
    arm.elbow.lerp(v2.set(out * lerp(0.35, 0.5, jog), -0.1, 1), pose.walk);
    // thumbs forwards; at a run the fists point ahead
    v2.set(out * 0.12, lerp(-0.12, -0.75, jog), lerp(1, 0.45, jog));
    if (hasPoles) {
      v2.set(-0.05, -0.18, 1);
    }
    arm.grip.lerp(v2, pose.walk);
  }

  /** Hands in the lap, or on the knees. */
  private restArm(i: number, out: number, arm: Arm) {
    const { pose, seed } = this;
    const hips = this.rig.frame('pelvis').at;
    const further = this.hanging ? 0.02 : chance(7, seed) * 0.05;
    v1.set(out * (0.15 + chance(i + 9, seed) * 0.02), hips.y + 0.12, hips.z - 0.27 - further);
    if (this.hanging) {
      v1.x += out * 0.045;
      v1.z += 0.05;
    }
    arm.wrist.lerp(v1, pose.sit);
    arm.elbow.lerp(v2.set(out * 0.8, -0.35, 0.7), pose.sit);
    // poles hang beside the legs on the chairlift
    v2.set(out * 0.8, -0.1, 0.45);
    if (this.hanging) {
      v2.set(out * 0.12, -1, -0.02);
    }
    arm.grip.lerp(v2, pose.sit);
  }

  /** The right hand steadies the skis on the shoulder. */
  private holdSkis(arm: Arm) {
    const { wrist, elbow, grip } = this.holding();
    arm.wrist.lerp(wrist, this.carrying);
    arm.elbow.lerp(elbow, this.carrying);
    arm.grip.lerp(grip, this.carrying);
  }

  /** The right arm as it holds the skis on the shoulder. */
  holding(): Arm {
    const { wrist, elbow, grip } = this.held;
    this.shoulderSki(wrist, q1);
    wrist.add(v2.set(0.012, -0.045, -0.53).applyQuaternion(q1));
    elbow.set(0.45, -1, 0.1);
    grip.set(0.35, 0.1, 1);
    return this.held;
  }
  private held: Arm = { wrist: new THREE.Vector3(), elbow: new THREE.Vector3(), grip: new THREE.Vector3() };

  /** Where skis lie on the shoulder: tips ahead and down, bindings right behind it. */
  shoulderSki(at: THREE.Vector3, turn: THREE.Quaternion) {
    const chest = this.rig.frame('chest');
    this.fromChest(0.178, 0.345, 0.02, at);
    turn.identity().slerp(chest.turn, 0.6);
    turn.multiply(q2.setFromEuler(euler.set(-0.26, 0.06, 0, 'YXZ')));
    return at.add(v3.set(0, 0, 0.2).applyQuaternion(turn));
  }

  /** A hand on a wheel or a knob, following the music; every other phrase one of them goes up. */
  private playDecks(i: number, out: number, arm: Arm) {
    const { time, seed, beat, pose } = this;
    const reach = restless(time, 2.4, seed + 60 + i * 9, 0.5);
    const nudge = Math.sin(time * 6 + i * 2) * 0.012;
    v1.set(out * (0.24 + 0.14 * reach) + nudge, 1.09, -0.42 - 0.07 * restless(time, 3.1, seed + 71 + i, 0.5));
    const phrase = Math.sin((beat / 32) * TURN + seed);
    const up = i === (seed > 5 ? 0 : 1) ? smooth(0.55, 0.8, phrase) : 0;
    const bounce = 0.06 * this.pulse();
    v1.lerp(v3.set(out * 0.36, 1.86 + bounce, -0.3), up);
    arm.wrist.lerp(v1, pose.decks);
    arm.elbow.lerp(v2.set(out * 0.85, -0.6, 0.35), pose.decks);
    arm.grip.lerp(v2.set(out * 0.1, lerp(-0.35, 1, up), lerp(-0.9, -0.2, up)), pose.decks);
  }

  private warmHand(i: number, out: number, arm: Arm) {
    const { time, seed, pose } = this;
    const rub = smooth(0.25, 0.6, restless(time, 4.2, seed + 41, 0.5));
    const move = Math.sin(time * 9 + i * Math.PI) * 0.028 * rub;
    this.fromChest(
      out * lerp(0.13, 0.045, rub),
      lerp(-0.05, -0.12, rub) + Math.sin(time * 1.3 + i) * 0.008,
      lerp(-0.37, -0.3, rub) + move,
      v1,
    );
    arm.wrist.lerp(v1, pose.warm);
    arm.elbow.lerp(v2.set(out * 0.7, -0.8, 0.4), pose.warm);
    // palms to the fire, or together
    v2.set(out * lerp(1, 0.15, rub), lerp(-0.25, -0.9, rub), lerp(0.25, 0.3, rub));
    arm.grip.lerp(v2, pose.warm);
  }

  /** How a voice comes and goes: about -1 to 1. `part` gives different ones that belong together. */
  private speaking(part: number) {
    const { time, seed } = this;
    return (
      Math.sin(time * 2.3 + part * 1.7 + seed) * 0.6 + Math.sin(time * 3.7 + part * 2.9 + seed * 2) * 0.4
    );
  }

  private gesture(i: number, out: number, arm: Arm) {
    const { time, seed, pose } = this;
    // one hand tells the story, sometimes both, sometimes neither
    const share = smooth(-0.35, 0.05, restless(time, 2.6, seed + 51 + i * 7, 0.5)) * pose.talk;
    if (share <= 0) {
      return;
    }
    const a = this.speaking(i * 3);
    const b = this.speaking(i * 3 + 1);
    this.fromChest(out * (0.2 + a * 0.06), -0.17 + b * 0.05, -0.29 - a * out * 0.04, v1);
    arm.wrist.lerp(v1, share);
    arm.elbow.lerp(v2.set(out * 0.7, -0.75, 0.5), share);
    // the palm turns up while explaining
    arm.grip.lerp(v2.set(out * lerp(-0.2, 0.75, b * 0.5 + 0.5), -0.45, 0.6), share);
  }

  /** Drinks about every ten seconds. */
  private sipping() {
    if (this.pose.mug <= 0) {
      return 0;
    }
    const period = this.hungry ? 4.6 : 9 + chance(2, this.seed) * 2;
    const t = (((this.time + chance(5, this.seed) * 9) % period) + period) % period;
    return smooth(0, 0.9, t) * (1 - smooth(2.1, 3.1, t));
  }

  private holdMug(arm: Arm) {
    const { sip, pose, time, seed } = this;
    const head = this.rig.frame('head');
    this.fromChest(0.115, -0.13 + Math.sin(time * 0.8 + seed) * 0.008, -0.26, v1);
    v2.set(0.108, -0.045, -0.165).applyQuaternion(head.turn).add(head.at);
    v1.lerp(v2, sip);
    v1.z -= Math.sin(sip * Math.PI) * 0.04;
    arm.wrist.lerp(v1, pose.mug);
    arm.elbow.lerp(v2.set(0.75, -0.8, 0.45), pose.mug);
    arm.grip.lerp(v2.set(0.12, -1, -0.62 * smooth(0.6, 1, sip)), pose.mug);
  }

  private waveHand(arm: Arm) {
    const { time, pose } = this;
    const wag = Math.sin(time * 8.5);
    this.fromChest(0.33 + wag * 0.055, 0.43, -0.12, v1);
    arm.wrist.lerp(v1, pose.wave);
    arm.elbow.lerp(v2.set(0.9, -0.6, 0.2), pose.wave);
    arm.grip.lerp(v2.set(1, wag * -0.3, 0.15), pose.wave);
  }
}

/** An angle brought back to between half a turn left and half a turn right. */
const wrap = (angle: number) => angle - Math.round(angle / TURN) * TURN;

function turnFoot(foot: Foot, pitch: number, out: THREE.Quaternion) {
  out.setFromAxisAngle(Y, -foot.yaw);
  out.multiply(q2.setFromEuler(euler.set(foot.slope, 0, foot.roll, 'YXZ')));
  return out.multiply(q2.setFromAxisAngle(X, pitch));
}

/** Heel first, flat, then off over the toes; in the air the toes come up again for the next heel. */
function footPitch(p: number, down: number, jog: number) {
  // ski boots don't bend at the ankle, so the toes come up with the shin
  const land = lerp(0.42, 0.24, jog);
  const push = lerp(-0.6, -0.8, jog);
  if (p < down) {
    const s = p / down;
    return s < 0.5 ? land * (1 - smooth(0, 0.32, s)) : push * smooth(0.55, 1, s) ** 1.3;
  }
  const u = (p - down) / (1 - down);
  return lerp(lerp(push, 0, smooth(0.05, 0.6, u)), land, smooth(0.5, 0.9, u));
}

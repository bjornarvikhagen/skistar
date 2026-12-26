import * as THREE from 'three';
import { clamp, lerp, smooth } from '../math';
import { facing, headingOn } from './directions';
import { FALLEN } from './pose';
import { JOINTS, Ragdoll } from './ragdoll';
import { BIND_JOINTS } from './rig';
import type { Skier } from './skier';

/** seconds to get back up */
const RISE = 1.15;
/** nobody stays down longer than this */
const LONGEST = 3.6;
const jitter = () => Math.random() - 0.5;

/** A fall from start to end: the body goes limp and tumbles, comes to rest, and gets up again. */
export class Fall {
  private doll = new Ragdoll(BIND_JOINTS());
  // where every joint was in the last two steps, so the body can keep the speed it had
  private joints = JOINTS.map(() => new THREE.Vector3());
  private jointsBefore = JOINTS.map(() => new THREE.Vector3());
  private pos = new THREE.Vector3();
  private posBefore = new THREE.Vector3();
  private lastDt = 1 / 120;
  private quietFor = 0;

  constructor(private skier: Skier) {}

  /** Call after every step that is not a fall. */
  remember(dt: number) {
    this.joints.forEach((joint, i) => {
      this.jointsBefore[i].copy(joint);
    });
    this.posBefore.copy(this.pos);
    this.pos.copy(this.skier.pos);
    this.lastDt = Math.max(dt, 1e-3);
    this.skier.model.joints(this.joints);
  }

  start(hit?: { x: number; z: number }) {
    const { model, pos, vel } = this.skier;
    model.joints(this.joints);
    const away = hit ? new THREE.Vector3(pos.x - hit.x, 0, pos.z - hit.z).normalize() : null;
    this.doll.start(this.joints, this.jointSpeeds(away));
    this.doll.vel.copy(vel);
    this.releaseSkis(away);
  }

  private jointSpeeds(away: THREE.Vector3 | null) {
    const { vel } = this.skier;
    const moved = this.pos.clone().sub(this.posBefore);
    const toSide = jitter() * 2.4;
    return JOINTS.map((joint, i) => {
      const speed = vel.clone();
      // the skis stop, the rest does not: 1 at the ankles, 0 from the waist up
      const low = joint.startsWith('an')
        ? 1
        : joint.startsWith('kn')
          ? 0.55
          : joint.startsWith('hip')
            ? 0.15
            : 0;
      if (away) {
        const into = Math.min(0, speed.dot(away));
        speed.addScaledVector(away, -into * (low ? 1.3 : 1.12)).multiplyScalar(0.7);
        speed.y += 1.2 + Math.abs(into) * 0.05;
      } else {
        speed.multiplyScalar(1 - 0.72 * low);
        speed.y += 0.7 * (1 - low);
        speed.x += toSide * (1 - low);
      }
      // plus its own movement in the body, spin and flip included
      const own = this.joints[i].clone().sub(this.jointsBefore[i]).sub(moved);
      return speed.add(own.divideScalar(this.lastDt).clampLength(0, 9));
    });
  }

  private releaseSkis(away: THREE.Vector3 | null) {
    const { model, vel } = this.skier;
    model.root.updateMatrixWorld(true);
    this.doll.skis.forEach((ski, i) => {
      model.skis[i].getWorldPosition(ski.pos);
      model.skis[i].getWorldQuaternion(ski.turn);
      ski.vel.copy(vel).multiplyScalar(0.55 + Math.random() * 0.25);
      if (away) {
        ski.vel.addScaledVector(away, -1.4 * Math.min(0, ski.vel.dot(away)));
      }
      ski.vel.x += (i ? 1 : -1) * (0.8 + Math.random() * 1.6);
      ski.vel.y += 1.2 + Math.random() * 2;
      ski.spin.set(jitter() * 5, jitter() * 12, jitter() * 9);
    });
  }

  step(dt: number, wantsUp: boolean) {
    const { skier } = this;
    skier.crashed += dt;
    this.quietFor -= dt;
    if (skier.rising) {
      skier.rising += dt;
      this.stepAside(dt);
    } else {
      this.tumble(dt);
      const { crashed } = skier;
      const atRest = this.doll.calm > 0.45 && crashed > 1.3;
      if (atRest || crashed > LONGEST || (wantsUp && crashed > 1)) {
        skier.startRising();
        Object.assign(skier.model.pose, FALLEN);
      }
    }
    this.placeBody(dt);
    if (skier.rising >= RISE) {
      skier.recover();
    }
  }

  private tumble(dt: number) {
    const { skier, doll } = this;
    const { pos, track } = skier;
    doll.step(dt, track, skier.solids, skier.walls);
    skier.vel.copy(doll.vel);
    const [hipL, hipR] = doll.p;
    pos.x = (hipL.x + hipR.x) / 2;
    pos.z = (hipL.z + hipR.z) / 2;
    pos.y = lerp(track.height(pos.x, skier.s), (hipL.y + hipR.y) / 2 - 0.13, 0.5);
    if (doll.hit > 2.6 && this.quietFor <= 0) {
      this.quietFor = 0.16;
      skier.on.thud?.(doll.hit);
    }
  }

  /** Don't stand up inside a tree, or against a wall. */
  private stepAside(dt: number) {
    const { pos, solids, walls, track } = this.skier;
    solids?.(pos.x, pos.z, (x, z, radius) => {
      const dx = pos.x - x;
      const dz = pos.z - z;
      const distance = Math.hypot(dx, dz) || 0.01;
      const push = Math.min(radius + 1.1 - distance, 2 * dt);
      if (push > 0) {
        pos.x += (dx / distance) * push;
        pos.z += (dz / distance) * push;
      }
    });
    const free = pos.clone();
    if (walls?.(free, 1.1)) {
      pos.add(free.sub(pos).clampLength(0, 2 * dt));
    }
    pos.y = track.height(pos.x, this.skier.s);
  }

  private placeBody(dt: number) {
    const { skier } = this;
    const { model, pos, up } = skier;
    const { root, pose } = model;
    const risen = clamp(skier.rising / RISE, 0, 1);
    root.position.copy(pos);
    if (skier.rising) {
      skier.track.normal(pos.x, skier.s, skier.normal);
      up.copy(skier.normal);
      root.quaternion.copy(facing(headingOn(up, skier.yaw), up));
      pose.crouch = lerp(1, 0.3, clamp((risen - 0.45) / 0.55, 0, 1) ** 1.4);
      pose.speed = 0;
    } else {
      root.quaternion.identity();
    }
    model.update(dt);
    model.limp(this.doll, smooth(0, 0.75, risen), smooth(0, 0.5, risen));
  }
}

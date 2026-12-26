import * as THREE from 'three';
import { clamp, damp, lerp } from '../gfx';
import type { Track } from '../world/track';
import { BIND_JOINTS, type SkierModel } from './model';
import { JOINTS, Ragdoll, type Solids } from './ragdoll';

export interface Input { steer: number; tuck: boolean; brake: boolean; jump: boolean; grab: boolean; flip: number }
export const noInput = (): Input => ({ steer: 0, tuck: false, brake: false, jump: false, grab: false, flip: 0 });
export type Landing = { air: number; spins: number; flips: number; grab: number; grabKind: number; quality: 'perfect' | 'clean' | 'sketchy'; impact: number };
export interface Events { takeoff?(pop: number): void; land?(l: Landing): void; crash?(why: string): void; thud?(v: number): void; up?(): void }
const UP = new THREE.Vector3(0, 1, 0), TAU = Math.PI * 2;

export class Skier {
  pos = new THREE.Vector3(); vel = new THREE.Vector3();
  yaw = 0;                       // heading; 0 looks straight down the hill, positive to the right
  grounded = true; crashed = 0; edge = 0; charge = 0; airTime = 0; skid = 0; compress = 0;
  spin = 0; flip = 0; private spinV = 0; private flipV = 0; private grabT = 0; private airYaw = 0;
  n = new THREE.Vector3(0, 1, 0); private up = new THREE.Vector3(0, 1, 0);
  frozen = true;
  stats = { speed: 3, turn: 3, pop: 3 };
  private held = false;
  /** after a fall: seconds since getting up began, and a moment of grace afterwards */
  rising = 0; safe = 0; solids?: Solids;
  private doll = new Ragdoll(BIND_JOINTS()); private now = JOINTS.map(() => new THREE.Vector3()); private old = JOINTS.map(() => new THREE.Vector3());
  private nowPos = new THREE.Vector3(); private oldPos = new THREE.Vector3(); private stepDt = 1 / 120; private quiet = 0;
  private cork = 0; private settle = 0; private grabKind = 0; private pitchOut = 0; private revert = 0;

  constructor(readonly model: SkierModel, public track: Track, readonly ev: Events = {}) {}

  get s() { return -this.pos.z; }
  get speed() { return this.vel.length(); }
  reset(s: number, x = this.track.centre(s)) {
    this.pos.set(x, this.track.height(x, s), -s); this.vel.set(0, 0, 0); this.yaw = Math.atan((this.track.centre(s + 6) - this.track.centre(s)) / 6);
    this.grounded = true; this.crashed = 0; this.edge = this.charge = this.airTime = this.spin = this.flip = this.spinV = this.flipV = this.grabT = this.skid = this.compress = 0;
    this.rising = this.safe = this.cork = this.settle = this.pitchOut = this.revert = 0; this.track.normal(x, s, this.n); this.up.copy(this.n); this.held = false; this.place(0.001, noInput(), true);
  }

  step(dt: number, inp: Input) {
    if (this.frozen) return this.place(dt, inp);
    if (this.crashed > 0) return this.slide(dt, inp);
    const st = this.stats, t = this.track, g = 9.81; this.safe = Math.max(0, this.safe - dt);
    if (this.grounded) {
      const { x } = this.pos, s = this.s;
      t.normal(x, s, this.n);
      this.edge = damp(this.edge, inp.steer, inp.steer ? 7 : 9, dt);
      const v0 = this.speed, turn = (1.45 + st.turn * 0.13) * (1 - 0.42 * clamp((v0 - 8) / 26, 0, 1)) * (inp.tuck ? 0.62 : 1) * clamp(v0 / 3, 0.25, 1);
      this.yaw += this.edge * turn * dt * (inp.brake ? 1.25 : 1);
      // with hands off, skis drift back to the fall line
      if (!inp.steer) this.yaw += clamp(Math.atan2(this.vel.x, -this.vel.z) * 0.4 - this.yaw * 0.6, -1, 1) * 0.5 * dt;
      this.yaw = clamp(this.yaw, -1.75, 1.75);
      const f = new THREE.Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); f.addScaledVector(this.n, -f.dot(this.n)).normalize();
      const r = new THREE.Vector3().crossVectors(f, this.n).normalize();
      this.vel.addScaledVector(UP, -g * 1.12 * dt);
      const vn = this.vel.dot(this.n); if (vn < 0) this.vel.addScaledVector(this.n, -vn);
      let vf = this.vel.dot(f), vr = this.vel.dot(r); const vu = this.vel.dot(this.n);
      const off = Math.max(0, Math.abs(x - t.centre(s)) - t.half(s) - 1), deep = clamp(off / 7, 0, 1);
      // edges hold: most of the sideways energy is turned into forward speed
      const grip = lerp(4.6 + st.turn * 0.5, 2.4, deep) * (inp.brake ? 0.55 : 1), kept = vr * Math.exp(-grip * dt);
      // a perfect carve keeps all its energy, never more
      const full = Math.sqrt(vf * vf + vr * vr - kept * kept); vf = Math.sign(vf || 1) * lerp(Math.abs(vf), full, inp.brake ? 0.1 : 0.84); vr = kept;
      this.skid = damp(this.skid, clamp(Math.abs(vr) / 6, 0, 1) + (inp.brake ? clamp(v0 / 9, 0, 1) : 0), 10, dt);
      const drag = (inp.tuck ? 0.0029 : 0.0056) * (1.18 - st.speed * 0.06) + deep * 0.006, fric = 0.30 + deep * 1.5 + (inp.brake ? 8.5 : 0);
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), (fric + drag * vf * vf) * dt);
      if (v0 < 4.5 && !inp.brake) vf += 3.4 * dt;                                             // skate off from a standstill
      this.vel.copy(f).multiplyScalar(vf).addScaledVector(r, vr).addScaledVector(this.n, vu);
      this.bounds(dt);
      // load the legs, let go to pop
      if (inp.jump) { this.charge = Math.min(1, this.charge + dt * 2.6); this.held = true; }
      let pop = 0;
      if (!inp.jump && this.held) { pop = (1.2 + 1.5 * this.charge) * (0.8 + st.pop * 0.09) * (t.kicker(x, s) > 0 ? 0.55 : 1); this.held = false; this.charge = 0; }
      const lip = t.kicker(this.pos.x, this.s) > 0;
      this.pos.addScaledVector(this.vel, dt);
      const h = t.height(this.pos.x, this.s), gapY = this.pos.y - h;
      if (pop) { this.vel.addScaledVector(UP, pop); this.pos.y = Math.max(this.pos.y, h) + 0.03; this.leave(pop); }
      else if (gapY > (lip ? 0.12 : 0.3 + 0.004 * v0)) this.leave(0);
      else { this.compress = damp(this.compress, clamp((-gapY / dt) * 0.02, 0, 0.5), 8, dt); this.pos.y = h; }
    } else {
      this.airTime += dt;
      this.vel.y -= 10.4 * dt;
      this.vel.x += Math.sin(this.airYaw) * inp.steer * 0 * dt;
      this.pos.addScaledVector(this.vel, dt);
      const h = t.height(this.pos.x, this.s), clear = this.pos.y - h;
      // tricks: rotation builds while held; near the snow the skier squares up on their own
      const want = inp.steer * (5.6 + st.pop * 0.35), wantF = inp.flip * (6.2 + st.pop * 0.25);
      const vy = this.vel.y - (t.height(this.pos.x + this.vel.x * 0.1, this.s - this.vel.z * 0.1) - h) / 0.1, ttl = clear / Math.max(0.5, -vy);
      const settle = clear < 40 && vy < 0 && ttl < 0.62; this.settle = damp(this.settle, vy < 0 && ttl < 0.34 ? 1 : 0, 11, dt);
      const nearest = (a: number, m: number) => Math.round(a / m) * m;
      if (inp.steer) this.spinV = damp(this.spinV, want * (1 - this.settle * 0.45), 5.5, dt);
      else { const target = settle || Math.abs(this.spinV) < 2.4 ? nearest(this.spin, Math.PI) : null; if (target !== null) this.spinV = damp(this.spinV, (target - this.spin) * 8, 9, dt); else this.spinV *= Math.exp(-0.9 * dt); }
      if (inp.flip) this.flipV = damp(this.flipV, wantF, 5.5, dt);
      else { const target = settle || Math.abs(this.flipV) < 2.4 ? nearest(this.flip, TAU) : null; if (target !== null) this.flipV = damp(this.flipV, (target - this.flip) * 8, 9, dt); else this.flipV *= Math.exp(-0.7 * dt); }
      this.spin += this.spinV * dt; this.flip += this.flipV * dt;
      if (inp.grab) { if (!this.grabT) this.grabKind = Math.abs(this.flipV) > 1.5 ? 2 : this.spinV < -1 ? 1 : this.spinV > 1 ? 2 : 0; this.grabT += dt; }
      this.edge = damp(this.edge, 0, 6, dt); this.skid = damp(this.skid, 0, 8, dt);
      this.bounds(dt);
      if (clear <= 0) this.touch(h);
    }
    this.place(dt, inp);
  }

  private bounds(dt: number) { // a gentle hand back towards the run, long before the edge of the world
    const d = this.pos.x - this.track.centre(this.s), e = Math.abs(d) - this.track.half(this.s) - 22;
    if (e > 0) { this.vel.x -= Math.sign(d) * Math.min(e * 1.6, 26) * dt; this.yaw -= Math.sign(d) * clamp(e * 0.05, 0, 1.2) * dt; }
  }
  private leave(pop: number) {
    this.grounded = false; this.airTime = 0; this.spin = this.flip = this.grabT = 0; this.flipV = 0; this.airYaw = this.yaw;
    this.settle = 0; this.spinV = 0; this.held = false; this.charge = 0; this.ev.takeoff?.(pop);
  }
  private touch(h: number) {
    this.pos.y = h; this.track.normal(this.pos.x, this.s, this.n);
    const impact = Math.max(0, -this.vel.dot(this.n));
    const tilt = Math.abs(this.flip - Math.round(this.flip / TAU) * TAU), twist = Math.abs(this.spin - Math.round(this.spin / Math.PI) * Math.PI);
    this.vel.addScaledVector(this.n, impact);
    if (this.airTime > 0.3 && (tilt > 0.95 || twist > 1.12 || impact > 17)) return this.crash(tilt > 0.95 ? 'Not quite round' : impact > 17 ? 'Big hit' : 'Caught an edge');
    const quality = tilt < 0.3 && twist < 0.32 ? 'perfect' : tilt < 0.6 && twist < 0.7 ? 'clean' : 'sketchy';
    const l: Landing = { air: this.airTime, spins: Math.round(Math.abs(this.spin) / Math.PI), flips: Math.round(Math.abs(this.flip) / TAU), grab: this.grabT, grabKind: this.grabKind, quality, impact };
    // land backwards and the skis pivot round; land a little short and the body rocks back upright
    this.visualYaw += this.spin - Math.round(this.spin / TAU) * TAU; this.revert = 0.55; this.pitchOut = this.flip - Math.round(this.flip / TAU) * TAU;
    const vh = Math.atan2(this.vel.x, -this.vel.z); this.yaw = clamp(lerp(this.airYaw, vh, 0.85), -1.5, 1.5);
    if (quality === 'sketchy') this.vel.multiplyScalar(0.8);
    this.compress = clamp(impact / 11, 0, 1); this.grounded = true; this.spin = this.flip = this.spinV = this.flipV = 0; this.airTime = 0;
    this.model.pose.wobble = quality === 'sketchy' ? 1.2 : 0;
    this.ev.land?.(l);
  }
  /** Let go of the body. `from` is the thing that was hit, if any. */
  crash(why: string, from?: { x: number; z: number }) {
    if (this.crashed || this.safe > 0) return;
    this.crashed = 0.001; this.rising = 0; this.held = false; this.charge = 0; this.model.joints(this.now);
    const d = this.doll, moved = va.copy(this.nowPos).sub(this.oldPos).clone(), n = from ? new THREE.Vector3(this.pos.x - from.x, 0, this.pos.z - from.z).normalize() : null, side = (Math.random() - 0.5) * 2.4;
    const vel = JOINTS.map((j, i) => {
      // every joint keeps the speed it had, spin and flip included
      const own = this.now[i].clone().sub(this.old[i]).sub(moved).divideScalar(this.stepDt).clampLength(0, 9), v = this.vel.clone(), low = j.startsWith('an') ? 1 : j.startsWith('kn') ? 0.55 : j.startsWith('hip') ? 0.15 : 0;
      if (n) { const into = Math.min(0, v.dot(n)); v.addScaledVector(n, -into * (low ? 1.3 : 1.12)).multiplyScalar(0.7); v.y += 1.2 + Math.abs(into) * 0.05; }
      else { v.multiplyScalar(1 - 0.72 * low); v.y += 0.7 * (1 - low); v.x += side * (1 - low); }            // the skis stop, the rest does not
      return v.add(own);
    });
    d.start(this.now, vel); d.vel.copy(this.vel);
    d.skis.forEach((s, i) => { // bindings release
      const g = this.model.skis[i], R = () => Math.random() - 0.5; this.model.root.updateMatrixWorld(true); g.getWorldPosition(s.p); g.getWorldQuaternion(s.q);
      s.v.copy(this.vel).multiplyScalar(0.55 + Math.random() * 0.25); if (n) s.v.addScaledVector(n, -1.4 * Math.min(0, s.v.dot(n))); s.v.x += (i ? 1 : -1) * (0.8 + Math.random() * 1.6); s.v.y += 1.2 + Math.random() * 2; s.w.set(R() * 5, R() * 12, R() * 9);
    });
    this.grounded = true; this.settle = this.cork = this.pitchOut = 0; this.ev.crash?.(why);
  }
  private slide(dt: number, inp: Input) {
    const d = this.doll, m = this.model, t = this.track; this.crashed += dt; this.quiet -= dt;
    if (!this.rising) {
      d.step(dt, t, this.solids); this.vel.copy(d.vel); const a = d.p[0], b = d.p[1];
      this.pos.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2); this.pos.y = lerp(t.height(this.pos.x, this.s), (a.y + b.y) / 2 - 0.13, 0.5);
      if (d.hit > 2.6 && this.quiet <= 0) { this.quiet = 0.16; this.ev.thud?.(d.hit); }
      if ((d.calm > 0.45 && this.crashed > 1.3) || this.crashed > 3.6 || (inp.jump && this.crashed > 1)) {
        this.rising = 0.001; this.spin = this.flip = this.spinV = this.flipV = 0; this.vel.set(0, 0, 0); this.edge = this.skid = this.compress = 0;
        this.yaw = clamp(Math.atan2(t.centre(this.s + 22) - this.pos.x, 22), -0.7, 0.7); this.visualYaw = this.yaw; t.normal(this.pos.x, this.s, this.n); this.up.copy(this.n);
        Object.assign(m.pose, { crouch: 1, lean: 0, twist: 0, tuck: 0, air: 0, grab: 0, ball: 0, reach: 0, wrap: 0, land: 0, wobble: 0, push: 0, idle: 0 });
      }
    } else {
      this.rising += dt;
      this.solids?.(this.pos.z, (x, z, r) => { const dx = this.pos.x - x, dz = this.pos.z - z, l = Math.hypot(dx, dz) || 0.01, e = r + 1.1 - l; if (e > 0) { this.pos.x += (dx / l) * Math.min(e, 2 * dt); this.pos.z += (dz / l) * Math.min(e, 2 * dt); } });
      this.pos.y = t.height(this.pos.x, this.s);
    }
    const u = clamp(this.rising / 1.15, 0, 1);
    if (this.rising) {
      t.normal(this.pos.x, this.s, this.n); this.up.copy(this.n); const f = va.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); f.addScaledVector(this.up, -f.dot(this.up)).normalize();
      m.root.quaternion.setFromRotationMatrix(m4.makeBasis(vb.crossVectors(f, this.up).normalize(), this.up, vc.copy(f).negate())); m.root.position.copy(this.pos);
      m.pose.crouch = lerp(1, 0.3, clamp((u - 0.45) / 0.55, 0, 1) ** 1.4); m.pose.speed = 0;
    } else { m.root.quaternion.identity(); m.root.position.copy(this.pos); }
    m.update(dt); const e = (x: number) => x * x * (3 - 2 * x); m.limp(d, e(clamp(u / 0.75, 0, 1)), e(clamp(u / 0.5, 0, 1)));
    if (u >= 1) { this.crashed = this.rising = 0; this.safe = 1.2; this.grounded = true; this.vel.set(Math.sin(this.yaw) * 5, -1, -Math.cos(this.yaw) * 5); this.ev.up?.(); }
  }

  /** Turn physics state into a transform and a pose. */
  private place(dt: number, inp: Input, snap = false) {
    const m = this.model, v = this.speed, air = !this.grounded; if (this.crashed) return;
    this.up.lerp(air ? va.copy(UP).lerp(this.n, 0.35) : this.n, snap ? 1 : 1 - Math.exp(-(air ? 2.2 : 14) * dt)).normalize();
    const skidYaw = this.skid * (inp.brake ? 0.95 : 0.28) * (this.edge || (inp.brake ? 0.6 : 0) ? Math.sign(this.edge || 1) : 0);
    this.visualYaw = snap ? this.yaw : damp(this.visualYaw, this.yaw + (air ? 0 : skidYaw), this.revert > 0 ? 6.5 : 12, dt); this.revert -= dt;
    const f = va.set(Math.sin(this.visualYaw), 0, -Math.cos(this.visualYaw)); f.addScaledVector(this.up, -f.dot(this.up)).normalize();
    const r = vb.crossVectors(f, this.up).normalize(), b = vc.copy(f).negate();
    const q = m.root.quaternion.setFromRotationMatrix(m4.makeBasis(r, this.up, b));
    m.root.position.copy(this.pos);
    const X = new THREE.Vector3(1, 0, 0), sp = clamp(this.spinV / 5.5, -1, 1), fl = Math.abs(this.flipV), open = this.settle, turning = air ? 1 - open : 0;
    this.cork = damp(this.cork, sp * (fl > 1.5 ? 0.2 : 0.4) * turning, air ? 4.5 : 12, dt); this.pitchOut = damp(this.pitchOut, 0, 7, dt);
    if (air) { // turn about the centre of mass, tipped off axis like a real spin
      const rot = new THREE.Quaternion().setFromAxisAngle(vc.set(0, 0, 1), -this.cork).multiply(new THREE.Quaternion().setFromAxisAngle(UP, -this.spin)).multiply(new THREE.Quaternion().setFromAxisAngle(X, this.flip));
      const c = new THREE.Vector3(0, lerp(0.98, 0.62, m.pose.crouch), 0), off = c.clone().sub(c.clone().applyQuaternion(rot)).applyQuaternion(q);
      m.root.position.add(off); q.multiply(rot);
    } else if (Math.abs(this.pitchOut) > 0.01) q.multiply(new THREE.Quaternion().setFromAxisAngle(X, this.pitchOut * 0.6));
    const g = clamp(v / 16, 0, 1), lean = air ? 0 : clamp(this.edge * lerp(0.15, 0.98, g), -1.02, 1.02), flipping = air && fl > 1.6, grab = air && inp.grab && open < 0.5 ? 1 : 0;
    const reach = air && inp.flip && this.airTime < 0.17 ? 1 : 0, ball = flipping && !reach && !grab ? turning : 0, wound = !air && inp.jump ? this.charge : 0;
    this.compress = damp(this.compress, 0, 4.5, dt);
    m.ease({ lean: lean * (1 - wound * 0.35), twist: air ? 0 : this.edge * 0.55 * (1 - wound) - inp.steer * wound * 1.5 + skidYaw * 0.8 }, 9, dt);   // shoulders wind up against the spin
    m.ease({ reach, ball, wrap: air ? sp * (grab ? 0.5 : 1) * turning : 0, land: air ? open : 0, mute: this.grabKind === 1 ? 1 : 0, tail: this.grabKind === 2 ? 1 : 0 }, 12, dt);
    m.ease({ air: air ? 1 : 0, grab, tuck: inp.tuck && !air ? 1 : 0, brake: inp.brake && !air ? 1 : 0, speed: v, idle: v < 1.5 && !air ? 1 : 0, spread: 0 }, 9, dt);
    m.ease({ crouch: clamp(0.27 + Math.abs(this.edge) * 0.2 * g + this.charge * 0.55 + this.compress * 0.7 + (inp.tuck && !air ? 0.42 : 0) + (inp.brake && !air ? 0.22 : 0) + (air ? (grab ? 0.62 : ball ? 0.72 : reach ? -0.2 : Math.abs(sp) > 0.4 ? 0.2 * turning : 0.14) - open * 0.12 : 0) - (v < 1.5 ? 0.17 : 0), 0, 1), wobble: 0 }, 10, dt);
    m.ease({ push: !air && v < 5 && v > 0.4 ? 1 : 0 }, 6, dt);
    m.update(dt);
    for (let i = 0; i < this.now.length; i++) this.old[i].copy(this.now[i]); this.oldPos.copy(this.nowPos); this.nowPos.copy(this.pos); this.stepDt = Math.max(dt, 1e-3); m.joints(this.now);
  }
  visualYaw = 0;
}
const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), m4 = new THREE.Matrix4();

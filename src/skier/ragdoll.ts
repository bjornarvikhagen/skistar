import * as THREE from 'three';
import { clamp } from '../gfx';
import type { Track } from '../world/track';

/** Joints that carry the falling body, in the order the arrays use. */
export const JOINTS = ['hipL', 'hipR', 'shL', 'shR', 'waist', 'head', 'elL', 'elR', 'haL', 'haR', 'knL', 'knR', 'anL', 'anR'] as const;
export type Joint = (typeof JOINTS)[number];
const J = Object.fromEntries(JOINTS.map((n, i) => [n, i])) as Record<Joint, number>;
const RADIUS = [0.13, 0.13, 0.115, 0.115, 0.13, 0.15, 0.06, 0.06, 0.055, 0.055, 0.085, 0.085, 0.085, 0.085];
const INV = [0.5, 0.5, 0.55, 0.55, 0.5, 0.9, 1.5, 1.5, 1.9, 1.9, 1.0, 1.0, 0.8, 0.8]; // one over mass, roughly
export type Solids = (z: number, f: (x: number, z: number, r: number, top: number) => void) => void;
export interface LooseSki { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3 }

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), dq = new THREE.Quaternion();

/** A limp body: point masses held together by bones, joint limits and snow. Verlet, so spin and momentum carry over by themselves. */
export class Ragdoll {
  p = JOINTS.map(() => new THREE.Vector3()); private o = JOINTS.map(() => new THREE.Vector3());
  skis: LooseSki[] = [0, 1].map(() => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3() }));
  time = 0; calm = 0; vel = new THREE.Vector3(); hit = 0;
  private links: [number, number, number][] = []; private limits: [number, number, number, number][] = [];
  private trunks: [number, number, number, number][] = []; private tick = 0;

  constructor(bind: THREE.Vector3[]) {
    const d = (x: Joint, y: Joint) => bind[J[x]].distanceTo(bind[J[y]]);
    const link = (x: Joint, y: Joint) => this.links.push([J[x], J[y], d(x, y)]);
    const limit = (x: Joint, y: Joint, lo: number, hi = 9) => this.limits.push([J[x], J[y], lo, hi]);
    link('hipL', 'hipR'); link('waist', 'hipL'); link('waist', 'hipR'); link('shL', 'shR'); link('waist', 'shL'); link('waist', 'shR'); link('head', 'shL'); link('head', 'shR');
    for (const s of ['L', 'R'] as const) {
      const t = s === 'L' ? 'R' : 'L';
      link(`sh${s}`, `el${s}`); link(`el${s}`, `ha${s}`); link(`hip${s}`, `kn${s}`); link(`kn${s}`, `an${s}`);
      limit(`sh${s}`, `hip${s}`, d(`sh${s}`, `hip${s}`) * 0.72, d(`sh${s}`, `hip${s}`) * 1.03); limit(`sh${s}`, `hip${t}`, d(`sh${s}`, `hip${t}`) * 0.76, d(`sh${s}`, `hip${t}`) * 1.05);
      limit(`hip${s}`, `an${s}`, 0.38); limit(`sh${s}`, `ha${s}`, 0.2); limit(`ha${s}`, 'waist', 0.21); limit(`ha${s}`, 'head', 0.19); limit(`el${s}`, 'waist', 0.2); limit(`el${s}`, 'head', 0.2);
      limit(`kn${s}`, 'waist', 0.3); limit(`kn${s}`, `sh${s}`, 0.27); limit(`kn${s}`, `hip${t}`, 0.24); limit(`an${s}`, `kn${t}`, 0.2); limit(`an${s}`, 'waist', 0.4);
    }
    limit('knL', 'knR', 0.17, 0.75); limit('anL', 'anR', 0.19, 1.05); limit('head', 'waist', d('head', 'waist') * 0.86, d('head', 'waist') * 1.02);
  }

  start(at: THREE.Vector3[], v: THREE.Vector3[]) {
    at.forEach((p, i) => { this.p[i].copy(p); this.o[i].copy(p).addScaledVector(v[i], -1 / 240); });
    this.time = this.calm = this.hit = this.tick = 0; this.trunks = [];
  }

  step(dt: number, track: Track, solids?: Solids) {
    this.time += dt; this.hit = 0; const mid = this.p[J.waist];
    if (this.tick++ % 8 === 0 && solids) { this.trunks = []; solids(mid.z, (x, z, r, top) => { if (Math.hypot(x - mid.x, z - mid.z) < r + 3.5) this.trunks.push([x, z, r, top]); }); }
    const sub = Math.max(1, Math.round(dt * 240)), h = 1 / 240, before = c.copy(mid).clone();
    for (let k = 0; k < sub; k++) this.sub(h, track);
    this.vel.lerp(a.copy(mid).sub(before).divideScalar(sub * h), 0.2);
    this.calm = this.vel.length() < 1.3 ? this.calm + dt : 0;
    for (const s of this.skis) this.ski(s, dt, track);
  }

  private sub(h: number, track: Track) {
    const { p, o } = this;
    // flailing dies out as the fall goes on; the slide itself keeps its speed
    const mean = n.set(0, 0, 0); let M = 0; for (let i = 0; i < p.length; i++) { const m = 1 / INV[i]; mean.addScaledVector(a.copy(p[i]).sub(o[i]), m); M += m; } mean.divideScalar(M);
    const loss = 1 - Math.exp(-(0.35 + clamp(this.time - 0.7, 0, 2) * 3.2) * h);
    for (let i = 0; i < p.length; i++) { a.copy(p[i]).sub(o[i]).lerp(mean, loss); const m = a.length(), cap = 30 * h; if (m > cap) a.multiplyScalar(cap / m); a.y -= 9.81 * h * h; o[i].copy(p[i]); p[i].add(a); }
    // the first instinct is to curl up and cover the face; then the body goes loose
    const tone = clamp(1.1 - this.time * 0.9, 0.12, 1) * h, X = b.copy(p[J.shR]).sub(p[J.shL]).normalize(), F = c.copy(X).cross(a.copy(p[J.head]).sub(p[J.waist]).normalize()).negate();
    for (const s of [0, 1]) {
      const sx = s ? 1 : -1; this.pull(J.haL + s, a.copy(p[J.head]).addScaledVector(F, 0.3).addScaledVector(X, sx * 0.13), tone * 5, J.waist);
      this.pull(J.knL + s, a.copy(p[J.waist]).addScaledVector(F, 0.36).addScaledVector(X, sx * 0.14), tone * 3, J.waist);
    }
    for (let it = 0; it < 7; it++) {
      for (const [i, j, d] of this.links) this.hold(i, j, d, 1);
      for (const [i, j, lo, hi] of this.limits) { const d = p[i].distanceTo(p[j]); if (d < lo) this.hold(i, j, lo, 0.6); else if (d > hi) this.hold(i, j, hi, 0.6); }
      this.hinges();
    }
    for (let i = 0; i < p.length; i++) this.touch(i, track, h);
  }
  private pull(i: number, to: THREE.Vector3, k: number, from: number) { a.copy(to).sub(this.p[i]).multiplyScalar(k); this.p[i].add(a); this.o[i].addScaledVector(a, 0.8); a.multiplyScalar((-INV[from] / INV[i]) * 0.5); this.p[from].add(a); this.o[from].addScaledVector(a, 0.8); }
  private hold(i: number, j: number, d: number, k: number) {
    const A = this.p[i], B = this.p[j]; a.copy(B).sub(A); const l = a.length() || 1e-6; a.multiplyScalar(((l - d) / l) * k / (INV[i] + INV[j])); A.addScaledVector(a, INV[i]); B.addScaledVector(a, -INV[j]);
    if (k < 1) { this.o[i].addScaledVector(a, INV[i] * 0.85); this.o[j].addScaledVector(a, -INV[j] * 0.85); } // joint limits stop motion, they don't throw it back
  }
  /** Knees only bend forwards, and the back folds much further forwards than backwards. */
  private hinges() {
    const { p } = this, X = b.copy(p[J.hipR]).sub(p[J.hipL]).normalize();
    for (const s of [0, 1]) {
      const H = p[J.hipL + s], K = p[J.knL + s], A = p[J.anL + s], f = n.copy(X).cross(a.copy(A).sub(H)).normalize(), d = a.copy(K).sub(H).dot(f) * 0.5 + a.copy(K).sub(A).dot(f) * 0.5;
      if (d < 0.025) { const e = 0.025 - d; for (const [P, i, w] of [[K, J.knL + s, 0.6], [H, J.hipL + s, -0.2], [A, J.anL + s, -0.2]] as const) { P.addScaledVector(f, e * w); this.o[i].addScaledVector(f, e * w * 0.85); } }
    }
    const W = p[J.waist], y = a.copy(W).multiplyScalar(2).sub(p[J.hipL]).sub(p[J.hipR]).normalize(), fwd = n.copy(X).cross(y).negate(), lean = a.copy(p[J.shL]).add(p[J.shR]).multiplyScalar(0.5).sub(W).dot(fwd);
    if (lean < -0.09) { const e = (-0.09 - lean) * 0.4; for (const [i, w] of [[J.shL, 1], [J.shR, 1], [J.waist, -1]] as const) { p[i].addScaledVector(fwd, e * w); this.o[i].addScaledVector(fwd, e * w * 0.85); } }
  }
  private touch(i: number, track: Track, h: number) {
    const P = this.p[i], O = this.o[i], r = RADIUS[i];
    for (const [x, z, R, top] of this.trunks) {
      const dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz) || 1e-5, e = R + r - d; if (e <= 0 || P.y > top) continue;
      n.set(dx / d, 0, dz / d); P.addScaledVector(n, e); a.copy(P).sub(O); const vn = a.dot(n); a.addScaledVector(n, -vn).multiplyScalar(0.93).addScaledVector(n, Math.max(0, -vn) * 0.2 * 0); O.copy(P).sub(a); this.hit = Math.max(this.hit, Math.abs(vn) / h);
    }
    const g = track.height(P.x, -P.z), deep = g + r - P.y; if (deep <= 0) return;
    track.normal(P.x, -P.z, n); const push = deep * n.y; P.addScaledVector(n, push);
    a.copy(P).sub(O); const vn = a.dot(n) - push; this.hit = Math.max(this.hit, -vn / h);
    a.addScaledVector(n, -a.dot(n)); const m = a.length() || 1e-9;
    a.multiplyScalar(Math.max(0, 1 - (0.5 * push) / m - (1.1 + this.time * 0.55) * h));      // sliding friction, plus ploughing through the top layer
    O.copy(P).sub(a);
  }
  private ski(s: LooseSki, dt: number, track: Track) {
    s.v.y -= 9.81 * dt; s.p.addScaledVector(s.v, dt); const w = s.w.length(); if (w > 1e-4) s.q.premultiply(dq.setFromAxisAngle(a.copy(s.w).divideScalar(w), w * dt)).normalize();
    const g = track.height(s.p.x, -s.p.z); if (s.p.y > g + 0.02) return;
    s.p.y = g + 0.01; track.normal(s.p.x, -s.p.z, n); const vn = s.v.dot(n); if (vn < 0) s.v.addScaledVector(n, -vn * 1.15);
    const v = s.v.length(); if (v > 1e-4) s.v.multiplyScalar(Math.max(0, 1 - ((5.2 + v * 0.35) * dt) / v)); s.w.multiplyScalar(Math.exp(-7 * dt));
    a.copy(UP).applyQuaternion(s.q); if (a.dot(n) < 0) a.negate(); s.q.slerp(dq.setFromUnitVectors(a, n).multiply(s.q), 1 - Math.exp(-12 * dt)).normalize();
  }
}

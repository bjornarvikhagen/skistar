import * as THREE from 'three';
import { clamp, damp } from '../gfx';
import type { Landing, Skier } from '../skier/physics';
import type { World } from './world';

export interface Hooks { pop(t: string, sub?: string, cls?: string): void; clap(n: number): void; confetti(at: THREE.Vector3, v: THREE.Vector3, n: number): void }
const SPIN = ['', '180', '360', '540', '720', '900', '1080', '1260', '1440'];

/** Style scoring: tricks, gates and close shaves feed flow, flow feeds the multiplier. */
export class Run {
  score = 0; flow = 0; time = 0; done = false; gates = 0; close = 0; top = 0; bestTrick = { name: 'None yet', pts: 0 }; air = 0; falls = 0; combo = 0;
  private gi = 0; private seen = new Set<object>(); private carve = 0;
  constructor(readonly w: World, readonly sk: Skier, readonly h: Hooks) {}
  get mult() { return 1 + Math.floor(this.flow * 7.99 * 0.88); }
  add(pts: number, flow: number) { const p = Math.round(pts * this.mult); this.score += p; this.flow = clamp(this.flow + flow, 0, 1); return p; }
  land(l: Landing) {
    this.air = Math.max(this.air, l.air); if (l.air < 0.45 && !l.spins && !l.flips) return;
    const names: string[] = []; let pts = l.air * 90;
    if (l.spins) { names.push(SPIN[Math.min(l.spins, 8)]); pts += 120 * l.spins * (1 + 0.18 * l.spins); }
    if (l.flips) { names.push(l.flips > 1 ? (l.flips === 2 ? 'Double flip' : 'Triple flip') : 'Flip'); pts += 380 * l.flips * l.flips; }
    if (l.grab > 0.25) { names.push(['Safety grab', 'Mute grab', 'Tail grab'][l.grabKind]); pts += 130 + l.grab * 170; }
    if (names.length > 1) pts *= 1.25;
    pts *= { perfect: 1.35, clean: 1, sketchy: 0.5 }[l.quality]; const name = names.join(' + ') || (l.air > 1.3 ? 'Big air' : 'Air'), p = this.add(pts, l.quality === 'sketchy' ? -0.08 : 0.07 + Math.min(pts, 1600) / 6500);
    if (p > this.bestTrick.pts) this.bestTrick = { name, pts: p };
    this.h.pop(name, `+${p.toLocaleString('en')}${l.quality === 'perfect' ? ', stomped' : l.quality === 'sketchy' ? ', just about' : ''}`, l.quality === 'perfect' && names.length ? 'great' : '');
    if (names.length) { this.h.clap(l.quality === 'perfect' ? 2 : 1); if (l.quality === 'perfect') this.h.confetti(this.sk.pos, this.sk.vel, 36); }
  }
  crash(why: string) { this.falls++; this.flow *= 0.25; this.h.pop('Oof', why, 'bad'); }
  update(dt: number) {
    const k = this.sk, s = k.s, v = k.speed, t = this.w.track; this.time += dt; this.top = Math.max(this.top, v);
    if (!k.crashed) {
      this.score += v * dt * 1.6 * this.mult * (v > 8 ? 1 : 0); this.flow = Math.max(0, this.flow - dt * (v < 7 ? 0.09 : 0.017));
      if (k.grounded && Math.abs(k.edge) > 0.55 && v > 11) { this.carve += dt; this.flow = Math.min(1, this.flow + dt * 0.018); } else this.carve = 0;
    }
    while (this.gi < t.gates.length && t.gates[this.gi].s < s) {
      const g = t.gates[this.gi], f = this.w.props.flags[this.gi++];
      if (Math.abs(k.pos.x - g.x) < g.gap / 2 && k.pos.y - t.ground(k.pos.x, s) < 3 && !k.crashed) { this.gates++; f.hit = 1; this.combo++; const p = this.add(70 + Math.min(this.combo, 10) * 10, 0.05); this.h.clap(1); this.h.pop(`+${p}`, '', 's'); for (const q of [-1, 1]) this.h.confetti(new THREE.Vector3(g.x + (q * g.gap) / 2, t.ground(g.x, g.s) + 1.7, -g.s), k.vel, 16); } else this.combo = 0;
    }
    if (k.crashed || k.frozen) return;
    this.w.forest.around(k.pos.z, (tr, r) => { if (k.pos.y > tr.y + tr.height * 0.8) return; this.near(tr, Math.hypot(k.pos.x - tr.x, k.pos.z - tr.z), r + 0.22, 1.5 + r, v, 'Hugged a tree'); });
    for (const r of this.w.props.rocks) { if (Math.abs(r.z - k.pos.z) > 9 || k.pos.y > r.y) continue; this.near(r, Math.hypot(k.pos.x - r.x, k.pos.z - r.z), r.r * 0.86 + 0.15, r.r + 1.3, v, r.r < 0.5 ? 'Met a lift tower' : r.y > 1e4 ? 'Knocked on the cabin' : 'Found a rock'); }
    if (s > t.def.length) this.done = true;
  }
  private near(o: { x: number; z: number }, d: number, hit: number, close: number, v: number, why: string) {
    if (d < hit) { this.sk.crash(why, o); return; }
    if (d < close && v > 11 && !this.seen.has(o)) { this.seen.add(o); this.close++; const p = this.add(110, 0.045); this.h.pop('Close!', `+${p}`, 's'); }
  }
}

/** Chase camera: sits low behind, swings wide in turns, looks where you're about to be. */
export class Chase {
  pos = new THREE.Vector3(); look = new THREE.Vector3(); fov = 62; private yaw = 0; private roll = 0; private shake = 0; private dist = 5; private fall = 0;
  snap = true;
  bump(a: number) { this.shake = Math.min(1, this.shake + a); }
  update(cam: THREE.PerspectiveCamera, k: Skier, dt: number, t: number, beat: number) {
    const v = k.speed, vy = Math.atan2(k.vel.x, -k.vel.z), want = v > 2 ? vy * 0.8 : k.yaw * 0.8, f = clamp(v / 34, 0, 1), air = k.grounded ? 0 : 1;
    if (this.snap) { this.yaw = want; this.dist = 5; } this.yaw = damp(this.yaw, want, 4.2, dt); this.dist = damp(this.dist, k.crashed ? 3.7 : 4.5 + f * 1.5 + air * 1.4, 3, dt); this.fall = damp(this.fall, k.crashed ? 1 : 0, k.crashed ? 5 : 2.5, dt);
    const slope = v > 3 ? clamp(k.vel.y / Math.max(v, 1), -0.7, 0.3) : -0.22, dir = new THREE.Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw)), right = new THREE.Vector3(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const p = k.pos.clone().addScaledVector(dir, -this.dist).addScaledVector(right, -k.edge * 0.7 * f + this.fall * 2.1); p.y = k.pos.y - slope * this.dist * 0.72 + 1.75 + air * 0.35 - this.fall * 0.35;
    const g = k.track.height(p.x, -p.z) + 0.7; if (p.y < g) p.y = g;
    const l = k.pos.clone().addScaledVector(dir, 6 + f * 5); l.y = k.pos.y + slope * (6 + f * 5) * 0.8 + 1.15;
    l.lerp(new THREE.Vector3(k.pos.x, k.pos.y + 0.35, k.pos.z).addScaledVector(dir, 0.8), this.fall * 0.9);                      // stay with the body when it tumbles
    if (this.snap) { this.pos.copy(p); this.look.copy(l); this.snap = false; }
    const flat = 1 - Math.exp(-17 * dt), up = 1 - Math.exp(-(air ? 7 : 11) * dt); this.pos.x += (p.x - this.pos.x) * flat; this.pos.z += (p.z - this.pos.z) * (1 - Math.exp(-26 * dt)); this.pos.y += (p.y - this.pos.y) * up; this.look.lerp(l, 1 - Math.exp(-13 * dt));
    this.pos.y = Math.max(this.pos.y, k.track.height(this.pos.x, -this.pos.z) + 0.55);
    this.shake *= Math.exp(-5 * dt); const a = this.shake * 0.12 + f * f * 0.007 * (1 - air);
    cam.position.copy(this.pos).add(new THREE.Vector3(Math.sin(t * 47) * a, Math.sin(t * 59 + 1) * a, 0)); cam.lookAt(this.look);
    this.roll = damp(this.roll, -k.edge * 0.075 * f, 4, dt); cam.rotateZ(this.roll);
    this.fov = damp(this.fov, k.crashed ? 52 : 58 + f * 22 + air * 3, 3, dt); cam.fov = this.fov - beat * 0.7 * f; cam.updateProjectionMatrix();
  }
}

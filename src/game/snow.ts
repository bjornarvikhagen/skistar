import * as THREE from 'three';
import { clamp } from '../math';
import type { Skier } from '../skier/skier';
import type { Slope } from '../world/mountain';
import { GRAIN, POWDER, Spray } from '../world/spray';
import { Trails } from '../world/trails';

/** A random number around zero, half a unit either way. */
const jitter = () => Math.random() - 0.5;
/** Rounds up or down at random, so that a fraction per frame adds up to the right number. */
const roundRandomly = (n: number) => Math.floor(n + Math.random());

/** What the snow needs to know about a skier. */
type Plough = Pick<
  Skier,
  'pos' | 's' | 'vel' | 'speed' | 'model' | 'edge' | 'skid' | 'compress' | 'grounded' | 'crashed' | 'rising'
>;

/** What skis and bodies do to the snow: grains, powder and the tracks left behind. */
export class SnowEffects {
  readonly spray = new Spray();
  readonly trails = new Trails();

  /** Call once a frame for each skier. */
  plough(skier: Plough, track: Slope, dt: number, leavesTracks: boolean) {
    const { speed, model } = skier;
    const turn = model.root.quaternion;
    const touching = skier.grounded && !skier.crashed && speed >= 0.4;
    const deep = clamp(track.deep(skier.pos.x, skier.s) / 5, 0, 1);
    const edge = Math.abs(skier.edge);
    model.feet.forEach((foot, i) => {
      const at = foot.clone().applyQuaternion(turn).add(skier.pos);
      if (!touching) {
        if (leavesTracks) {
          this.trails.lift(i);
        }
        return;
      }
      if (leavesTracks) {
        const width = 0.075 + edge * 0.05 + skier.skid * 0.14 + deep * 0.05;
        const depth = clamp(0.62 + edge * 0.4 + deep * 0.3, 0, 1);
        this.trails.mark(i, at, width, depth, (x, s) => track.height(x, s));
      }
      const force =
        (edge * 0.55 + skier.skid * 1.5 + deep * 0.85 + skier.compress * 0.6) * clamp(speed / 15, 0, 1.6);
      this.fromSki(skier, at, force, dt);
    });
    const low = skier.pos.y - track.height(skier.pos.x, skier.s) < 0.35;
    if (skier.crashed && !skier.rising && speed > 1.6 && low) {
      this.fromBody(skier, dt);
    }
  }

  private fromSki(skier: Plough, at: THREE.Vector3, force: number, dt: number) {
    const turn = skier.model.root.quaternion;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    const back = new THREE.Vector3(0, 0, 0.55).applyQuaternion(turn);
    const outside = -Math.sign(skier.edge || 1);
    const turning = Math.abs(skier.edge) + skier.skid > 0.12;
    for (let left = roundRandomly(force * dt * 150); left > 0; left--) {
      const grain = Math.random() < 0.42;
      const out = outside * (1.4 + Math.random() * 3.4) * (0.35 + force * 0.5) * (turning ? 1 : jitter() * 2);
      this.spray.emit(
        at.x + back.x * Math.random() + jitter() * 0.12,
        at.y + 0.04,
        at.z + back.z * Math.random() + jitter() * 0.12,
        skier.vel.x * 0.5 + right.x * out + jitter(),
        0.5 + Math.random() * (1.3 + force * 1.7),
        skier.vel.z * 0.5 + right.z * out + jitter(),
        grain ? GRAIN : POWDER,
        grain ? 0.012 + Math.random() * 0.026 : 0.3 + Math.random() * 0.55,
        grain ? 0.45 + Math.random() * 0.4 : 0.55 + Math.random() * 1.0,
      );
    }
  }

  private fromBody({ pos, vel, speed }: Plough, dt: number) {
    for (let left = roundRandomly(dt * speed * 7); left > 0; left--) {
      const grain = Math.random() < 0.7;
      this.spray.emit(
        pos.x + jitter() * 0.9,
        pos.y + 0.05,
        pos.z + 0.3 + jitter() * 0.8,
        vel.x * 0.35 + jitter() * 3,
        0.6 + Math.random() * (0.8 + speed * 0.1),
        vel.z * 0.35 + jitter() * 2,
        grain ? GRAIN : POWDER,
        grain ? 0.012 + Math.random() * 0.03 : 0.16 + Math.random() * 0.22,
        grain ? 0.6 : 0.45,
      );
    }
  }
}

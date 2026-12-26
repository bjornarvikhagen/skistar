import * as THREE from 'three';
import { clamp } from '../math';
import type { Landing, Skier } from '../skier/skier';
import type { World } from './world';

export interface RunEvents {
  pop(title: string, detail?: string, style?: '' | 's' | 'great' | 'bad'): void;
  clap(times: number): void;
  confetti(at: THREE.Vector3, vel: THREE.Vector3, pieces: number): void;
}

const SPINS = ['', '180', '360', '540', '720', '900', '1080', '1260', '1440'];
const FLIPS = ['', 'Flip', 'Double flip', 'Triple flip'];
const QUALITY = {
  perfect: { points: 1.35, comment: ', stomped' },
  clean: { points: 1, comment: '' },
  sketchy: { points: 0.5, comment: ', just about' },
};
const nameFrom = (names: string[], n: number) => names[Math.min(n, names.length - 1)];

/** One trip down. Tricks, gates and close shaves score and build flow; flow multiplies the score. */
export class Run {
  score = 0;
  /** 0 to 1 */
  flow = 0;
  done = false;
  private time = 0;
  private gatesHit = 0;
  private gatesInARow = 0;
  private nextGate = 0;
  private closeShaves = 0;
  private alreadyShaved = new Set<object>();
  private topSpeed = 0;
  private longestAir = 0;
  private bestTrick = { name: 'None yet', points: 0 };

  constructor(
    private world: World,
    private skier: Skier,
    private on: RunEvents,
  ) {}

  get mult() {
    return 1 + Math.floor(this.flow * 7.99 * 0.88);
  }

  private add(points: number, flow: number) {
    const scored = Math.round(points * this.mult);
    this.score += scored;
    this.flow = clamp(this.flow + flow, 0, 1);
    return scored;
  }

  land({ air, spins, flips, grab, grabName, quality }: Landing) {
    this.longestAir = Math.max(this.longestAir, air);
    if (air < 0.45 && !spins && !flips) {
      return;
    }
    const names: string[] = [];
    let points = air * 90;
    if (spins) {
      names.push(nameFrom(SPINS, spins));
      points += 120 * spins * (1 + 0.18 * spins);
    }
    if (flips) {
      names.push(nameFrom(FLIPS, flips));
      points += 380 * flips * flips;
    }
    if (grab > 0.25) {
      names.push(grabName);
      points += 130 + grab * 170;
    }
    if (names.length > 1) {
      points *= 1.25;
    }
    points *= QUALITY[quality].points;

    const scored = this.add(points, quality === 'sketchy' ? -0.08 : 0.07 + Math.min(points, 1600) / 6500);
    const name = names.join(' + ') || (air > 1.3 ? 'Big air' : 'Air');
    if (scored > this.bestTrick.points) {
      this.bestTrick = { name, points: scored };
    }
    const stomped = quality === 'perfect' && names.length > 0;
    this.on.pop(name, `+${scored.toLocaleString('en')}${QUALITY[quality].comment}`, stomped ? 'great' : '');
    if (names.length) {
      this.on.clap(stomped ? 2 : 1);
    }
    if (stomped) {
      this.on.confetti(this.skier.pos, this.skier.vel, 36);
    }
  }

  crash(why: string) {
    this.flow *= 0.25;
    this.on.pop('Oof', why, 'bad');
  }

  update(dt: number) {
    const { skier } = this;
    const { speed } = skier;
    this.time += dt;
    this.topSpeed = Math.max(this.topSpeed, speed);
    if (!skier.crashed) {
      if (speed > 8) {
        this.score += speed * dt * 1.6 * this.mult;
      }
      this.flow = Math.max(0, this.flow - dt * (speed < 7 ? 0.09 : 0.017));
      const carving = skier.grounded && Math.abs(skier.edge) > 0.55 && speed > 11;
      if (carving) {
        this.flow = Math.min(1, this.flow + dt * 0.018);
      }
    }
    this.checkGates();
    if (skier.crashed || skier.frozen) {
      return;
    }
    this.checkObstacles();
    if (skier.s > this.world.track.def.length) {
      this.done = true;
    }
  }

  private checkGates() {
    const { track, props } = this.world;
    const { pos, vel, s, crashed } = this.skier;
    for (; track.gates[this.nextGate]?.s < s; this.nextGate++) {
      const gate = track.gates[this.nextGate];
      const between = Math.abs(pos.x - gate.x) < gate.gap / 2;
      const lowEnough = pos.y - track.ground(pos.x, s) < 3;
      if (!between || !lowEnough || crashed) {
        this.gatesInARow = 0;
        continue;
      }
      props.gates.wave(this.nextGate);
      this.gatesHit++;
      this.gatesInARow++;
      const scored = this.add(70 + Math.min(this.gatesInARow, 10) * 10, 0.05);
      this.on.clap(1);
      this.on.pop(`+${scored}`, '', 's');
      const y = track.ground(gate.x, gate.s) + 1.7;
      for (const side of [-1, 1]) {
        this.on.confetti(new THREE.Vector3(gate.x + (side * gate.gap) / 2, y, -gate.s), vel, 16);
      }
    }
  }

  private checkObstacles() {
    const { pos } = this.skier;
    this.world.forest.around(pos.z, (tree, radius) => {
      if (pos.y <= tree.y + tree.height * 0.8) {
        this.checkObstacle(tree, radius + 0.22, radius + 1.5, 'Hugged a tree');
      }
    });
    for (const thing of this.world.props.obstacles) {
      if (Math.abs(thing.z - pos.z) <= 9 && pos.y <= thing.top) {
        this.checkObstacle(thing, thing.r * 0.86 + 0.15, thing.r + 1.3, thing.hitBy);
      }
    }
  }

  private checkObstacle(
    thing: { x: number; z: number },
    hitRadius: number,
    closeRadius: number,
    why: string,
  ) {
    const { pos, speed } = this.skier;
    const distance = Math.hypot(pos.x - thing.x, pos.z - thing.z);
    if (distance < hitRadius) {
      this.skier.crash(why, thing);
    } else if (distance < closeRadius && speed > 11 && !this.alreadyShaved.has(thing)) {
      this.alreadyShaved.add(thing);
      this.closeShaves++;
      this.on.pop('Close!', `+${this.add(110, 0.045)}`, 's');
    }
  }

  /** Lines for the results: what, and how it went. */
  summary(): [string, string][] {
    const { name, points } = this.bestTrick;
    const seconds = String(Math.floor(this.time % 60)).padStart(2, '0');
    return [
      ['Best trick', points ? `${name}, ${points.toLocaleString('en')}` : name],
      ['Gates', `${this.gatesHit} of ${this.world.track.gates.length}`],
      ['Close shaves', String(this.closeShaves)],
      ['Longest air', `${this.longestAir.toFixed(1)} s`],
      ['Top speed', `${Math.round(this.topSpeed * 3.6)} km/h`],
      ['Time', `${Math.floor(this.time / 60)}:${seconds}`],
    ];
  }
}

import * as THREE from 'three';
import { clamp } from '../math';
import type { Landing, Ride, Skier } from '../skier/skier';
import type { Piste } from '../world/mountain';
import { LENGTH } from '../world/pistes';
import type { Near } from './collisions';
import type { World } from './world';

export interface RunEvents {
  pop(title: string, detail?: string, style?: '' | 's' | 'great' | 'bad'): void;
  clap(times: number): void;
  confetti(at: THREE.Vector3, vel: THREE.Vector3, pieces: number): void;
  /** the skier went over to another run */
  enter(piste: Piste): void;
}

const SPINS = ['', '180', '360', '540', '720', '900', '1080', '1260', '1440'];
const FLIPS = ['', 'Flip', 'Double flip', 'Triple flip'];
const QUALITY = {
  perfect: { points: 1.35, comment: ', stomped' },
  clean: { points: 1, comment: '' },
  sketchy: { points: 0.5, comment: ', just about' },
};
const nameFrom = (names: string[], n: number) => names[Math.min(n, names.length - 1)];

/** seconds on another run before it counts as a change */
const SETTLE = 0.8;
/** metres from something that is a close shave */
const CLOSE = 1.28;
/** metres beside a run where its gates still count as missed */
const NEARBY = 8;

/** One trip down, on whichever runs the skier likes. Tricks, gates and close shaves score and build flow; flow multiplies the score. */
export class Run {
  score = 0;
  /** 0 to 1 */
  flow = 0;
  done = false;
  private time = 0;
  private gatesHit = 0;
  private gatesInARow = 0;
  /** for every run, the next gate the skier comes to */
  private nextGates: number[];
  /** metres skied on every run */
  private metres: number[];
  private now: Piste;
  private elsewhere = 0;
  private closeShaves = 0;
  private alreadyShaved = new Set<object>();
  private topSpeed = 0;
  private longestAir = 0;
  private railMetres = 0;
  private bestTrick = { name: 'None yet', points: 0 };

  constructor(
    private world: World,
    private skier: Skier,
    private on: RunEvents,
  ) {
    const { pistes } = world.mountain;
    this.now = world.mountain.nearest(skier.pos.x, skier.s);
    this.nextGates = pistes.map(({ gates }) => {
      const next = gates.findIndex((gate) => gate.s > skier.s);
      return next < 0 ? gates.length : next;
    });
    this.metres = pistes.map(() => 0);
  }

  /** The run this trip counts for: the one it spent most of its way on. */
  get piste() {
    return this.world.mountain.pistes[this.metres.indexOf(Math.max(...this.metres))];
  }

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

  /** A rail or a box, from one end towards the other. */
  slide({ kind, metres, spins, sideways }: Ride) {
    if (metres < 2) {
      return;
    }
    this.railMetres += metres;
    const points = (metres * 28 + 130 * spins) * (sideways ? 1.6 : 1);
    const scored = this.add(points, 0.05 + Math.min(points, 1200) / 9000);
    const name = `${sideways ? 'Across the' : 'Along the'} ${kind}${spins ? ` + ${nameFrom(SPINS, spins)}` : ''}`;
    if (scored > this.bestTrick.points) {
      this.bestTrick = { name, points: scored };
    }
    this.on.pop(name, `+${scored.toLocaleString('en')}, ${Math.round(metres)} m`, sideways ? 'great' : '');
    this.on.clap(sideways ? 2 : 1);
  }

  /** An avalanche gave up behind the skier; `closest` is how near it came, in metres. */
  outrun(closest: number) {
    const points = 1200 + 40 * clamp(60 - closest, 0, 60);
    const scored = this.add(points, 0.3);
    if (scored > this.bestTrick.points) {
      this.bestTrick = { name: 'Outran an avalanche', points: scored };
    }
    this.on.pop('Outran it!', `+${scored.toLocaleString('en')}, ${Math.round(closest)} m ahead`, 'great');
    this.on.clap(4);
    this.on.confetti(this.skier.pos, this.skier.vel, 80);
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
    this.follow(dt);
    this.checkGates();
    if (skier.crashed || skier.frozen) {
      return;
    }
    if (skier.s > LENGTH) {
      this.done = true;
    }
  }

  /** Notices when the skier goes over to another run. */
  private follow(dt: number) {
    const { mountain } = this.world;
    const { pos, s, speed } = this.skier;
    const nearest = mountain.nearest(pos.x, s);
    this.metres[nearest.index] += speed * dt;
    const isOn = Math.abs(pos.x - nearest.centre(s)) < nearest.half(s);
    this.elsewhere = nearest !== this.now && isOn ? this.elsewhere + dt : 0;
    if (this.elsewhere > SETTLE && s < LENGTH - 120) {
      this.now = nearest;
      this.elsewhere = 0;
      this.on.enter(nearest);
    }
  }

  private checkGates() {
    const { mountain, props } = this.world;
    const { pos, vel, s, crashed } = this.skier;
    for (const piste of mountain.pistes) {
      const { gates, index } = piste;
      for (; gates[this.nextGates[index]]?.s < s; this.nextGates[index]++) {
        const gate = gates[this.nextGates[index]];
        const between = Math.abs(pos.x - gate.x) < gate.gap / 2;
        const lowEnough = pos.y - mountain.ground(pos.x, s) < 3;
        if (!between || !lowEnough || crashed) {
          if (Math.abs(pos.x - piste.centre(s)) < piste.half(s) + NEARBY) {
            this.gatesInARow = 0;
          }
          continue;
        }
        props.gates.wave(gate);
        this.gatesHit++;
        this.gatesInARow++;
        const scored = this.add(70 + Math.min(this.gatesInARow, 10) * 10, 0.05);
        this.on.clap(1);
        this.on.pop(`+${scored}`, '', 's');
        const y = mountain.ground(gate.x, gate.s) + 1.7;
        for (const side of [-1, 1]) {
          this.on.confetti(new THREE.Vector3(gate.x + (side * gate.gap) / 2, y, -gate.s), vel, 16);
        }
      }
    }
  }

  /** Points for getting close to things without touching them. */
  shave(near: Near[]) {
    for (const { thing, gap } of near) {
      if (gap < CLOSE && this.skier.speed > 11 && !this.alreadyShaved.has(thing)) {
        this.alreadyShaved.add(thing);
        this.closeShaves++;
        this.on.pop('Close!', `+${this.add(110, 0.045)}`, 's');
      }
    }
  }

  /** Lines for the results: what, and how it went. */
  summary(): [string, string][] {
    const { name, points } = this.bestTrick;
    const seconds = String(Math.floor(this.time % 60)).padStart(2, '0');
    return [
      ['Best trick', points ? `${name}, ${points.toLocaleString('en')}` : name],
      ['Gates', `${this.gatesHit} of ${this.piste.gates.length}`],
      ['Close shaves', String(this.closeShaves)],
      ...(this.railMetres ? [['On rails', `${Math.round(this.railMetres)} m`] as [string, string]] : []),
      ['Longest air', `${this.longestAir.toFixed(1)} s`],
      ['Top speed', `${Math.round(this.topSpeed * 3.6)} km/h`],
      ['Time', `${Math.floor(this.time / 60)}:${seconds}`],
    ];
  }
}

import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../math';
import type { Skier } from '../skier/skier';
import { rng } from '../world/noise';
import { PowderCloud } from '../world/wild/powder-cloud';
import type { SnowEffects } from './snow';
import type { World } from './world';

/** how much new snow it takes */
const LOOSE = 0.75;
/** metres down the run where one can start, and where it runs out at the latest */
const HIGHEST = 260;
const LOWEST = 1250;
const LAST = 1880;
/** metres behind the skier where it breaks loose, how far it goes, and half its width in front of them */
const HEAD_START = 70;
const REACH = 640;
const TONGUE = 13;

export interface AvalancheEvents {
  /** it has just broken loose, far behind */
  warn(): void;
  caught(): void;
  /** it ran out behind the skier; `closest` in metres */
  escaped(closest: number): void;
  shake(amount: number): void;
}

/** After fresh snow the slope can come loose behind you. Go straight and you get away; dawdle and it takes you. */
export class Avalanche {
  readonly cloud = new PowderCloud();
  /** metres down the mountain, while one is on its way */
  private front: number | null = null;
  private start = 0;
  private speed = 0;
  private closest = Infinity;
  private hasCaught = false;
  private x = 0;
  private due = 0;
  private random = rng(99);

  constructor(
    private world: World,
    private on: AvalancheEvents,
  ) {}

  /** How close it is, 0 to 1, for the ears. */
  near = 0;
  get isRunning() {
    return this.front !== null;
  }

  stop() {
    this.front = null;
    this.near = 0;
  }

  /** `isRacing` is false where nothing should happen: on foot, at the finish, or with other players. */
  update(dt: number, hero: Skier, snow: SnowEffects, isRacing: boolean) {
    this.cloud.update();
    if (!isRacing) {
      this.stop();
      return;
    }
    const { s } = hero;
    if (this.front === null) {
      this.near = damp(this.near, 0, 0.8, dt);
      const canSlide = this.world.weather.fresh > LOOSE && s > HIGHEST && s < LOWEST;
      if (canSlide && hero.speed > 7 && !hero.crashed) {
        this.due += dt;
        if (this.due > 4) {
          this.breakLoose(hero);
        }
      }
      return;
    }
    this.roll(dt, hero, snow, this.front);
  }

  /** Everything comes down at once, and then the slope is safe until it has snowed again. */
  breakLoose(hero: Skier) {
    this.due = 0;
    this.world.weather.fresh = 0;
    this.front = this.start = hero.s - HEAD_START;
    this.speed = 18;
    this.closest = HEAD_START;
    this.hasCaught = false;
    this.x = hero.pos.x;
    this.on.warn();
  }

  private roll(dt: number, hero: Skier, snow: SnowEffects, front: number) {
    const { mountain } = this.world;
    const gap = hero.s - front;
    // it gains on those who are far ahead, and a skier who goes straight can hold it off
    const fades = smooth(REACH - 130, REACH, front - this.start) + smooth(LAST - 120, LAST, front);
    const wanted = lerp(16, 35, smooth(12, 62, gap)) * (1 - clamp(fades, 0, 1));
    this.speed = damp(this.speed, wanted, 0.9, dt);
    this.front = front + this.speed * dt;
    this.x = damp(this.x, this.hasCaught ? this.x : hero.pos.x, 0.7, dt);
    this.closest = Math.min(this.closest, Math.max(0, gap));
    const close = 1 - smooth(8, 110, Math.abs(gap));
    this.near = damp(this.near, close * clamp(this.speed / 12, 0, 1), 3, dt);
    this.on.shake(this.near * dt * 2.6);
    this.throwUp(dt, mountain, snow);
    if (!this.hasCaught && gap < 0.5 && gap > -6 && this.speed > 5) {
      this.hasCaught = true;
      if (!hero.crashed) {
        hero.vel.z -= 5;
      }
      this.on.caught();
    }
    if (this.speed < 2 || fades >= 1) {
      this.front = null;
      if (!this.hasCaught) {
        this.on.escaped(this.closest);
      }
    }
  }

  private throwUp(dt: number, mountain: World['mountain'], snow: SnowEffects) {
    const { cloud, random, speed } = this;
    const power = clamp(speed / 20, 0, 1);
    const count = 140 * power * dt;
    const whole = Math.floor(count) + (random() < count % 1 ? 1 : 0);
    for (let i = 0; i < whole; i++) {
      const across = (random() * 2 - 1) * 46;
      // the sides run ahead of the middle, so it closes in from left and right
      const lead = smooth(TONGUE, 34, Math.abs(across)) * 48;
      const s = this.front! + lead - random() * 16;
      const x = this.x + across;
      const y = mountain.ground(x, s);
      const size = (3 + random() * 5.5) * (0.5 + 0.5 * power);
      cloud.add(x, y - 0.5, -s, (random() - 0.5) * 5, -speed * 0.75, size);
      if (random() < 0.35) {
        this.at.set(x, y + 0.6, -s);
        snow.spray.burst(this.at, this.way.set(0, 0, -speed * 2), 5, 3.4);
      }
    }
  }
  private at = new THREE.Vector3();
  private way = new THREE.Vector3();
}

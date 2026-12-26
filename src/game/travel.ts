import type * as THREE from 'three';
import type { SkyKey } from '../world/looks';
import type { Mountain } from '../world/mountain';
import { type Models, World } from './world';

export interface TravelEvents {
  /** draws the curtain and shows how far loading has come, 0 to 1 */
  curtain(progress: number): Promise<unknown>;
  reveal(): void;
  /** the sky is new, just before the curtain opens */
  lit(world: World): void;
}

/**
 * Goes to another place or time of day behind a curtain. If the player changes their mind on the way, the newest
 * request wins.
 */
export class Travel {
  world?: World;
  busy = true;
  private sky: SkyKey = 'day';
  private arrive = () => {};

  constructor(private on: TravelEvents) {}

  /** Builds the mountain. Happens once. */
  async load(mountain: Mountain, renderer: THREE.WebGLRenderer, models: Models, arrive: () => void) {
    this.arrive = arrive;
    this.world = await World.make(mountain, renderer, models, this.sky, (p) => void this.on.curtain(p));
    this.on.lit(this.world);
    this.arrive();
    this.busy = false;
    this.on.reveal();
  }

  /** Closes the curtain, changes the time of day if asked, does `arrive`, and opens it again. */
  async go(arrive: () => void, sky = this.sky) {
    this.arrive = arrive;
    this.sky = sky;
    if (this.busy) {
      return; // already on the way: it goes here instead
    }
    this.busy = true;
    const world = this.world!;
    await this.on.curtain(sky === world.sky ? 1 : 0.4);
    while (world.sky !== this.sky) {
      await world.setSky(this.sky);
      this.on.lit(world);
    }
    this.arrive();
    this.busy = false;
    this.on.reveal();
  }
}

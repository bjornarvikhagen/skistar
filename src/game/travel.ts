import type * as THREE from 'three';
import type { Mountain } from '../world/mountain';
import { type Models, World } from './world';

export interface TravelEvents {
  /** draws the curtain and shows how far loading has come, 0 to 1 */
  curtain(progress: number): Promise<unknown>;
  reveal(): void;
}

/**
 * Goes to another place behind a curtain. If the player changes their mind on the way, the newest
 * request wins.
 */
export class Travel {
  world?: World;
  busy = true;
  private arrive: () => void = () => {};

  constructor(private on: TravelEvents) {}

  /** Builds the mountain. Happens once. */
  async load(mountain: Mountain, renderer: THREE.WebGLRenderer, models: Models, settle: () => Promise<void>) {
    this.world = await World.make(mountain, renderer, models, (p) => void this.on.curtain(p));
    await settle();
    this.arrive();
    this.busy = false;
    this.on.reveal();
  }

  /** Closes the curtain, does `arrive`, and opens it again. */
  async go(arrive: () => void) {
    this.arrive = arrive;
    if (this.busy) {
      return; // already on the way: it goes here instead
    }
    this.busy = true;
    await this.on.curtain(1);
    this.arrive();
    this.busy = false;
    this.on.reveal();
  }
}

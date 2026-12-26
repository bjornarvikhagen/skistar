import type * as THREE from 'three';
import { TRACKS } from '../world/track';
import { type Models, World } from './world';

export interface TravelEvents {
  /** draws the curtain and shows how far loading has come, 0 to 1 */
  curtain(progress: number): Promise<unknown>;
  reveal(): void;
  /** a new track is ready, just before the curtain opens */
  loaded(world: World): void;
}

/**
 * Loads tracks behind a curtain. If the player changes their mind on the way, the newest request wins.
 * `arrive` runs behind the curtain when the track is there.
 */
export class Travel {
  world?: World;
  busy = true;
  private current = -1;
  private trip = 0;
  private arrive?: () => void;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private models: Models,
    private on: TravelEvents,
  ) {}

  /** Goes to a track. Does nothing but `arrive` if we are already there. */
  async show(index: number, arrive: () => void) {
    if (index === this.current && !this.busy) {
      arrive();
      return;
    }
    const trip = ++this.trip;
    this.busy = true;
    this.current = index;
    this.arrive = arrive;
    await this.on.curtain(0.15);
    if (trip !== this.trip) {
      return;
    }
    this.world?.dispose();
    const world = await World.make(TRACKS[index], this.renderer, this.models, (p) => void this.on.curtain(p));
    if (trip !== this.trip) {
      world.dispose();
      return;
    }
    this.world = world;
    this.on.loaded(world);
    this.arrive();
    this.busy = false;
    this.on.reveal();
  }

  /** Goes to a track and always draws the curtain, also to start the same track over. */
  async enter(index: number, arrive: () => void) {
    if (index !== this.current) {
      await this.show(index, arrive);
    } else if (this.busy) {
      this.arrive = arrive; // already on the way there
    } else {
      this.busy = true;
      await this.on.curtain(1);
      arrive();
      this.busy = false;
      this.on.reveal();
    }
  }
}

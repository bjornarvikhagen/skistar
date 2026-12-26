import * as THREE from 'three';
import type { Scene } from '../audio/mixer';
import type { Sound } from '../audio/sound';
import { clamp, smooth } from '../math';
import type { Skier } from '../skier/skier';
import { LIFT_BOTTOM, LIFT_TOP, LIFT_X } from '../world/pistes';
import type { Locals } from './locals';
import type { OnLift } from './on-lift';
import type { World } from './world';

/** metres from which these can be heard */
const LIFT_HEARD = 34;
const FIRE_HEARD = 9;
const DOOR_HEARD = 14;
const PARTY_HEARD = 210;
const SKIER_HEARD = 22;
/** the hum of the cable when you sit under it */
const ON_THE_CHAIR = 0.22;
/** seconds between two pushes, at least */
const SHORTEST_PUSH = 0.35;
/** metres of loose snow beside a run until it is as deep as it gets */
const DEEP = 6;

export interface Heard {
  mode: 'ski' | 'walk' | 'lift';
  /** nothing sounds in menus and while paused */
  playing: boolean;
  /** the countdown is over */
  started: boolean;
  flow: number;
  hero: Skier;
  /** metres per second on foot */
  walking: number;
  lift: OnLift;
  locals: Locals;
  /** metres to the DJ on the summit */
  toParty: number;
  /** a run is being skied, so the player's own song leads */
  onRun: boolean;
  /** 0 to 1 */
  avalanche: number;
  cam: THREE.PerspectiveCamera;
}

/** Listens to what happens in the game and makes the noise that goes with it. */
export class Foley {
  private fire = new THREE.Vector3();
  private towers: number[];
  private right = new THREE.Vector3();
  // what it was in the frame before
  private footfalls = 0;
  private pushes = 0;
  /** seconds */
  private sincePush = 0;
  private halfTurns = 0;
  private wasGrabbing = false;
  private wasRiding = false;
  private wasAt = 0;
  private wasDoorOpen = false;

  constructor(
    private sound: Sound,
    private world: World,
  ) {
    const seats = world.lodge.spots.filter(({ kind }) => kind === 'fire');
    for (const { at } of seats) {
      this.fire.addScaledVector(at, 1 / seats.length);
    }
    this.towers = world.props.obstacles
      .filter(({ hitBy }) => hitBy === 'Met a lift tower')
      .map(({ z }) => -z);
  }

  /** How deep the snow is, 0 to 1. */
  deep(x: number, z: number) {
    return clamp(this.world.deep(x, z) / DEEP, 0, 1);
  }

  update(dt: number, heard: Heard) {
    if (heard.playing) {
      this.sincePush += dt;
      this.steps(heard);
      this.tricks(heard);
      this.chair(heard);
      this.door(heard);
    }
    this.sound.mix(this.scene(heard), dt);
  }

  private steps({ mode, hero, walking }: Heard) {
    const { sound, world } = this;
    const { model, pos } = hero;
    if (model.footfalls !== this.footfalls) {
      this.footfalls = model.footfalls;
      if (mode === 'walk' && walking > 0.3) {
        sound.step(world.boards(pos.x, pos.z) !== null, walking > 2.2, this.deep(pos.x, pos.z));
      }
    }
    const skates = mode === 'ski' && hero.grounded && !hero.crashed && hero.speed > 0.4;
    const { pose, pushes } = model;
    if (pushes !== this.pushes) {
      this.pushes = pushes;
      if (skates && Math.max(pose.push, pose.climb) > 0.5 && this.sincePush > SHORTEST_PUSH) {
        this.sincePush = 0;
        sound.skate();
      }
    }
  }

  private tricks({ mode, hero }: Heard) {
    const isFlying = mode === 'ski' && !hero.grounded && !hero.sliding;
    const turned = isFlying ? (Math.abs(hero.spin) + Math.abs(hero.flip)) / Math.PI : 0;
    // in the middle of every half turn
    const halfTurns = Math.floor(turned + 0.6);
    if (halfTurns > this.halfTurns) {
      this.sound.swoosh(clamp(turned / Math.max(0.3, hero.airTime) / 3, 0, 1));
    }
    this.halfTurns = halfTurns;
    const isGrabbing = isFlying && hero.model.pose.grab > 0.6;
    if (isGrabbing && !this.wasGrabbing) {
      this.sound.grab();
    }
    this.wasGrabbing = isGrabbing;
  }

  private chair({ mode, lift }: Heard) {
    const isRiding = mode === 'lift' && lift.phase === 'riding';
    const at = -lift.pos.z;
    if (isRiding && !this.wasRiding) {
      this.sound.sitDown();
    } else if (
      isRiding &&
      this.towers.some((tower) => at <= tower && this.wasAt > tower && this.wasAt < at + 20)
    ) {
      this.sound.wheels();
    }
    this.wasRiding = isRiding;
    this.wasAt = at;
  }

  private door({ hero }: Heard) {
    const { lodge, village } = this.world;
    const cabin = village.cabins.nearest(hero.pos);
    const house = cabin.away(hero.pos) < lodge.doorway.distanceTo(hero.pos) ? cabin : lodge;
    if (house.someoneAtDoor !== this.wasDoorOpen) {
      this.wasDoorOpen = house.someoneAtDoor;
      const near = clamp(1.2 - house.doorway.distanceTo(hero.pos) / DOOR_HEARD, 0, 1);
      if (near > 0) {
        this.sound.door(near);
      }
    }
  }

  /** The fire in the lodge, or more softly the stove in a cabin. */
  private crackle({ pos }: Heard['hero']) {
    const { cabins } = this.world.village;
    const heard = (at: THREE.Vector3) => clamp(1 - at.distanceTo(pos) / FIRE_HEARD, 0, 1);
    const stove = cabins.isInside(pos) ? heard(cabins.nearest(pos).fire) * 0.7 : 0;
    return Math.max(heard(this.fire), stove);
  }

  private scene(heard: Heard): Scene {
    const { mode, playing, started, flow, hero, walking, lift, locals, cam } = heard;
    const { x, z } = hero.pos;
    const s = -z;
    const onLift = mode === 'lift' && lift.phase === 'riding';
    const toStation = Math.hypot(x - LIFT_X, Math.min(Math.abs(s - LIFT_BOTTOM), Math.abs(s - LIFT_TOP)));
    const skiing = mode === 'ski';
    return {
      playing,
      riding: playing && skiing && started,
      speed: skiing ? hero.speed : onLift ? 7 : walking,
      edge: hero.edge,
      skid: hero.skid,
      deep: this.deep(x, z),
      air: skiing && !hero.grounded && !hero.sliding,
      rail: skiing ? (hero.sliding?.speed ?? 0) : 0,
      down: skiing && hero.crashed > 0 && !hero.rising,
      flow,
      lift: Math.max(clamp(1 - toStation / LIFT_HEARD, 0, 1), onLift ? ON_THE_CHAIR : 0),
      fire: this.crackle(hero),
      indoors: this.world.howFarIn(cam.position),
      passing: this.passing(locals, cam),
      party: playing ? smooth(PARTY_HEARD, 16, heard.toParty) * (heard.onRun ? 0.4 : 1) : 0,
      storm: this.world.weather.snow,
      avalanche: heard.avalanche,
    };
  }

  /** The one who skis past closest, and on which side of the camera. */
  private passing(locals: Locals, cam: THREE.PerspectiveCamera) {
    const one = locals.closest(cam.position, SKIER_HEARD);
    if (!one) {
      return { near: 0, side: 0 };
    }
    const away = one.at.distanceTo(cam.position);
    this.right.setFromMatrixColumn(cam.matrixWorld, 0);
    const side = this.right.dot(one.at) - this.right.dot(cam.position);
    return {
      near: (1 - away / SKIER_HEARD) * clamp(one.skier.speed / 9, 0, 1),
      side: side / Math.max(3, away),
    };
  }
}

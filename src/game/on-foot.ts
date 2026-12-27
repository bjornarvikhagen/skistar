import * as THREE from 'three';
import { smooth } from '../math';
import { Walker } from '../people/walker';
import type { SkierModel } from '../skier/model';
import { CLICKS, POLES_APART, STEP_IN } from '../skier/step-in';
import type { Seat } from '../world/village/seat';
import { type Orbit, OrbitCamera, turnTo } from './cameras';
import type { Controls } from './controls';
import type { Crowd } from './crowd';
import type { World } from './world';

/** seconds to sit down, and how far in front of a seat people stand */
const SIT_DOWN = 0.75;
const STEP_AWAY = 0.62;
const UP = new THREE.Vector3(0, 1, 0);

/** Walking around with the skis off. */
export class OnFoot {
  readonly walker: Walker;
  private camera = new OrbitCamera();

  constructor(model: SkierModel) {
    this.walker = new Walker(model);
  }

  /** holds something to eat or drink, so the skis stay behind */
  hasFullHands = false;
  /** where they sit, or are about to sit or stand up */
  seat?: Seat;
  /** 0 standing in front of the seat, 1 sitting; and which of the two it is going to be */
  private seated = 0;
  private stays = false;
  private from = new THREE.Vector3();
  private turn = new THREE.Quaternion();

  sit(seat: Seat) {
    this.seat = seat;
    this.seated = 0;
    this.stays = true;
    this.from.copy(this.walker.pos);
  }
  getUp() {
    if (this.seat) {
      this.stays = false;
      const { at, yaw } = this.seat;
      this.from.set(at.x + Math.sin(yaw) * STEP_AWAY, at.y, at.z - Math.cos(yaw) * STEP_AWAY);
    }
  }

  /** Down onto the seat, or up again. */
  private rest(dt: number, seat: Seat) {
    const { walker, from } = this;
    const { model, pos } = walker;
    this.seated = Math.min(1, Math.max(0, this.seated + ((this.stays ? 1 : -1) * dt) / SIT_DOWN));
    const share = smooth(0, 1, this.seated);
    pos.lerpVectors(from, seat.at, share);
    walker.yaw += turnTo(walker.yaw, seat.yaw) * (1 - Math.exp(-7 * dt));
    model.seat = seat.height;
    model.gear = 'off';
    model.pose.sit = share;
    model.pose.walk = 1 - share;
    model.root.position.copy(pos);
    model.root.quaternion.slerp(this.turn.setFromAxisAngle(UP, -walker.yaw), 1 - Math.exp(-9 * dt));
    model.update(dt);
    if (!this.stays && this.seated === 0) {
      this.seat = undefined;
      walker.place(pos, walker.yaw);
    }
  }

  /** which way the skis are going: 1 on, -1 off, 0 when nothing is changing */
  private change = 0;
  get isChanging() {
    return this.change !== 0;
  }

  /** Begins to put the skis on, where the walker stands. */
  stepIn() {
    this.change = 1;
    this.walker.model.changing = 0;
  }
  /** Steps out of the skis at a place, and stays there with the skis on the shoulder. */
  stepOut(at: THREE.Vector3, yaw: number) {
    this.start(at, yaw);
    this.change = -1;
    this.walker.model.changing = STEP_IN;
  }

  /** Goes on with putting skis on or off. Returns true when they are on. */
  private changeSkis(dt: number, click: () => void) {
    const { model } = this.walker;
    const was = model.changing ?? 0;
    const now = was + dt * this.change;
    if (CLICKS.some((at) => was < at !== now < at)) {
      click();
    }
    model.changing = now;
    model.gear = now > POLES_APART ? 'on' : 'carried';
    if (now > 0 && now < STEP_IN) {
      return false;
    }
    const isOn = this.change > 0;
    this.stop();
    return isOn;
  }
  /** For when they are moved somewhere else. */
  leaveSeat() {
    this.seat = undefined;
    this.seated = 0;
    this.walker.model.pose.sit = 0;
  }
  /** Ends it at once. */
  stop() {
    this.change = 0;
    this.walker.model.changing = null;
  }

  start(at: THREE.Vector3, yaw: number, pitch?: number) {
    this.stop();
    this.leaveSeat();
    this.walker.place(at, yaw);
    this.camera.start(this.eyes, yaw, pitch);
  }

  private get eyes() {
    const eyes = this.walker.pos.clone();
    eyes.y += 1.45 - 0.4 * smooth(0, 1, this.seated);
    return eyes;
  }

  /** Returns true when the skis are on and the walk is over. */
  tick(
    dt: number,
    controls: Controls,
    world: World,
    crowd: Crowd,
    cam: THREE.PerspectiveCamera,
    click: () => void,
    push?: (p: THREE.Vector3, radius: number) => void,
  ) {
    const { walker, camera, isChanging } = this;
    const { x, ahead, run } = isChanging ? { x: 0, ahead: 0, run: false } : controls.walk();
    if (isChanging && this.changeSkis(dt, click)) {
      return true;
    }
    if (this.seat) {
      this.rest(dt, this.seat);
      if (controls.wantsUp()) {
        this.getUp();
      }
      const looks = controls.lookWithKeys(dt);
      camera.update(cam, this.orbit(world, undefined, 3.1), looks, dt);
      return false;
    }
    const [sin, cos] = [Math.sin(camera.yaw), Math.cos(camera.yaw)];
    walker.step(
      dt,
      { x: x * cos + ahead * sin, z: x * sin - ahead * cos, run },
      {
        ...world.walking,
        push: (p, radius) => {
          if (!isChanging) {
            crowd.push(p, radius);
            push?.(p, radius);
            world.push(p, radius);
          }
        },
      },
    );
    if (!isChanging) {
      walker.model.gear = this.hasFullHands || world.isIndoors(walker.pos) ? 'off' : 'carried';
    }
    // stay behind, except while someone walks towards the camera: there is nothing else that turns it
    const follows = ahead > -0.5;
    camera.update(
      cam,
      this.orbit(world, follows ? walker.yaw : undefined, world.isIndoors(walker.pos) ? 2.7 : 3.6),
      controls.look(dt),
      dt,
    );
    return false;
  }

  private orbit(world: World, behind: number | undefined, distance: number): Orbit {
    return {
      ...{ at: this.eyes, distance, behind, rate: 2.2 },
      floor: (px, s) => world.floor(px, -s),
      sight: (from, to) => world.sightLine(from, to),
    };
  }
}

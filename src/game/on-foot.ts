import type * as THREE from 'three';
import { Walker } from '../people/walker';
import type { SkierModel } from '../skier/model';
import { CLICKS, POLES_APART, STEP_IN } from '../skier/step-in';
import { OrbitCamera } from './cameras';
import type { Controls } from './controls';
import type { Crowd } from './crowd';
import type { World } from './world';

/** Walking around with the skis off. */
export class OnFoot {
  readonly walker: Walker;
  private camera = new OrbitCamera();

  constructor(model: SkierModel) {
    this.walker = new Walker(model);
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
  /** Ends it at once. */
  stop() {
    this.change = 0;
    this.walker.model.changing = null;
  }

  start(at: THREE.Vector3, yaw: number, pitch?: number) {
    this.stop();
    this.walker.place(at, yaw);
    this.camera.start(this.eyes, yaw, pitch);
  }

  private get eyes() {
    const eyes = this.walker.pos.clone();
    eyes.y += 1.45;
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
      walker.model.gear = world.isIndoors(walker.pos) ? 'off' : 'carried';
    }
    // stay behind, except while someone walks towards the camera: there is nothing else that turns it
    const follows = ahead > -0.5;
    camera.update(
      cam,
      {
        at: this.eyes,
        distance: world.isIndoors(walker.pos) ? 2.7 : 3.6,
        behind: follows ? walker.yaw : undefined,
        rate: 2.2,
        floor: (px, s) => world.floor(px, -s),
        sight: (from, to) => world.sightLine(from, to),
      },
      controls.look(dt),
      dt,
    );
    return false;
  }
}

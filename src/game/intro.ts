import * as THREE from 'three';
import { lerp, smooth } from '../math';
import type { Skier } from '../skier/skier';
import { Day } from '../world/day';
import { TREE } from '../world/village/village';
import type { Action, Friends } from './friends';
import type { World } from './world';

interface Shot {
  action: Action;
  /** Hold at least this long, then cut on the beat. */
  seconds: number;
  hour: number;
  /** Arrow keys cut straight to the shot on this run. */
  piste?: number;
}

const SHOTS: Shot[] = [
  { action: 'flip', seconds: 4.8, hour: 12.5, piste: 0 },
  { action: 'pack', seconds: 3.8, hour: 13.5, piste: 1 },
  { action: 'lift', seconds: 3.6, hour: 16.4 },
  { action: 'rail', seconds: 4.6, hour: 16.4 },
  { action: 'spin', seconds: 4.7, hour: 17.8, piste: 2 },
  { action: 'village', seconds: 3.8, hour: 19.6 },
  { action: 'night', seconds: 3.6, hour: 21 },
  { action: 'party', seconds: 4.6, hour: 22 },
];
/** Most we wait for a beat before cutting, in seconds. */
const CUT_WINDOW = 0.55;

/** Slow down through the trick and come back up to speed before the skis touch down. */
function playback(action: Action, t: number) {
  switch (action) {
    case 'flip':
      return 1 - 0.7 * smooth(0.72, 1.08, t) * (1 - smooth(3.45, 4, t));
    case 'spin':
      return 1 - 0.62 * smooth(0.85, 1.35, t) * (1 - smooth(3.1, 3.65, t));
    case 'rail':
      return 1 - 0.54 * smooth(0.65, 1.1, t) * (1 - smooth(2.95, 3.55, t));
    default:
      return 1;
  }
}

/** The film behind the menu. Its light belongs to the shot, leaving the player's clock alone. */
export class Intro {
  readonly light = new Day();
  blur = 0;
  /** Whose headlamp to light after dark. */
  skier?: Skier;
  private shot = SHOTS[0];
  private time = 0;
  private lastBeat = 0;
  private target = new THREE.Vector3();

  constructor(
    private friends: Friends,
    private world: World,
  ) {}

  select(piste: number) {
    this.cut(SHOTS.find((shot) => shot.piste === piste) ?? SHOTS[0]);
  }

  get snow() {
    return this.shot.action === 'village' && this.world.weather.mode === 'changing' ? 0.52 : 0;
  }

  private cut(shot: Shot) {
    this.shot = shot;
    this.time = 0;
    this.light.set(shot.hour);
    this.friends.start(shot.action, this.world.props.lift);
  }

  update(cam: THREE.PerspectiveCamera, dt: number, beat: number) {
    const over = this.time - this.shot.seconds;
    if (over >= 0 && (beat > this.lastBeat + 0.08 || over > CUT_WINDOW)) {
      this.cut(SHOTS[(SHOTS.indexOf(this.shot) + 1) % SHOTS.length]);
    }
    this.lastBeat = beat;
    this.time += dt;
    const { action, seconds } = this.shot;
    const rate = playback(action, this.time);
    const lead = this.friends.update(action, this.world.props.lift, dt, rate);
    this.skier = action === 'lift' ? undefined : lead;
    this.blur = this.skier ? 0.055 * rate ** 2 : 0;
    const t = this.time / (seconds + CUT_WINDOW);
    const { mountain, stage } = this.world;
    const eye = cam.position;
    const at = this.target;
    if (lead) {
      at.copy(lead.pos);
      at.y += 0.76;
    }
    let roll = 0;
    let fov = 46;
    switch (action) {
      case 'flip': {
        // Cross the lip beside the skier, duck under the grab, then swing round to chase the landing.
        const arc = lerp(2.38, 0.25, t);
        const radius = 5.5 + 1.5 * smooth(0.55, 1, t);
        const height = 0.42 - 2.25 * smooth(0.12, 0.34, t) + 4 * smooth(0.44, 0.88, t);
        eye.set(Math.sin(arc) * radius, height, Math.cos(arc) * radius).add(at);
        roll = -0.07 * Math.sin(2 * Math.PI * t);
        fov = lerp(45, 56, smooth(0.53, 1, t));
        break;
      }
      case 'pack':
        // Pull up over the group and open out onto the fjord.
        eye.set(lerp(-1.5, 3, t), 2.4 + 5 * t * t, 7 + t * 7).add(at);
        at.y += 1.15;
        roll = 0.045 * Math.sin(this.time * 1.65);
        fov = 59;
        break;
      case 'lift':
        eye.set(lerp(5.8, 0.4, t), lerp(1.3, 0.3, t), lerp(5.2, 6.8, t)).add(at);
        fov = 39;
        break;
      case 'rail':
        eye.set(4.25, -0.5 + 2 * t, lerp(-4.2, 6, t)).add(at);
        roll = 0.06 * Math.sin(Math.PI * t);
        fov = 54;
        break;
      case 'spin': {
        const arc = lerp(-0.35, -2.3, t);
        eye.set(6 * Math.sin(arc), 2 - 3.6 * Math.sin(Math.PI * t), 6 * Math.cos(arc)).add(at);
        fov = lerp(56, 40, t);
        break;
      }
      case 'village':
        at.set(TREE.x, mountain.ground(TREE.x, TREE.s) + 7.7, -TREE.s);
        eye.set(lerp(25, 6, t), lerp(8, -5, t), lerp(28, 26, t)).add(at);
        fov = 50;
        break;
      case 'night':
        eye.set(lerp(2.5, 5, t), 1.65, 4).add(at);
        at.y += 0.55;
        roll = -0.08 * Math.sin(this.time * 1.7);
        fov = 64;
        break;
      case 'party':
        // Sweep in from above the lift to the DJs under the crowded balcony.
        at.copy(stage.place(lerp(-1, 0, t), 0, lerp(6.4, 1.6, t)));
        eye.copy(stage.place(lerp(20, -2, t), lerp(-35, -4.9, t), 2.55 + 12 * (1 - t) ** 2));
        fov = 54;
        break;
    }
    eye.y = Math.max(eye.y, mountain.height(eye.x, -eye.z) + 0.4);
    // Aim into the space between the wordmark, buttons and piste cards.
    const narrow = innerWidth <= 760;
    cam.fov = fov + (narrow ? 21 : 0);
    cam.updateProjectionMatrix();
    cam.lookAt(at);
    cam.rotateZ(roll);
    const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    cam.rotateY(Math.atan((narrow ? 0.12 : 0.17) * cam.aspect * half));
    cam.rotateX(-Math.atan((narrow ? 0.11 : 0.23) * half));
  }
}

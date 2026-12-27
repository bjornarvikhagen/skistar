import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Loadout } from '../skier/gear';
import { SkierModel } from '../skier/model';
import type { Pose } from '../skier/pose';
import { BeatCounter } from './beat';
import { LOOKS } from './looks';
import type { Heads } from './shapes';
import { type Place, Walker, type Wish } from './walker';

/** What someone is doing. `chair` is riding the chairlift with skis on; for `ski` a `Skier` moves them; `serve` is behind the counter. */
export type Activity =
  'stand' | 'sit' | 'dance' | 'decks' | 'talk' | 'warm' | 'mug' | 'serve' | 'walk' | 'chair' | 'ski';

export interface PersonModels {
  skier: GLTF;
  /** from `loadHeads` */
  heads: Heads;
}
export interface PersonOptions {
  /** hat, goggles and gloves off */
  indoors?: boolean;
  shadows?: boolean;
  /** other clothes than usual */
  gear?: Partial<Loadout>;
  hair?: string;
  name?: string;
  /** goggles on, rather than what they usually do */
  shades?: boolean;
}

/** Metres from the camera: closer than this people are drawn in full, further than that not at all. */
const NEAR = 11;
const GONE = 420;

type OnFootPose = Pick<Pose, 'walk' | 'sit' | 'dance' | 'decks' | 'talk' | 'warm' | 'mug' | 'wave'>;
const NOTHING: OnFootPose = { walk: 0, sit: 0, dance: 0, decks: 0, talk: 0, warm: 0, mug: 0, wave: 0 };
const POSES: Record<Activity, Partial<OnFootPose>> = {
  stand: { walk: 1 },
  walk: { walk: 1 },
  sit: { sit: 1 },
  dance: { walk: 1, dance: 1 },
  decks: { walk: 1, dance: 0.4, decks: 1 },
  talk: { walk: 1, talk: 1 },
  warm: { walk: 1, warm: 1 },
  mug: { walk: 1, mug: 1 },
  serve: { walk: 1, talk: 0.7 },
  chair: { sit: 1 },
  ski: {},
};

/** Someone on the mountain who is not the player. */
export class Person {
  readonly model: SkierModel;
  /** for `activity` 'walk': give it to `walk` */
  readonly walker: Walker;
  /** says something with their hands while sitting or holding a mug too; 0 to 1 */
  speaking = 0;
  /** waves with the right hand; 0 to 1 */
  waving = 0;
  /** has a mug even when `activity` is something else, such as sitting */
  hasMug = false;
  /** for `model.lookAt`, so that nothing has to be made for it every frame */
  readonly gaze = new THREE.Vector3();
  /** when it isn't the usual one for this look */
  readonly name?: string;

  private now: Activity = 'stand';
  private wanted: OnFootPose = { ...NOTHING };
  private beats = new BeatCounter();
  private frame: number;
  /** time that has gone by since the last pose */
  private owed = 0;

  constructor(
    models: PersonModels,
    /** a number in `LOOKS` */
    readonly look: number,
    { indoors = false, shadows = true, gear: other, hair: dyed, name, shades }: PersonOptions = {},
  ) {
    const { gear: usual, hair, height, build, gogglesUp = false, dance } = LOOKS[look % LOOKS.length];
    const gear = { ...usual, ...other };
    this.name = name;
    this.model = new SkierModel(models.skier, {
      crowd: true,
      head: models.heads[look % LOOKS.length],
      mug: true,
      shadows,
    });
    const { model } = this;
    model.hairColour = dyed ?? hair;
    model.gogglesUp = gogglesUp && !shades;
    model.bareHead = model.bareHands = indoors;
    model.hasGoggles = !indoors;
    model.habits = look * 1.37 + 1;
    model.danceStyle = dance;
    model.root.scale.set(height * build, height, height * build);
    model.wear(indoors ? { ...gear, pack: 3 } : gear);
    model.gear = indoors ? 'off' : 'on';
    this.walker = new Walker(model);
    this.frame = look;
  }

  get activity() {
    return this.now;
  }
  set activity(activity: Activity) {
    this.now = activity;
    if (activity === 'chair' || activity === 'ski') {
      this.model.gear = 'on';
    } else if (this.model.gear === 'on') {
      this.model.gear = 'off';
    }
  }

  /**
   * Puts someone somewhere at once. `at` is the floor under their feet; for people who sit, under the middle of the seat.
   * `seat` is how many metres the seat is above it.
   */
  place(at: THREE.Vector3, yaw: number, seat = 0.45) {
    const { model } = this;
    this.walker.place(at, yaw);
    model.root.position.copy(at);
    model.root.quaternion.setFromAxisAngle(UP, -yaw);
    model.seat = seat;
    this.aim();
    Object.assign(model.pose, this.wanted, { crouch: 0.1 });
    model.settle();
    model.update(0);
  }

  /** Moves someone who rides on something, such as a chair. */
  carry(at: THREE.Vector3, turn: THREE.Quaternion) {
    this.model.root.position.copy(at);
    this.model.root.quaternion.copy(turn);
  }

  /** One step on foot, for 'walk'. It replaces `update` for this frame. */
  walk(dt: number, wish: Wish, place: Place, distance = 0) {
    this.aim();
    if (this.show(distance)) {
      this.model.ease(this.wanted, 6, dt);
    }
    this.walker.step(dt, wish, place);
    this.model.shade();
  }

  /**
   * Call every frame for everyone who is not walking. `beat` jumps to 1 on every beat of the music (`U.uBeat`), and
   * `distance` is how far away the camera is: far away people are drawn with one simple mesh and move in fewer steps.
   */
  update(dt: number, beat = 0, distance = 0) {
    const { model } = this;
    if (this.now === 'dance' || this.now === 'decks') {
      model.beat = this.beats.update(dt, beat);
    }
    this.owed += dt;
    if (!this.show(distance)) {
      return;
    }
    this.frame++;
    const every = distance < NEAR ? 1 : distance < 30 ? 2 : distance < 90 ? 3 : 6;
    if (this.frame % every === 0) {
      this.aim();
      model.ease(this.wanted, 5, this.owed);
      model.update(this.owed);
      this.owed = 0;
    }
    if (model.level === 'near') {
      model.shade();
    }
  }

  /** Chooses how much of the person to draw. Returns false if nothing is. */
  show(distance: number) {
    const { model } = this;
    // a little room between the two, so that nobody flickers at the border
    model.level = distance > (model.level === 'near' ? NEAR + 1.5 : NEAR) ? 'far' : 'near';
    model.root.visible = distance < GONE;
    return model.root.visible;
  }

  /** Works out the pose that goes with the activity. */
  private aim() {
    const { wanted, now } = this;
    Object.assign(wanted, NOTHING, POSES[now]);
    wanted.talk = Math.max(wanted.talk, this.speaking);
    wanted.wave = this.waving;
    if (this.hasMug) {
      wanted.mug = 1;
    }
  }
}

const UP = new THREE.Vector3(0, 1, 0);

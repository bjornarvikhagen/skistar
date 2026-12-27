import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Game } from '../src/game/game';
import { onChair, SEAT_TO_SKIS } from '../src/game/on-lift';
import { clamp, lerp, smooth } from '../src/math';
import type { Loadout } from '../src/skier/gear';
import { SkierModel } from '../src/skier/model';
import { JOINTS, Ragdoll } from '../src/skier/ragdoll';
import { BIND_JOINTS } from '../src/skier/rig';
import type { PisteMap } from '../src/ui/piste-map';
import { COLOURS } from './lobby';
import { type Frame, type Player, POSE, SLOTS, STEP_MS } from './protocol';

const round = (n: number) => Math.round(n * 1000) / 1000;
const STILL = new THREE.Vector3();
/** A connection slower than this, in milliseconds, is not made up for. */
const MOST_BEHIND = 300;
const joints = JOINTS.map(() => new THREE.Vector3());
const seats = [1, 2, 0, 3];
export const liftSeat = (id: number) => seats[id] ?? 1;

function tumble(model: SkierModel) {
  model.joints(joints);
  return [
    ...joints.flatMap((joint) => joint.toArray()),
    ...model.skis.flatMap((ski) => [...ski.position.toArray(), ...ski.quaternion.toArray()]),
  ].map(round);
}

export function capture(game: Game, outfit: Loadout, lastScore: number | null, now: number): Frame {
  const { hero, foot, lift, mode, run } = game;
  const { model } = hero;
  const isPaused = game.state !== 'hud';
  const vel = isPaused || mode === 'lift' ? STILL : mode === 'walk' ? foot.walker.velocity : hero.vel;
  return {
    time: Math.round(now),
    vel: vel.toArray().map(round),
    edge: round(hero.edge),
    skid: round(hero.skid),
    air: mode === 'ski' && !hero.grounded,
    pos: model.root.position.toArray().map(round),
    turn: model.root.quaternion.toArray().map(round),
    pose: POSE.map((key) => round(model.pose[key])),
    outfit,
    gear: model.gear,
    changing: model.changing === null ? null : round(model.changing),
    goggles: model.gogglesUp,
    mode,
    chair: mode === 'lift' && lift.phase === 'riding' ? round(lift.left) : null,
    fall: hero.crashed && !hero.rising ? tumble(model) : null,
    paused: isPaused,
    score: run ? Math.round(run.score) : lastScore,
    finished: run?.done ?? lastScore !== null,
  };
}

interface Sample {
  frame: Frame;
  at: number;
}

/** One remote rider. Reuse its model when a new person takes the seat. */
export class Rider {
  readonly model: SkierModel;
  private outfit?: Loadout;
  private tag = document.createElement('div');
  private dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  private samples: Sample[] = [];
  private turn = new THREE.Quaternion();
  private point = new THREE.Vector3();
  private doll?: Ragdoll;
  name = '';
  /** where this player is by now, and how fast they go: the best guess, not what came last */
  readonly at = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** from what came last to `at` */
  private ahead = new THREE.Vector3();
  /** milliseconds that a message takes to get here, the slow ones of late */
  private delay = 0;
  private drawn: Frame | null = null;
  private chair = { at: new THREE.Vector3(), yaw: 0, swing: 0 };

  constructor(
    private game: Game,
    skier: GLTF,
    private map: PisteMap,
  ) {
    this.model = new SkierModel(skier, { crowd: true, mug: true });
    this.model.seat = SEAT_TO_SKIS;
    this.model.ground = (x, z) => game.world.floor(x, z);
    this.tag.className = 'mp-tag';
    this.dot.setAttribute('r', '5');
    this.dot.setAttribute('stroke', '#12304a');
    this.dot.setAttribute('stroke-width', '1.8');
  }

  join({ name, id }: Player) {
    this.game.view.scene.add(this.model.root);
    this.tag.style.setProperty('--player', COLOURS[id]);
    this.tag.textContent = name;
    this.dot.setAttribute('fill', COLOURS[id]);
    document.querySelector('#hud')!.append(this.tag);
    document.querySelector('#dot')!.before(this.dot);
    this.name = name;
    this.hide();
  }

  leave() {
    this.samples.length = 0;
    this.drawn = null;
    this.model.root.removeFromParent();
    this.tag.remove();
    this.dot.remove();
  }

  get latest() {
    return this.samples.at(-1)?.frame ?? null;
  }

  /** Whether others can touch them. Someone with a menu open is left alone. */
  get isSolid() {
    return !!this.drawn && !this.drawn.paused && this.drawn.mode !== 'lift';
  }
  /** Lying in the snow. */
  get isDown() {
    return !!this.drawn?.fall;
  }

  /** `now` and the time of a frame are on the server's clock. */
  receive(frame: Frame | null, now: number) {
    const before = this.latest;
    if (!frame) {
      this.samples.length = 0;
      this.hide();
      return;
    }
    // Never draw a line across the mountain after a restart, map trip or lift skip.
    if (before && frame.pos.some((n, i) => Math.abs(n - before.pos[i]) > 8)) {
      this.samples.length = 0;
    }
    this.delay = Math.max(clamp(now - frame.time, 0, MOST_BEHIND), this.delay - 1);
    this.samples.push({ at: frame.time, frame });
    if (this.samples.length > 8) {
      this.samples.shift();
    }
  }

  private hide() {
    this.drawn = null;
    this.model.root.visible = false;
    this.tag.hidden = true;
    this.dot.style.display = 'none';
  }

  draw(id: number, dt: number, now: number, playing: boolean) {
    const { samples, model, game } = this;
    if (!playing || !samples.length) {
      this.hide();
      return;
    }
    // Go smoothly from one message to the next, a little behind the last one...
    const time = now - Math.min(this.delay + 1.2 * STEP_MS, MOST_BEHIND);
    while (samples.length > 1 && samples[1].at <= time) {
      samples.shift();
    }
    const a = samples[0];
    const b = samples[1] ?? a;
    const t = clamp((time - a.at) / Math.max(1, b.at - a.at), 0, 1);
    const from = a.frame;
    const to = b.frame;
    const { root } = model;
    const cam = game.view.cam;
    if (from.chair !== null) {
      this.rideLift(liftSeat(id), from.chair);
    } else {
      root.position.fromArray(from.pos).lerp(this.point.fromArray(to.pos), t);
      root.quaternion.fromArray(from.turn).normalize().slerp(this.turn.fromArray(to.turn).normalize(), t);
    }
    // ...and then on from there at the same speed, to where they are by now. Otherwise you would crash into thin air.
    const isNew = !this.drawn;
    this.drawn = from;
    this.vel.fromArray(from.vel).lerp(this.point.fromArray(to.vel), t);
    const since = (now - lerp(a.at, b.at, t)) / 1000;
    this.vel.multiplyScalar(1 - smooth(0.4, 1, since)); // nothing heard for a while
    const wanted = this.point.copy(this.vel).multiplyScalar(clamp(since, 0, MOST_BEHIND / 1000));
    this.ahead.lerp(wanted, isNew ? 1 : 1 - Math.exp(-16 * dt));
    if (from.chair === null) {
      root.position.add(this.ahead);
      const { x, z } = root.position;
      const ground = from.mode === 'walk' ? game.world.floor(x, z) : game.mountain.height(x, -z);
      // the slope between here and there is not a straight line
      const isOnGround = !from.air && !from.fall && from.mode !== 'lift';
      root.position.y = isOnGround ? ground : Math.max(root.position.y, ground);
    }
    this.at.copy(root.position);
    const { x, z } = root.position;
    const [px, py] = this.map.at(x, -z);
    this.dot.style.display = '';
    this.dot.setAttribute('transform', `translate(${px.toFixed(1)} ${py.toFixed(1)})`);
    const distance = cam.position.distanceTo(root.position);
    const fresh = !root.visible;
    root.visible = distance < 350;
    this.tag.hidden = true;
    if (!root.visible) {
      return;
    }
    model.level = distance < 28 ? 'near' : 'far';
    model.gear = from.gear;
    model.changing = from.changing === null ? null : lerp(from.changing, to.changing ?? from.changing, t);
    model.gogglesUp = from.goggles;
    if (SLOTS.some((key) => this.outfit?.[key] !== from.outfit[key])) {
      model.wear(from.outfit);
      this.outfit = from.outfit;
    }
    POSE.forEach((key, i) => {
      model.pose[key] = lerp(from.pose[i], to.pose[i], t);
    });
    if (fresh) {
      model.settle();
    }
    model.update(dt);
    if (from.fall) {
      this.fall(from.fall, to.fall ?? from.fall, t);
    }
    if (model.level === 'near') {
      model.shade();
    }
    if (from.mode === 'ski' && playing && distance < 90) {
      this.throwSnow(from, dt);
    }
    if (distance < 120) {
      const point = this.point.copy(root.position);
      point.y += from.fall ? 1 : 2.15 - model.pose.sit * 0.4;
      point.project(cam);
      if (Math.abs(point.z) < 1 && Math.abs(point.x) < 1 && Math.abs(point.y) < 1) {
        this.tag.hidden = false;
        this.tag.style.left = `${50 + point.x * 50}%`;
        this.tag.style.top = `${50 - point.y * 50}%`;
      }
    }
  }

  private throwSnow({ edge, skid, air, fall }: Frame, dt: number) {
    const { at, vel, model, game } = this;
    const skier = { pos: at, s: -at.z, vel, speed: vel.length(), model, edge, skid, compress: 0, rising: 0 };
    game.snow.plough({ ...skier, grounded: !air, crashed: fall ? 1 : 0 }, game.mountain, dt, false);
  }

  /** A skip advances the local cable only. Find the matching chair on this screen. */
  private rideLift(which: number, seconds: number) {
    const { lift } = this.game.world.props;
    let closest = 0;
    let difference = Infinity;
    for (let i = 0; i < lift.count; i++) {
      const gap = Math.abs(lift.untilLeaving(i) - seconds);
      if (gap < difference) {
        difference = gap;
        closest = i;
      }
    }
    const { root } = this.model;
    onChair(lift.where(closest, this.chair), which, root.position, root.quaternion);
  }

  private fall(from: number[], to: number[], t: number) {
    this.doll ??= new Ragdoll(BIND_JOINTS());
    const doll = this.doll;
    doll.p.forEach((p, i) => {
      p.fromArray(from, i * 3)
        .lerp(this.point.fromArray(to, i * 3), t)
        .add(this.ahead);
    });
    const { root } = this.model;
    doll.skis.forEach((ski, i) => {
      const n = doll.p.length * 3 + i * 7;
      ski.pos
        .fromArray(from, n)
        .lerp(this.point.fromArray(to, n), t)
        .applyQuaternion(root.quaternion)
        .add(root.position);
      ski.turn
        .fromArray(from, n + 3)
        .normalize()
        .slerp(this.turn.fromArray(to, n + 3).normalize(), t)
        .premultiply(root.quaternion);
    });
    this.model.limp(doll, 0, 0);
  }
}

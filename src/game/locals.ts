import * as THREE from 'three';
import { clamp, damp, smooth } from '../math';
import { nameOf } from '../people/lines';
import { Person, type PersonModels } from '../people/person';
import { type Input, noInput } from '../skier/input';
import { Skier } from '../skier/skier';
import type { Mountain, Piste } from '../world/mountain';
import { LENGTH, LIFT_BOTTOM, LIFT_TOP } from '../world/pistes';
import type { ChairPlace } from '../world/props/lift';
import { type Bumpable, bump } from './bumps';
import { STEP, StepClock } from './clock';
import { getOff, onChair, SEAT_TO_SKIS, SHUFFLE, waitFor } from './on-lift';
import type { SnowEffects } from './snow';
import type { World } from './world';

/** how many people ski here, and how many of them start out on the lift and in the queue */
const PEOPLE = 28;
const ON_THE_LIFT = 8;
const IN_THE_QUEUE = 4;
/** this many always stay in the queue, so that the player never rides alone */
const KEEP = 2;
/** The seats in the order they fill up. Nobody takes seat 1, so there is always one for the player. */
const SEATS_TO_FILL = [2, 0, 3];

/** The queue goes off to the right of the lift and a little up the hill: its first place, and the step to the next. */
const QUEUE = { x: 5.6, s: LIFT_BOTTOM - 5.2, dx: 1.5, ds: -0.55 };
/** where people take their own way through the village, past the finish line */
const VILLAGE = LENGTH + 5;
/** the way from the left run to the queue goes round the bottom of the lift */
const ROUND_THE_LIFT: [x: number, s: number][] = [
  [-14, LENGTH + 66],
  [-2, LENGTH + 76],
  [9, LENGTH + 72],
];
/** Metres from the camera where nobody sees someone appear, and how far behind a skiing player. */
const UNSEEN = 330;
const BEHIND = 90;
/** how far ahead of a skiing player people join, where they are only a few pixels tall */
const AHEAD = 230;
/** the share of them that take the same run as the player */
const SAME_RUN = 0.8;
/** seconds before a chair arrives when people shuffle forward to it */
const READY = 2.7;
/** metres from the player where people can be talked to */
const TALK_REACH = 1.9;
/** metres up the hill where they hear the player coming, and make way */
const HEARS = 26;
/** metres between people who stand or glide */
const ROOM = 0.95;

type Doing = 'skiing' | 'gliding' | 'queueing' | 'boarding' | 'riding' | 'leaving';

/** One of the people who ski here. */
class Local implements Bumpable {
  readonly skier: Skier;
  readonly name: string;
  doing: Doing = 'skiing';
  /** which run */
  piste = 0;
  chair = 0;
  seat = 2;
  /** seconds into what they are doing */
  time = 0;
  readonly from = new THREE.Vector3();
  fromYaw = 0;
  /** corners still to go round on the way to the queue */
  path: [x: number, s: number][] = [];
  readonly turn = new THREE.Quaternion();
  readonly clock = new StepClock();
  /** seconds since they were last moved, for people far away */
  owed = 0;

  constructor(
    readonly person: Person,
    world: World,
    /** a number of their own, for their habits */
    readonly i: number,
  ) {
    this.name = nameOf(person);
    this.skier = new Skier(person.model, world.mountain);
    this.skier.coasting = true;
    this.skier.solids = (x, z, visit) => world.obstacles(x, z, visit);
    this.skier.walls = (p, radius) => world.keepOut(p, radius);
  }

  get at() {
    return this.skier.pos;
  }
  get vel() {
    return this.skier.vel;
  }
  get isDown() {
    return this.skier.crashed > 0;
  }
  get isSolid() {
    return this.isAbout && this.doing !== 'boarding' && this.doing !== 'riding';
  }
  get isAbout() {
    return this.person.model.root.visible;
  }

  begin(doing: Doing) {
    this.doing = doing;
    this.time = 0;
    this.from.copy(this.at);
    this.fromYaw = this.skier.yaw;
    this.skier.frozen = doing !== 'skiing';
    this.person.activity = doing === 'riding' ? 'chair' : 'ski';
    this.person.model.lookAt = null;
    if (doing !== 'riding' && doing !== 'leaving') {
      this.person.model.pose.sit = 0;
    }
  }

  /** Sends them down a run from here. */
  ski(s: number, x: number, speed: number) {
    this.skier.reset(s, x);
    this.skier.vel.set(0, -speed * 0.25, -speed);
    this.begin('skiing');
  }
}

/** The people who ski here all day: down a run, into the queue, up with the lift and down again. */
export class Locals {
  readonly group = new THREE.Group();
  readonly all: Local[];
  private queue: Local[] = [];
  private chair: ChairPlace = { at: new THREE.Vector3(), yaw: 0, swing: 0 };
  private to = new THREE.Vector3();
  /** the last chair that people got ready for */
  private served = -1;
  private frame = 0;
  private player = new THREE.Vector3();
  private isHidden = false;
  private random = randomFrom(5);

  constructor(
    private world: World,
    models: PersonModels,
  ) {
    this.all = Array.from({ length: PEOPLE }, (_, i) => {
      // the same faces come back, in other clothes
      const gear = { jacket: (i * 5 + 1) % 6, pants: (i * 3 + 2) % 5, head: (i * 7 + 2) % 6, pack: i % 4 };
      const local = new Local(new Person(models, i * 3 + 1, { gear }), world, i);
      this.group.add(local.person.model.root);
      return local;
    });
  }

  private get mountain(): Mountain {
    return this.world.mountain;
  }
  private get lift() {
    return this.world.props.lift;
  }
  /** those who can be bumped into */
  private get solid() {
    return this.isHidden ? [] : this.all.filter((one) => one.isSolid);
  }
  private ground = (x: number, s: number) => this.mountain.height(x, s);

  hide() {
    this.isHidden = true;
    this.queue = [];
    this.group.visible = false;
  }

  /** Spreads everyone over the mountain around a place. Do it when nobody is watching. `company` stays on its chair. */
  scatter(at: THREE.Vector3, piste: number, company = -1) {
    this.isHidden = false;
    this.group.visible = true;
    this.queue = [];
    this.served = -1;
    const s = -at.z;
    const movable = this.all.filter(({ doing, chair }) => doing !== 'riding' || chair !== company);
    movable.forEach((local, i) => {
      if (i < IN_THE_QUEUE) {
        this.lineUp(local);
      } else if (i < IN_THE_QUEUE + ON_THE_LIFT) {
        this.seat(local, clamp(s, UNSEEN, LENGTH - UNSEEN) + ((i - IN_THE_QUEUE) / ON_THE_LIFT - 0.5) * 600);
      } else {
        const n = i - IN_THE_QUEUE - ON_THE_LIFT;
        const down = s > LENGTH - 400 ? LENGTH - 440 + n * 28 : Math.max(s, 0) + 45 + n * 34;
        this.send(local, down, n % 4 === 3 ? piste + 1 + ((n >> 2) % 2) : piste);
      }
      local.owed = 0;
      local.person.model.settle();
    });
  }

  // --- the player ---

  /** Someone gets on this chair together with the player. */
  join(chair: number) {
    if (!this.isHidden && !this.all.some((one) => one.chair === chair && isOnChair(one))) {
      const nearest = [...this.all]
        .filter((one) => one.isSolid && !one.isDown)
        .sort(byDistance(this.lift.boarding));
      const one = this.queue[0] ?? nearest[0];
      if (one) {
        this.board(one, chair, SEATS_TO_FILL[0]);
      }
    }
  }
  /** Who shares this chair. */
  companion(chair: number) {
    return this.all.find((one) => one.chair === chair && one.doing === 'riding');
  }

  /** Someone waiting in the queue, close enough to talk to. */
  near(at: THREE.Vector3) {
    return this.queue.find((one) => one.isAbout && one.at.distanceTo(at) < TALK_REACH)?.person;
  }

  /** The one closest to a place among those who are skiing. */
  closest(at: THREE.Vector3, within: number) {
    let best: Local | undefined;
    let least = within;
    for (const one of this.solid) {
      const away = one.at.distanceTo(at);
      if (away < least && one.skier.grounded && (one.doing === 'skiing' || one.doing === 'gliding')) {
        least = away;
        best = one;
      }
    }
    return best;
  }

  /** Keeps someone on foot from walking through people. */
  push(p: THREE.Vector3, radius: number) {
    for (const { at } of this.solid) {
      const [dx, dz] = [p.x - at.x, p.z - at.z];
      const away = Math.hypot(dx, dz);
      const room = radius + 0.3;
      if (away < room && away > 0.001 && Math.abs(p.y - at.y) < 1.5) {
        p.x = at.x + (dx / away) * room;
        p.z = at.z + (dz / away) * room;
      }
    }
  }

  /** One physics step of the player among them. Whoever is hit hard falls as well. */
  collide(hero: Skier) {
    for (const local of this.solid) {
      const blow = Math.abs(local.at.z - hero.pos.z) < 2 && bump(hero, local);
      if (blow) {
        this.queue = this.queue.filter((one) => one !== local);
        local.begin('skiing');
        local.vel.x += blow[0];
        local.vel.z += blow[1];
        local.skier.crash('');
      }
    }
  }

  /** What a falling body can hit. */
  bodies(visit: (x: number, z: number, radius: number, top: number) => void) {
    for (const { at, isDown } of this.solid) {
      if (!isDown) {
        visit(at.x, at.z, 0.25, at.y + 1.6);
      }
    }
  }

  // --- every frame ---

  /** `player` is where the player is, if there is one, and `isSkiing` tells that they are on their way down the hill. */
  update(dt: number, cam: THREE.Vector3, snow: SnowEffects, player: THREE.Vector3, isSkiing: boolean) {
    if (this.isHidden) {
      return;
    }
    this.frame++;
    this.player.copy(player);
    this.fillChairs();
    for (const local of this.all) {
      const away = local.at.distanceTo(cam);
      local.time += dt;
      local.owed += dt;
      const { model } = local.person;
      if (local.doing === 'riding') {
        this.ride(local, dt, away);
        continue;
      }
      const isDrawn = local.person.show(away);
      const every = local.isDown || away < 45 ? 1 : away < 130 ? 2 : isDrawn ? 3 : 6;
      if ((this.frame + local.i) % every === 0 || local.doing === 'boarding' || local.doing === 'leaving') {
        this.move(local, local.owed);
        local.owed = 0;
      } else {
        model.root.position.addScaledVector(local.vel, dt);
      }
      if (local.doing === 'skiing' && away < 45) {
        snow.plough(local.skier, this.mountain, dt, false);
      }
      if (isDrawn && model.level === 'near') {
        model.shade();
      }
    }
    this.moveOne(cam, player, isSkiing);
  }

  private move(local: Local, dt: number) {
    switch (local.doing) {
      case 'skiing':
        this.goDown(local, dt);
        break;
      case 'gliding':
        this.goToQueue(local, dt);
        break;
      case 'queueing': {
        const [x, s] = placeInQueue(this.queue.indexOf(local));
        this.glide(local, x, s, 0, dt, Math.atan2(-QUEUE.dx, -QUEUE.ds));
        break;
      }
      case 'boarding':
        this.getOn(local, dt);
        break;
      case 'leaving':
        this.leave(local, dt);
    }
  }

  // --- down ---

  private goDown(local: Local, dt: number) {
    const { skier } = local;
    if (skier.crashed) {
      local.clock.run(dt, () => skier.step(STEP, noInput()));
      return;
    }
    skier.step(dt, steer(local, this.mountain.pistes[local.piste], this.all, this.player));
    if (skier.s > VILLAGE && skier.grounded && !skier.crashed) {
      local.begin('gliding');
      local.path = skier.pos.x < 0 ? [...ROUND_THE_LIFT] : [];
    }
  }

  private goToQueue(local: Local, dt: number) {
    const { path, at } = local;
    const [x, s] = path[0] ?? placeInQueue(this.queue.length);
    const left = this.glide(local, x, s, path.length ? 25 : 0, dt);
    if (path.length && left < 5) {
      path.shift();
    } else if (!path.length && left < 8) {
      // from here on the place is theirs
      this.queue.push(local);
      local.begin('queueing');
    }
    // nobody stands on anybody's skis
    for (const other of this.all) {
      const away = other === local ? ROOM : Math.hypot(at.x - other.at.x, at.z - other.at.z);
      if (away < ROOM && away > 0.01 && other.isSolid) {
        at.x += ((at.x - other.at.x) / away) * (ROOM - away) * 0.2;
        at.z += ((at.z - other.at.z) / away) * (ROOM - away) * 0.2;
      }
    }
  }

  /** Glides over the flat village to a place, with `more` metres to go after that. Returns the metres left. */
  private glide(local: Local, x: number, s: number, more: number, dt: number, yaw?: number) {
    const { skier, at, vel } = local;
    const [dx, ds] = [x - at.x, s - skier.s];
    const left = Math.hypot(dx, ds);
    const speed = Math.hypot(vel.x, vel.z);
    const wanted = left < 0.04 ? 0 : Math.min(13, Math.sqrt(2.6 * (left + more)));
    const goes = clamp(wanted, speed - 6 * dt, speed + 2.5 * dt);
    const heading = left < 0.6 && yaw !== undefined ? yaw : left > 0.1 ? Math.atan2(dx, ds) : skier.yaw;
    const round = angle(heading - skier.yaw);
    const turn = clamp(round * 4, -2.6, 2.6) * dt;
    skier.yaw += turn;
    skier.edge = damp(skier.edge, clamp((turn / dt / 2.6) * (goes / 8), -1, 1), 6, dt);
    // close by they step straight to it
    const along = left < 5 ? Math.atan2(dx, ds) : skier.yaw;
    const step = Math.min(goes * dt, left);
    at.x += Math.sin(along) * step;
    at.z -= Math.cos(along) * step;
    at.y = this.ground(at.x, -at.z);
    vel.set(Math.sin(along) * goes, 0, -Math.cos(along) * goes);
    if (left < 0.04) {
      vel.set(0, 0, 0);
    }
    this.mountain.normal(at.x, skier.s, skier.normal);
    skier.step(dt, noInput());
    return left;
  }

  // --- up ---

  /** Sends one or two people from the queue to every chair that comes by. */
  private fillChairs() {
    const chair = this.lift.nextChair();
    const wait = this.lift.untilBoarding(chair);
    if (chair === this.served || wait > READY || wait < SHUFFLE) {
      return;
    }
    this.served = chair;
    const spare = this.queue.length - KEEP;
    const isTaken = this.all.some((one) => one.chair === chair && isOnChair(one));
    const count = isTaken ? 0 : Math.min(spare, spare > 1 && this.random() < 0.6 ? 2 : 1);
    for (let i = 0; i < count; i++) {
      this.board(this.queue[0], chair, SEATS_TO_FILL[i]);
    }
  }

  private board(local: Local, chair: number, seat: number) {
    this.queue = this.queue.filter((one) => one !== local);
    local.begin('boarding');
    Object.assign(local, { chair, seat });
    local.vel.set(0, 0, 0);
  }

  private getOn(local: Local, dt: number) {
    const { person, at, skier } = local;
    const { model } = person;
    const wait = this.lift.untilBoarding(local.chair);
    if (wait > READY) {
      local.time = 0; // the chair before it has to pass first
      if (wait > this.lift.rideTime) {
        local.begin('riding');
        return;
      }
    }
    const there = smooth(0, SHUFFLE, local.time);
    waitFor(this.lift, local.seat, this.ground, at).lerp(local.from, 1 - there);
    skier.yaw = local.fromYaw + angle(Math.PI - local.fromYaw) * there;
    local.turn.setFromAxisAngle(UP, -skier.yaw);
    this.standOrSit(local, smooth(0.45, 0, wait), dt);
    model.seat = SEAT_TO_SKIS;
    if (wait < dt * 1.5) {
      local.begin('riding');
    }
  }

  private ride(local: Local, dt: number, away: number) {
    const { person, skier, chair, seat, at, turn } = local;
    const { lift } = this;
    const left = lift.untilLeaving(chair);
    if (left <= 0 || left > lift.rideTime + 1) {
      local.begin('leaving');
      this.leave(local, dt);
      return;
    }
    onChair(lift.where(chair, this.chair), seat, at, turn);
    lift.speed(chair, local.vel);
    skier.yaw = this.chair.yaw;
    person.carry(at, turn);
    person.update(dt, 0, away);
    local.owed = 0;
  }

  private leave(local: Local, dt: number) {
    const { yaw, done } = getOff(local.from, local.seat, local.time, this.ground, local.at);
    local.skier.yaw = yaw;
    local.turn.setFromAxisAngle(UP, -yaw);
    local.vel.set(Math.sin(yaw) * 4, 0, -Math.cos(yaw) * 4);
    this.standOrSit(local, smooth(0.16, 0, done), dt);
    if (done === 1) {
      const n = this.random();
      local.piste = n < 0.4 ? 1 : n < 0.75 ? 2 : 0;
      const { x } = local.at;
      local.ski(local.skier.s, x, 4);
      local.skier.yaw = 0;
    }
  }

  /** The pose for getting on and off, `sit` from 0 to 1. */
  private standOrSit({ person: { model }, at, turn }: Local, sit: number, dt: number) {
    model.root.position.copy(at);
    model.root.quaternion.copy(turn);
    model.pose.sit = sit;
    model.ease(AT_EASE, 6, dt);
    model.update(dt);
  }

  // --- always some people around ---

  /** Looks at one person a frame, and moves them to where they are more use if nobody can see it. */
  private moveOne(cam: THREE.Vector3, player: THREE.Vector3, isSkiing: boolean) {
    const s = -player.z;
    const isUnseen = (at: THREE.Vector3) =>
      at.distanceTo(cam) > UNSEEN || (isSkiing && -at.z < s - BEHIND && at.distanceTo(cam) > BEHIND);
    const local = this.all[this.frame % PEOPLE];
    if (local.doing === 'queueing' || local.doing === 'boarding' || !isUnseen(local.at)) {
      return;
    }
    if (this.queue.length < IN_THE_QUEUE && isUnseen(this.lift.boarding)) {
      this.lineUp(local);
      return;
    }
    const isInVillage = s > LENGTH - 250;
    // whoever is ahead of a skiing player, or on their way to someone who isn't, is fine where they are
    const isAhead = -local.at.z > s && isSkiing && !isInVillage;
    const comes =
      local.doing === 'skiing' && !isSkiing && -local.at.z < s && local.at.distanceTo(cam) < UNSEEN * 1.8;
    if ((isAhead && local.at.distanceTo(cam) < UNSEEN * 2.2) || comes) {
      return;
    }
    const onTheLift = this.all.filter(({ doing }) => doing === 'riding').length;
    if (isSkiing && !isInVillage && onTheLift < ON_THE_LIFT) {
      // the chairs come up towards them
      this.seat(local, s + UNSEEN + 20 + this.random() * 260);
      return;
    }
    if (local.doing === 'riding' && isSkiing && !isInVillage && onTheLift <= ON_THE_LIFT) {
      this.seat(local, s + UNSEEN + 20 + this.random() * 260);
      return;
    }
    const away = (isSkiing && !isInVillage ? AHEAD : UNSEEN + 10) + this.random() * 200;
    const to = isSkiing && !isInVillage ? s + away : s - away;
    if (to > 20 && to < LENGTH - 120) {
      const own = this.mountain.nearest(player.x, clamp(s, 0, LENGTH)).index;
      this.send(local, to, own + (this.random() < SAME_RUN ? 0 : 1 + Math.floor(this.random() * 2)));
    }
  }

  /** Puts someone in the queue. */
  private lineUp(local: Local) {
    const [x, s] = placeInQueue(this.queue.length);
    local.skier.reset(s, x);
    local.skier.yaw = Math.atan2(-QUEUE.dx, -QUEUE.ds);
    this.queue.push(local);
    local.begin('queueing');
  }
  /** Puts someone on the free chair closest to a place on the way up. */
  private seat(local: Local, s: number) {
    if (s > LIFT_BOTTOM - 60 || s < LIFT_TOP + 60) {
      return;
    }
    let least = 60;
    for (let chair = 0; chair < this.lift.count; chair++) {
      const left = this.lift.untilLeaving(chair);
      const away = Math.abs(-this.lift.where(chair, this.chair).at.z - s);
      const isFree = !this.all.some((one) => one !== local && one.chair === chair && isOnChair(one));
      if (left > 0 && left < this.lift.rideTime && isFree && away < least) {
        least = away;
        local.chair = chair;
      }
    }
    if (least < 60) {
      local.seat = SEATS_TO_FILL[local.i % 3];
      local.begin('riding');
      onChair(this.lift.where(local.chair, this.chair), local.seat, local.at, local.turn);
      local.person.place(this.to.copy(local.at), Math.PI, SEAT_TO_SKIS);
      local.person.carry(local.at, local.turn);
    }
  }
  /** Sends someone down a run from `s` metres down. */
  private send(local: Local, s: number, piste: number) {
    const { pistes } = this.mountain;
    local.piste = piste % pistes.length;
    const run = pistes[local.piste];
    local.ski(s, run.centre(s) + (local.i % 2 ? 0.7 : -0.7) * run.half(s), 9);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const AT_EASE = {
  crouch: 0.2,
  lean: 0,
  twist: 0,
  air: 0,
  tuck: 0,
  brake: 0,
  push: 0,
  climb: 0,
  speed: 0,
  cheer: 0,
  idle: 1,
};

const isOnChair = ({ doing }: Local) => doing === 'riding' || doing === 'boarding';
const byDistance = (to: THREE.Vector3) => (a: Local, b: Local) =>
  a.at.distanceToSquared(to) - b.at.distanceToSquared(to);
const placeInQueue = (i: number): [x: number, s: number] => [QUEUE.x + i * QUEUE.dx, QUEUE.s + i * QUEUE.ds];
/** The same direction, from -π to π. */
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Numbers from 0 to 1 that come in the same order every time. */
function randomFrom(seed: number) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/** Everyone has their own rhythm, speed and side of the run. */
function steer({ skier, i }: Local, piste: Piste, others: Local[], player: THREE.Vector3): Input {
  const input = noInput();
  const { s, pos } = skier;
  const top = 8 + ((i * 7) % 5) * 1.5;
  if (!skier.grounded) {
    input.grab = i % 5 === 0 && skier.airTime > 0.2 && skier.airTime < 0.6;
    return input;
  }
  const wave = Math.sin(s / (13 + (i % 4) * 3) + i * 2.1);
  // one side of the run each, so that the way through the gates and over the jumps stays free
  const side = i % 2 ? 1 : -1;
  let x = piste.centre(s + 14) + side * (0.72 + wave * 0.16) * piste.half(s);
  if (piste.index === 0 && s < 18) {
    x = Math.max(x, 13); // past the first tower before crossing under the lift
  }
  for (const other of others) {
    const ahead = other.skier.s - s;
    const beside = other.at.x - pos.x;
    if (
      ahead > 0 &&
      ahead < 14 &&
      Math.abs(beside) < 2.2 &&
      other.skier !== skier &&
      other.doing === 'skiing'
    ) {
      x -= (beside < 0 ? -1 : 1) * 3.5;
    }
  }
  const behind = s + player.z;
  if (behind > 0 && behind < HEARS && Math.abs(player.x - pos.x) < 3) {
    x = pos.x + (Math.sign(pos.x - player.x) || side) * 6; // someone is coming: make way
  }
  // Stay in the lane between the lift and the terrace until clear of the last parasol.
  if (s < 0) {
    x += (Math.min(x, 13) - x) * smooth(0, -12, s);
  }
  const wanted = clamp(Math.atan2(x - pos.x, 14), -1.25, 1.25);
  input.steer = clamp((wanted - skier.yaw) * 2.2, -1, 1);
  input.brake = skier.speed > (s > LENGTH - 60 ? Math.min(top, 11) : top);
  input.tuck = skier.speed < 4;
  return input;
}

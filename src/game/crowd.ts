import * as THREE from 'three';
import { lineFor } from '../people/lines';
import { type Activity, Person, type PersonModels } from '../people/person';
import { LENGTH } from '../world/pistes';
import type { ChairPlace } from '../world/props/lift';
import { onChair, SEAT_TO_SKIS } from './on-lift';
import type { World } from './world';

/** Who is in the lodge: which kind of place, how many of them, and what they do there. */
const INDOORS: { spot: string; people: number; activity: Activity; mug?: boolean }[] = [
  { spot: 'serve', people: 1, activity: 'serve' },
  { spot: 'dance', people: 3, activity: 'dance' },
  { spot: 'fire', people: 1, activity: 'warm' },
  { spot: 'bar', people: 1, activity: 'sit', mug: true },
  { spot: 'stand', people: 1, activity: 'mug' },
  { spot: 'sit', people: 3, activity: 'sit', mug: true },
];
/** People standing outside: metres to the right and down, and the point they look at. */
const OUTDOORS: { x: number; s: number; at: [x: number, s: number]; activity: Activity }[] = [
  { x: 14, s: LENGTH + 70, at: [15.4, LENGTH + 70.6], activity: 'talk' },
  { x: 15.4, s: LENGTH + 70.6, at: [14, LENGTH + 70], activity: 'stand' },
  { x: 47, s: LENGTH + 80, at: [30, LENGTH + 40], activity: 'mug' },
  { x: 20, s: -8, at: [21.3, -7], activity: 'talk' },
  { x: 21.3, s: -7, at: [24, 40], activity: 'stand' },
];
/** Where people stroll in the village, back and forth. */
const STROLLS: [x: number, s: number][][] = [
  [
    [36, LENGTH + 84],
    [22, LENGTH + 60],
    [-24, LENGTH + 88],
    [10, LENGTH + 104],
  ],
];
/** Every so many chairs someone rides up, on this seat. The player sits on seat 1. */
const RIDERS = { every: 7, seats: [2, 3, 0] };

/** metres from the player where people can be talked to, and where they get out of the way */
const TALK_REACH = 1.9;
const ROOM = 0.42;
/** seconds someone keeps talking with their hands */
const TALKING = 3.4;
/** people sit still in furniture; everyone else can be bumped into */
const isSeated = (person: Person) => person.activity === 'sit';

interface Stroller {
  person: Person;
  path: [number, number][];
  next: number;
  rest: number;
}

/** Everyone who isn't skiing: in the lodge, on the square, on the summit and on the lift. */
export class Crowd {
  readonly group = new THREE.Group();
  private standing: Person[] = [];
  private riders: { person: Person; chair: number; seat: number }[] = [];
  private strollers: Stroller[] = [];
  /** who is talking to the player, the way they faced before, and seconds left */
  private talking?: { person: Person; yaw: number; left: number };
  private indoors: Person[] = [];
  private chair: ChairPlace = { at: new THREE.Vector3(), yaw: 0, swing: 0 };
  private at = new THREE.Vector3();
  private turn = new THREE.Quaternion();

  constructor(
    private world: World,
    models: PersonModels,
  ) {
    let look = 0;
    const invite = (activity: Activity, indoors = false) => {
      const person = new Person(models, look++, { indoors });
      person.activity = activity;
      this.group.add(person.model.root);
      return person;
    };
    const { lodge, props } = world;
    for (const { spot: kind, people, activity, mug = false } of INDOORS) {
      const spots = lodge.spots.filter((spot) => spot.kind === kind);
      for (let i = 0; i < people; i++) {
        const spot = spots[Math.floor(((i + 0.5) / people) * spots.length)];
        const person = invite(activity, true);
        person.hasMug = mug;
        person.place(spot.at, spot.yaw, spot.seat);
        this.standing.push(person);
        this.indoors.push(person);
      }
    }
    for (const { x, s, at, activity } of OUTDOORS) {
      const person = invite(activity);
      person.place(new THREE.Vector3(x, world.floor(x, -s), -s), Math.atan2(at[0] - x, at[1] - s));
      this.standing.push(person);
    }
    for (const path of STROLLS) {
      const person = invite('walk');
      const [x, s] = path[0];
      person.place(new THREE.Vector3(x, world.floor(x, -s), -s), 0);
      this.strollers.push({ person, path, next: 1, rest: 0 });
    }
    for (let chair = 2, i = 0; chair < props.lift.count; chair += RIDERS.every, i++) {
      if (i < 6) {
        this.riders.push({ person: invite('chair'), chair, seat: RIDERS.seats[i % RIDERS.seats.length] });
      }
    }
    for (const { person } of this.riders) {
      person.place(this.at, 0, SEAT_TO_SKIS);
    }
  }

  private get reachable() {
    return [...this.standing, ...this.strollers.map(({ person }) => person)];
  }

  /** Someone close enough to talk to. */
  near(at: THREE.Vector3) {
    let best: Person | undefined;
    let least = TALK_REACH;
    for (const person of this.reachable) {
      const away = person.model.root.position.distanceTo(at);
      if (away < least) {
        least = away;
        best = person;
      }
    }
    return best;
  }

  /** They turn to the player and say something. Returns who and what. */
  talk(person: Person, to: THREE.Vector3) {
    this.settle();
    const { pos, yaw } = person.walker;
    this.talking = { person, yaw, left: TALKING };
    if (!isSeated(person)) {
      person.walker.yaw = Math.atan2(to.x - pos.x, -(to.z - pos.z));
    }
    return pos.z > -100 ? lineFor(person, 'summit') : lineFor(person);
  }
  /** The one who talked goes back to what they were doing. */
  private settle() {
    if (this.talking) {
      this.talking.person.speaking = 0;
      this.talking.person.walker.yaw = this.talking.yaw;
      this.talking = undefined;
    }
  }

  /** Keeps someone on foot from walking through people. */
  push(p: THREE.Vector3, radius: number) {
    for (const person of this.reachable) {
      const { x, z } = person.model.root.position;
      const [dx, dz] = [p.x - x, p.z - z];
      const away = Math.hypot(dx, dz);
      const room = radius + ROOM - 0.12;
      if (!isSeated(person) && away < room && away > 0.001) {
        p.x = x + (dx / away) * room;
        p.z = z + (dz / away) * room;
      }
    }
  }

  update(dt: number, beat: number, cam: THREE.Vector3, player: THREE.Vector3, reserveChairs = false) {
    const { world, talking } = this;
    if (talking) {
      talking.left -= dt;
      talking.person.speaking = talking.left > 0.4 ? 1 : 0;
      if (talking.left <= 0 && talking.person.model.root.position.distanceTo(player) > TALK_REACH) {
        this.settle();
      }
    }
    for (const person of this.standing) {
      const { root } = person.model;
      if (!isSeated(person)) {
        this.turn.setFromAxisAngle(UP, -person.walker.yaw);
        root.quaternion.slerp(this.turn, 1 - Math.exp(-6 * dt));
      }
      person.update(dt, beat, root.position.distanceTo(cam));
    }
    for (const stroller of this.strollers) {
      this.stroll(stroller, dt, cam);
    }
    for (const { person, chair, seat } of this.riders) {
      const { lift } = world.props;
      const left = lift.untilLeaving(chair);
      const isUp = !reserveChairs && left > 0 && left < lift.rideTime;
      person.model.root.visible = isUp;
      if (isUp) {
        onChair(lift.where(chair, this.chair), seat, this.at, this.turn);
        person.carry(this.at, this.turn);
        person.update(dt, beat, this.at.distanceTo(cam));
      }
    }
    if (cam.distanceTo(world.lodge.group.position) < 60) {
      world.lodge.shadePeople([player, ...this.indoors.map(({ model }) => model.root.position)]);
    }
  }

  private stroll(stroller: Stroller, dt: number, cam: THREE.Vector3) {
    const { person, path } = stroller;
    const { pos } = person.walker;
    const [x, s] = path[stroller.next];
    const away = Math.hypot(x - pos.x, -s - pos.z);
    if (away < 1) {
      stroller.next = (stroller.next + 1) % path.length;
      stroller.rest = 5;
    }
    stroller.rest -= dt;
    const waits = stroller.rest > 0 || this.talking?.person === person;
    const wish = waits
      ? { x: 0, z: 0, run: false }
      : { x: (x - pos.x) / away, z: (-s - pos.z) / away, run: false };
    person.walk(dt, wish, this.world.walking, pos.distanceTo(cam));
  }
}

const UP = new THREE.Vector3(0, 1, 0);

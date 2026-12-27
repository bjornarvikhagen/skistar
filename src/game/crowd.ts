import * as THREE from 'three';
import { lineFor } from '../people/lines';
import { type Activity, Person, type PersonModels, type PersonOptions } from '../people/person';
import { GEAR } from '../skier/gear';
import { rng } from '../world/noise';
import { LENGTH } from '../world/pistes';
import type { Cabin } from '../world/village/cabins';
import type { Stall } from '../world/village/street-things';
import {
  BENCHES,
  FIRE,
  GROUPS,
  LODGE_TO_LIFT,
  MAIN,
  type Street,
  TABLE_SEATS,
  TO_CARS,
  TO_LIFT,
  type Walk,
  walk,
} from '../world/village/streets';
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
/** The two at the top of the lift: metres to the right and down, and the point they look at. */
const ON_THE_SUMMIT: { x: number; s: number; at: [x: number, s: number]; activity: Activity }[] = [
  { x: 20, s: -8, at: [21.3, -7], activity: 'talk' },
  { x: 21.3, s: -7, at: [24, 40], activity: 'stand' },
];
/** Who walks where: along which street, from and to which metre, which side, and whether they carry their skis. */
const WALKS: { street: Street; from: number; to: number; lane: number; skis?: boolean; pair?: boolean }[] = [
  { street: MAIN, from: 5, to: 141, lane: 0.9, pair: true },
  { street: MAIN, from: 10, to: 100, lane: 1.1 },
  { street: MAIN, from: 40, to: 139, lane: 0.8, pair: true },
  { street: MAIN, from: 66, to: 128, lane: 1.2, skis: true },
  { street: MAIN, from: 4, to: 74, lane: 0.7, skis: true, pair: true },
  { street: LODGE_TO_LIFT, from: 2, to: 46, lane: 0.6, skis: true },
  { street: LODGE_TO_LIFT, from: 4, to: 44, lane: 0.8, skis: true, pair: true },
  { street: TO_LIFT, from: 2, to: 27, lane: 0.9, skis: true, pair: true },
  { street: TO_CARS, from: 3, to: 40, lane: 0.7, skis: true, pair: true },
  { street: TO_CARS, from: 2, to: 38, lane: 0.9 },
];

/** metres from the player where people can be talked to, and where they get out of the way */
const TALK_REACH = 1.9;
const ROOM = 0.42;
/** seconds someone keeps talking with their hands */
const TALKING = 3.4;
/** people sit still in furniture; everyone else can be bumped into */
const isSeated = (person: Person) => person.activity === 'sit';

/** seconds between two frames of someone who walks this far away, in metres */
const FAR = 45;
const FAR_STEP = 1 / 20;
/** metres within which people in a group look at each other */
const FACES = 26;

interface Stroller {
  person: Person;
  path: Walk;
  next: number;
  rest: number;
  /** time that has gone by since the last step */
  owed: number;
}
/** People who stand together. They take turns to talk, and the others look at the one who does. */
interface Group {
  people: Person[];
  middle: THREE.Vector3;
  speaker: number;
  left: number;
}

/** Chairs at the bakery's tables that nobody sits on, by their place in `TABLE_SEATS`. */
export const FREE_CHAIRS = [2, 5];
type Invite = (activity: Activity, indoors?: boolean, options?: PersonOptions) => Person;
type Stand = (activity: Activity, x: number, s: number, yaw: number, seat?: number) => Person;
const random = rng(1893);

/** Everyone who isn't skiing: in the lodge, on the square and on the summit. */
export class Crowd {
  readonly group = new THREE.Group();
  private standing: Person[] = [];
  private strollers: Stroller[] = [];
  /** who is talking to the player, the way they faced before, and seconds left */
  private talking?: { person: Person; yaw: number; left: number };
  private indoors: Person[] = [];
  private groups: Group[] = [];
  /** who sells what, by the counter they stand behind */
  readonly sellers = new Map<Stall, Person>();
  /** who is in which cabin */
  private guests: { person: Person; cabin: Cabin }[] = [];
  private turn = new THREE.Quaternion();

  constructor(
    private world: World,
    models: PersonModels,
  ) {
    let look = 0;
    const invite: Invite = (activity, indoors = false, options = {}) => {
      const person = new Person(models, look++, { ...options, indoors });
      person.activity = activity;
      this.group.add(person.model.root);
      return person;
    };
    const { lodge } = world;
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
    for (const cabin of world.village.cabins.list) {
      for (const { activity, at, yaw, seat } of cabin.people) {
        const person = invite(activity, true);
        person.hasMug = activity === 'sit';
        person.place(at, yaw, seat);
        this.standing.push(person);
        this.guests.push({ person, cabin });
      }
    }
    const dress = (): PersonOptions => ({
      gear: {
        head: Math.floor(random() * GEAR.head.length),
        jacket: Math.floor(random() * GEAR.jacket.length),
        pants: Math.floor(random() * GEAR.pants.length),
        mask: Math.floor(random() * 4),
        pack: Math.floor(random() * GEAR.pack.length),
      },
    });
    const stand = (activity: Activity, x: number, s: number, yaw: number, seat?: number) => {
      const person = invite(activity, false, dress());
      person.place(new THREE.Vector3(x, world.floor(x, -s), -s), yaw, seat);
      this.standing.push(person);
      return person;
    };
    for (const { x, s, at, activity } of ON_THE_SUMMIT) {
      stand(activity, x, s, Math.atan2(at[0] - x, at[1] - s));
    }
    for (const { x, s, people } of GROUPS) {
      this.gather(x, s, people, stand);
    }
    this.openStalls(stand, invite);
    this.sitDown(stand);
    for (const { street, from, to, lane, skis, pair } of WALKS) {
      const start = random();
      for (let i = 0; i < (pair ? 2 : 1); i++) {
        const path = walk(street, from, to, lane + i * 0.85);
        const person = invite('walk', false, dress());
        if (skis) {
          person.model.gear = 'carried';
        }
        const at = Math.floor(start * path.points.length);
        const { x, s } = path.points[at];
        person.place(new THREE.Vector3(x, world.floor(x, -s), -s), 0);
        this.strollers.push({ person, path, next: (at + 1) % path.points.length, rest: 0, owed: 0 });
      }
    }
    this.reachable = [...this.standing, ...this.strollers.map(({ person }) => person)];
  }

  /** A ring of people around a place, close enough to hear each other. */
  private gather(x: number, s: number, count: number, stand: Stand) {
    const radius = 0.42 + count * 0.13;
    const shift = random() * 6.28;
    const people = Array.from({ length: count }, (_, i) => {
      const angle = shift + ((i + (random() - 0.5) * 0.35) / count) * Math.PI * 2;
      const away = radius * (0.92 + random() * 0.25);
      const [dx, ds] = [Math.sin(angle) * away, Math.cos(angle) * away];
      const activity: Activity = random() < 0.38 ? 'mug' : 'stand';
      return stand(activity, x + dx, s + ds, Math.atan2(-dx, -ds) + (random() - 0.5) * 0.5);
    });
    const middle = new THREE.Vector3(x, this.world.floor(x, -s) + 1.5, -s);
    this.groups.push({ people, middle, speaker: Math.floor(random() * count), left: random() * 4 });
  }

  /** Someone behind every counter, and customers in front. */
  private openStalls(stand: Stand, invite: Invite) {
    for (const [i, stall] of this.world.village.stalls.entries()) {
      const seller = invite('serve', false, { gear: { pack: 3, head: 3 + (i % 3) } });
      seller.place(stall.behind, stall.yaw);
      this.standing.push(seller);
      this.sellers.set(stall, seller);
      const queue: [right: number, out: number][] =
        i % 2
          ? [[0.75, 0.8]]
          : [
              [-0.7, 0.8],
              [-0.85, 1.75],
            ];
      for (const [right, out] of queue) {
        const { x, z } = stall.front(right, out);
        stand(out > 1 ? 'stand' : 'talk', x, -z, stall.yaw + Math.PI + 0.25 * Math.sign(-right));
      }
    }
  }

  /** On the benches, by the fire and at the tables of the bakery. Some places stay free for the player. */
  private sitDown(stand: Stand) {
    for (const [i, { x, s, yaw }] of BENCHES.entries()) {
      if (i % 3 !== 2) {
        const right = i % 2 ? 0.42 : -0.42;
        const person = stand('sit', x + Math.cos(yaw) * right, s - Math.sin(yaw) * right, yaw, 0.45);
        person.hasMug = i % 2 === 0;
      }
    }
    TABLE_SEATS.forEach(({ x, s, yaw }, i) => {
      if (!FREE_CHAIRS.includes(i)) {
        stand('sit', x, s, yaw, 0.45).hasMug = i % 3 !== 1;
      }
    });
    for (let i = 0; i < 4; i++) {
      const angle = 0.95 + (i / 4) * Math.PI * 2;
      const [x, s] = [FIRE.x + Math.sin(angle) * 1.75, LENGTH + FIRE.m + Math.cos(angle) * 1.75];
      stand('warm', x, s, angle + Math.PI);
    }
  }

  private reachable: Person[] = [];

  /** Someone close enough to talk to. */
  near(at: THREE.Vector3, reach = TALK_REACH) {
    let best: Person | undefined;
    let least = reach;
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
    if (this.guests.some((guest) => guest.person === person)) {
      return lineFor(person, 'cabin');
    }
    if (pos.z > -100) {
      return lineFor(person, 'summit');
    }
    const isIndoors = this.indoors.includes(person);
    return isIndoors || person.activity === 'serve' ? lineFor(person) : lineFor(person, 'plaza');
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

  update(dt: number, beat: number, cam: THREE.Vector3, player: THREE.Vector3) {
    const { world, talking } = this;
    this.player.copy(player);
    if (talking) {
      talking.left -= dt;
      talking.person.speaking = talking.left > 0.4 ? 1 : 0;
      if (talking.left <= 0 && talking.person.model.root.position.distanceTo(player) > TALK_REACH) {
        this.settle();
      }
    }
    for (const person of this.standing) {
      const { root } = person.model;
      const home = this.guests.find((guest) => guest.person === person)?.cabin;
      root.visible = home?.inside.visible ?? true;
      if (!root.visible) {
        continue; // behind walls, and nobody is there to see
      }
      const away = root.position.distanceTo(cam);
      if (!isSeated(person) && away < FACES) {
        this.turn.setFromAxisAngle(UP, -person.walker.yaw);
        root.quaternion.slerp(this.turn, 1 - Math.exp(-6 * dt));
      }
      person.update(dt, beat, away);
    }
    for (const group of this.groups) {
      this.chat(group, dt, cam);
    }
    for (const stroller of this.strollers) {
      this.stroll(stroller, dt, cam);
    }
    if (cam.distanceTo(world.lodge.group.position) < 60) {
      world.lodge.shadePeople([player, ...this.indoors.map(({ model }) => model.root.position)]);
    } else {
      const near = this.guests.filter(({ cabin }) => cabin.inside.visible);
      world.lodge.shadePeople([player, ...near.map(({ person }) => person.model.root.position)]);
    }
  }

  private chat(group: Group, dt: number, cam: THREE.Vector3) {
    const { people, middle } = group;
    if (middle.distanceTo(cam) > FACES) {
      return;
    }
    group.left -= dt;
    if (group.left < 0) {
      group.speaker = (group.speaker + 1 + Math.floor(random() * (people.length - 1))) % people.length;
      group.left = 2.5 + random() * 4;
    }
    const speaker = people[group.speaker];
    people.forEach((person, i) => {
      if (person === this.talking?.person) {
        return;
      }
      const speaks = person === speaker && group.left > 0.5;
      person.speaking = speaks ? 1 : 0;
      const other = speaks ? people[(i + 1) % people.length] : speaker;
      const { x, y, z } = other.model.root.position;
      person.gaze.set(x, y + 1.6, z);
      person.model.lookAt = person.gaze;
    });
  }

  private stroll(stroller: Stroller, dt: number, cam: THREE.Vector3) {
    const { person, path } = stroller;
    const { pos } = person.walker;
    const far = pos.distanceTo(cam);
    stroller.owed += dt;
    if (far > FAR && stroller.owed < FAR_STEP) {
      return;
    }
    const step = Math.min(stroller.owed, 0.1);
    stroller.owed = 0;
    const { x, s } = path.points[stroller.next];
    const away = Math.hypot(x - pos.x, -s - pos.z);
    if (away < 0.8) {
      if (path.stops.includes(stroller.next)) {
        stroller.rest = 7;
      }
      stroller.next = (stroller.next + 1) % path.points.length;
    }
    stroller.rest -= step;
    const waits = stroller.rest > 0 || this.talking?.person === person || this.isBlocked(person);
    const wish = waits
      ? { x: 0, z: 0, run: false }
      : { x: (x - pos.x) / away, z: (-s - pos.z) / away, run: false };
    person.walk(step, wish, this.world.walking, far);
  }

  /** The player stands right in front of them. */
  private isBlocked({ walker: { pos, yaw } }: Person) {
    const [dx, dz] = [this.player.x - pos.x, this.player.z - pos.z];
    const ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw);
    return ahead > 0 && Math.hypot(dx, dz) < 1.1;
  }
  private player = new THREE.Vector3();

  /** Everyone who stands or walks outside near a place, for skiers who don't look where they are going. */
  bodies(x: number, z: number, visit: (x: number, z: number, radius: number, top: number) => void) {
    for (const person of this.reachable) {
      const { position } = person.model.root;
      if (Math.abs(position.x - x) < 5 && Math.abs(position.z - z) < 5 && !this.isInside(person)) {
        visit(position.x, position.z, 0.3, position.y + 1.8);
      }
    }
  }
  private isInside(person: Person) {
    return this.indoors.includes(person) || this.guests.some((guest) => guest.person === person);
  }
}

const UP = new THREE.Vector3(0, 1, 0);

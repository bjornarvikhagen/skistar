import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch } from '../gfx';
import { damp } from '../math';
import { nameOf } from '../people/lines';
import type { Person } from '../people/person';
import { GEAR, type Loadout, type Slot } from '../skier/gear';
import type { SkierModel } from '../skier/model';
import type { Action } from '../ui/ui';
import type { Seat } from '../world/village/seat';
import { heartWaffle } from '../world/village/stalls';
import { BENCHES, TABLE_SEATS, type Trade } from '../world/village/streets';
import { type Crowd, FREE_CHAIRS } from './crowd';
import type { OnFoot } from './on-foot';
import type { World } from './world';

/** metres to a counter or a bed, and to a seat */
const REACH = 2.3;
const SEAT_REACH = 1.25;
/** bites or sips until it is finished */
const BITES = 4;

type Treat = 'mug' | 'bun' | 'waffle';
type Wearable = Extract<Trade, Slot>;
const isWearable = (sells: Trade): sells is Wearable => sells in GEAR;

/** What people say when they sell something. None of the lists is empty. */
const SAYS = {
  bun: [
    'Careful, straight from the oven.',
    'Best thing on the mountain, and I ski too.',
    'That was the last one. I say that every time.',
  ],
  mug: [
    'Extra cream. You look like you earned it.',
    'Two hands, small sips.',
    'Marshmallows are a food group up here.',
  ],
  waffle: [
    'Hearts taste better than squares. That is just science.',
    'Jam is on the house.',
    'Eat it while it still steams.',
  ],
  wax: [
    'There. They will run like butter now.',
    'Red wax today, the snow is perfect for it.',
    'Fresh wax. Mind your speed on the first turn.',
  ],
};
const FITS = [
  'suits you.',
  'was made for you.',
  'brings out the snow in your eyebrows.',
  'is my personal favourite.',
];

interface Game {
  world: World;
  crowd: Crowd;
  foot: OnFoot;
  model: SkierModel;
  gear(): Loadout;
  wear(slot: Slot, option: number): void;
  says(name: string, line: string, at: THREE.Vector3): void;
  /** fresh wax on the skis */
  wax(): void;
  hasWax(): boolean;
  /** sleep until the next time of day */
  nap(): void;
  click(): void;
}

/** What there is to do in the village on foot: eat, drink, shop, sit and sleep. */
export class Errands {
  private seats: Seat[];
  private holding = false;
  private bites = 0;
  private wasAtMouth = false;
  private talked = 0;

  constructor(
    private game: Game,
    models: GLTF,
  ) {
    const { world, model } = game;
    const outside = [
      ...BENCHES.map((bench, i) => (i % 3 === 2 ? bench : { ...bench, right: i % 2 ? -0.42 : 0.42 })),
      ...FREE_CHAIRS.map((i) => TABLE_SEATS[i]),
    ];
    this.seats = [
      ...world.village.cabins.list.flatMap(({ seats }) => seats),
      ...outside.map((place): Seat => {
        const { x, s, yaw } = place;
        const right = 'right' in place ? (place.right as number) : 0;
        const [px, ps] = [x + Math.cos(yaw) * right, s - Math.sin(yaw) * right];
        return { at: new THREE.Vector3(px, world.floor(px, -ps), -ps), yaw, height: 0.45 };
      }),
    ];
    models.scene.traverse((o) => {
      if (o.name === 'croissant') {
        const bun = (o as THREE.Mesh).geometry.clone();
        bun.setAttribute(
          'color',
          new THREE.BufferAttribute(new Float32Array(bun.attributes.position.count * 3).fill(1), 3),
        );
        bun
          .center()
          .rotateZ(Math.PI / 2)
          .translate(0, 0.045, 0);
        model.addTreat('bun', new THREE.Mesh(bun, world.lodge.materials.things));
      }
    });
    const batter = patch(new THREE.MeshStandardMaterial({ color: 0xb9793a, roughness: 0.9 }));
    model.addTreat(
      'waffle',
      new THREE.Mesh(
        heartWaffle(0.1)
          .rotateX(Math.PI / 2)
          .translate(0, 0.065, 0),
        batter,
      ),
    );
  }

  /** What can be done here, the closest thing first. */
  actions(at: THREE.Vector3): Action[] {
    const { foot, world } = this.game;
    if (foot.seat) {
      return [{ key: 'E', label: 'Get up', run: () => foot.getUp() }];
    }
    const away = (p: THREE.Vector3) => Math.hypot(p.x - at.x, p.z - at.z);
    const stall = world.village.stalls.find(({ counter }) => away(counter) < REACH);
    if (stall) {
      return this.shop(stall.sells, stall.counter, this.game.crowd.sellers.get(stall));
    }
    if (world.isIndoors(at)) {
      const { offers } = world.village.cabins.nearest(at);
      const offer = offers.find((one) => away(one.at) < REACH - 0.4);
      if (offer) {
        return this.indoors(offer.kind, offer.at);
      }
    }
    const seat = this.seats.find((one) => away(one.at) < SEAT_REACH && Math.abs(one.at.y - at.y) < 0.8);
    return seat ? [{ key: 'E', label: 'Sit down', at: above(seat.at, 1.1), run: () => foot.sit(seat) }] : [];
  }

  private shop(sells: Trade, at: THREE.Vector3, seller?: Person): Action[] {
    if (isWearable(sells)) {
      const label = { head: 'Try a hat', mask: 'Try a scarf', lens: 'Try goggles', gloves: 'Try gloves' }[
        sells
      ];
      return [{ key: 'E', label, at, run: () => this.tryOn(sells, seller) }];
    }
    const [treat, label]: [Treat, string] =
      sells === 'cocoa' ? ['mug', 'Hot cocoa'] : ['waffle', 'Get a waffle'];
    return this.holding ? [] : [{ key: 'E', label, at, run: () => this.serve(treat, seller) }];
  }

  private indoors(kind: 'buns' | 'wax' | 'bed', at: THREE.Vector3): Action[] {
    const { game } = this;
    if (kind === 'bed') {
      return [{ key: 'E', label: 'Take a nap', at, run: () => game.nap() }];
    }
    const seller = game.crowd.near(at, 3);
    if (kind === 'wax') {
      const wax = () => {
        game.wax();
        this.say(SAYS.wax, seller);
      };
      return game.hasWax() ? [] : [{ key: 'E', label: 'Wax your skis', at, run: wax }];
    }
    return this.holding
      ? []
      : [
          { key: 'E', label: 'Get a croissant', at, run: () => this.serve('bun', seller) },
          { key: 'Space', label: 'Hot cocoa', at, run: () => this.serve('mug', seller) },
        ];
  }

  private say(lines: string[], person?: Person) {
    if (person) {
      const { x, y, z } = person.model.root.position;
      this.game.says(nameOf(person), lines[this.talked++ % lines.length], new THREE.Vector3(x, y + 2, z));
    }
  }

  private serve(treat: Treat, seller?: Person) {
    const { model, foot, click } = this.game;
    model.holds = treat;
    model.left = 1;
    this.holding = foot.hasFullHands = true;
    this.bites = 0;
    click();
    this.say(SAYS[treat], seller);
  }

  /** The next one from the shelf. Hats are knitted here, so the helmets are left out. */
  private tryOn(slot: Wearable, seller?: Person) {
    const { game } = this;
    const all = GEAR[slot];
    const now = game.gear()[slot];
    let next = (now + 1) % all.length;
    while (slot === 'head' && (all[next] as { pattern?: number }).pattern !== 1) {
      next = (next + 1) % all.length;
    }
    game.wear(slot, next);
    this.say([`${all[next].name}? That ${FITS[this.talked % FITS.length]}`], seller);
  }

  /** Call every frame on foot. */
  update(dt: number) {
    const { model } = this.game;
    model.pose.mug = damp(model.pose.mug, this.holding ? 1 : 0, 6, dt);
    if (!this.holding) {
      return;
    }
    const isAtMouth = model.sip > 0.85;
    if (isAtMouth && !this.wasAtMouth) {
      this.bites++;
    }
    if (model.holds !== 'mug') {
      model.left = damp(model.left, 1 - this.bites * 0.2, 9, dt);
    }
    if (this.wasAtMouth && !isAtMouth && this.bites >= BITES) {
      this.drop();
    }
    this.wasAtMouth = isAtMouth;
  }

  /** Finished, or put away because both hands are needed. */
  drop() {
    this.holding = this.game.foot.hasFullHands = false;
  }
}

const above = (p: THREE.Vector3, height: number) => p.clone().setY(p.y + height);

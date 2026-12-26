import * as THREE from 'three';
import { makeHeadphones, makeSunglasses } from '../people/accessories';
import { BeatCounter } from '../people/beat';
import { lineFor } from '../people/lines';
import { type Activity, Person, type PersonModels, type PersonOptions } from '../people/person';
import { GEAR } from '../skier/gear';
import { rng } from '../world/noise';
import { gallery } from '../world/party/gallery';
import { across, back, PARTY } from '../world/party/plan';
import { STAGE, type Stage } from '../world/party/stage';

const DANCERS = 44;
/** metres between two of them */
const ROOM = 0.91;
/** metres from the camera within which this many are drawn in full; more would be slow */
const IN_FULL = 5;
/** metres from which nobody bothers to move */
const FAR = 170;
/** metres from a person to talk */
const TALK_REACH = 1.7;

/** Everyone at the afterski on the summit. */
export class Party {
  readonly group = new THREE.Group();
  /** counts the beats of the song that plays here */
  readonly beats = new BeatCounter();
  /** Everybody shares the same rig. Only guests at ground level can talk or block the player. */
  private people: { person: Person; away: number }[] = [];
  private floorGuests: Person[] = [];
  private speaking?: { person: Person; left: number };

  constructor(
    private stage: Stage,
    models: PersonModels,
  ) {
    const random = rng(1206);
    const invite = (
      look: number,
      activity: Activity,
      at: THREE.Vector3,
      yaw: number,
      options: PersonOptions = {},
    ) => {
      const person = new Person(models, look, options);
      person.activity = activity;
      person.place(at, yaw);
      this.group.add(person.model.root);
      this.people.push({ person, away: 0 });
      return person;
    };

    // the two behind the decks, who play for the valley behind them as much as for the crowd
    const dark = { jacket: 1, pants: 1, mask: 1, pack: 3 };
    const DUO = [
      { look: 9, x: 0.62, name: 'DJ Nordlys', hair: '#14100e' },
      { look: 7, x: -0.72, name: 'Vinter', hair: '#2a1c14' },
    ];
    for (const { look, x, name, hair } of DUO) {
      const at = stage.place(x, 0.12, STAGE);
      const person = invite(look, 'decks', at, -PARTY.turn, { gear: dark, indoors: true, hair, name });
      const { eyes, face } = models.heads[look].shapes;
      person.model.addToHead('sunglasses', makeSunglasses(eyes, face));
      if (x > 0) {
        person.model.addToHead('headphones', makeHeadphones(face, eyes));
      }
    }

    const places: [number, number][] = [];
    while (places.length < DANCERS) {
      const x = (random() * 2 - 1) * 5.4;
      const z = -2.65 - random() * 9;
      // A narrow aisle through the crowd all the way to the decks.
      if (Math.abs(x) < 0.94) {
        continue;
      }
      if (places.every(([px, pz]) => Math.hypot(px - x, pz - z) > ROOM)) {
        places.push([x, z]);
      }
    }
    const dancer = (i: number, at: THREE.Vector3, yaw: number) => {
      const gear = {
        head: 3 + Math.floor(random() * 3),
        pack: 3,
        jacket: Math.floor(random() * GEAR.jacket.length),
        pants: Math.floor(random() * GEAR.pants.length),
      };
      const person = invite(i * 3 + 1, 'dance', at, yaw, { gear, shades: random() < 0.35 });
      person.model.danceStyle = Math.floor(random() * 3);
    };
    places.forEach(([x, z], i) => {
      const at = stage.place(x, z);
      const toStage = Math.atan2(stage.place(0, 0).x - at.x, at.z - stage.place(0, 0).z);
      // now and then somebody dances with a friend instead of facing the music
      const turned = random() < 0.2 ? (random() - 0.5) * 3 : (random() - 0.5) * 0.7;
      dancer(i, at, toStage + turned);
    });
    const OTHERS: [number, number, number, Activity][] = [
      [-6.4, -4.5, 0.6, 'mug'],
      [-6.3, -8.7, -0.8, 'mug'],
      [-8.2, -9.4, -2.6, 'talk'],
      [6.5, -5.9, -0.4, 'mug'],
      [-9.3, -5.2, 1.6, 'mug'],
      [-12.2, -6.4, -1.57, 'serve'],
    ];
    OTHERS.forEach(([x, z, turn, activity], i) => {
      // `turn` is measured from facing the stage, to the right
      invite(i * 2 + 2, activity, stage.place(x, z), turn + Math.PI - PARTY.turn, {
        gear: { head: 3 + (i % 3), pack: 3 },
      });
    });
    this.floorGuests = this.people.map(({ person }) => person);
    gallery().forEach(({ x, z, height, yaw }, i) => {
      dancer(i + DANCERS, stage.place(x, z, height), yaw);
    });
  }

  /** The people by the bar and on the floor, for someone on foot next to them. */
  near(at: THREE.Vector3) {
    return this.floorGuests.find((person) => person.model.root.position.distanceTo(at) < TALK_REACH);
  }
  talk(person: Person) {
    this.speaking = { person, left: 3.4 };
    return lineFor(person, 'party');
  }
  isOnFloor(at: THREE.Vector3) {
    const x = across(at.x, -at.z);
    const z = back(at.x, -at.z);
    return x > -13.6 && x < 11.5 && z > -14 && z < 1.6;
  }
  /** How far it is to the music. */
  distance(at: THREE.Vector3) {
    return this.stage.floor.distanceTo(at);
  }

  /** Keeps someone on foot from walking through people. */
  push(p: THREE.Vector3, radius: number) {
    if (this.distance(p) > 30) {
      return;
    }
    for (const person of this.floorGuests) {
      const { x, z } = person.model.root.position;
      const [dx, dz] = [p.x - x, p.z - z];
      const away = Math.hypot(dx, dz);
      const room = radius + 0.28;
      if (away < room && away > 0.001) {
        p.x = x + (dx / away) * room;
        p.z = z + (dz / away) * room;
      }
    }
  }
  /** What someone on skis can run into. */
  bodies(x: number, z: number, visit: (x: number, z: number, radius: number, top: number) => void) {
    if (Math.hypot(this.stage.floor.x - x, this.stage.floor.z - z) > 24) {
      return;
    }
    for (const person of this.floorGuests) {
      const at = person.model.root.position;
      visit(at.x, at.z, 0.3, at.y + 1.8);
    }
  }

  /** `beat` jumps to 1 on every beat of the song that plays here. */
  update(dt: number, beat: number, cam: THREE.Vector3) {
    this.beats.update(dt, beat);
    this.stage.update(dt, beat);
    const isFar = this.distance(cam) > FAR;
    this.group.visible = !isFar;
    if (isFar) {
      return;
    }
    const { people, speaking } = this;
    if (speaking) {
      speaking.left -= dt;
      speaking.person.speaking = speaking.left > 0.4 ? 1 : 0;
    }
    for (const one of people) {
      one.away = one.person.model.root.position.distanceTo(cam);
    }
    const limit = people.map(({ away }) => away).sort((a, b) => a - b)[IN_FULL];
    for (const { person, away } of people) {
      // whoever isn't among the closest is drawn as if they were further away
      person.update(dt, beat, away < limit ? away : Math.max(away, 13));
    }
  }
}

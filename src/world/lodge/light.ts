import * as THREE from 'three';
import { LAMPS, ROOM } from '../../indoors';
import { BALL } from './furniture';
import { BAR, HEARTH, ROOM_SHAPE, TABLES } from './plan';

export interface Lamp {
  at: [number, number, number];
  colour: string;
  power: number;
  /** it has a shade, so it lights downwards */
  shade?: boolean;
}
interface LitRoom {
  at: THREE.Vector3;
  turn: number;
  /** half the width, half the depth, height of the walls, steepness of the roof */
  shape: [number, number, number, number];
  /** the first one is a fire */
  lamps: Lamp[];
}

/** Where the lamps are, and what colour and strength. Several real ones near each other count as one. */
export const GLOW = '#ffe0be';
const DISCO = 4;
const lamps: Lamp[] = [
  { at: [0, 0.95, HEARTH.front - 0.25], colour: '#ffc592', power: 17 },
  ...TABLES.map(({ x, z }) => ({
    at: [x, 2.05, z] as [number, number, number],
    colour: GLOW,
    power: 15,
    shade: true,
  })),
  { at: [BAR.x + 0.1, 2.1, 2.9], colour: GLOW, power: 17, shade: true },
  { at: [BALL.x, BALL.y - 0.2, BALL.z], colour: '#ffc6a0', power: 11 },
  // the string lights under the roof, and one over the gear
  { at: [0, 3.5, -1.2], colour: GLOW, power: 24 },
  { at: [-5.6, 3, 4.2], colour: GLOW, power: 14 },
  // the lanterns and bulbs on the porch
  { at: [0, 2.55, -7.7], colour: '#ffcb90', power: 8 },
];

/** Lights one of the rooms that the materials know about. The first lamp is a fire. */
export class Lighting {
  private colours: THREE.Color[] = [];
  private time = 0;

  constructor(private room: number) {}

  /** Tells every material where the room is and how it is lit. */
  move({ at, turn, shape, lamps: list }: LitRoom) {
    const { room } = this;
    ROOM.uRoom.value[room].set(at.x, at.y, at.z, 1);
    ROOM.uRoomTurn.value[room].set(Math.cos(turn), Math.sin(turn));
    ROOM.uRoomShape.value[room].set(...shape);
    this.colours = list.map(({ colour, power }) => new THREE.Color(colour).multiplyScalar(power));
    for (let i = 0; i < LAMPS; i++) {
      this.colour(i).setRGB(0, 0, 0);
      const lamp = list[i];
      if (lamp) {
        ROOM.uLampAt.value[room * LAMPS + i].set(...lamp.at, lamp.shade ? 1 : 0);
      }
    }
    this.flicker(0);
  }

  protected colour(lamp: number) {
    return ROOM.uLampCol.value[this.room * LAMPS + lamp];
  }

  /** Lets the fire burn; everything else shines steadily. */
  flicker(dt: number) {
    this.time += dt;
    const t = this.time;
    const fire =
      1 + 0.1 * Math.sin(t * 9.1) + 0.08 * Math.sin(t * 14.7 + 1.3) + 0.06 * Math.sin(t * 23.9 + 4);
    this.colours.forEach((colour, i) => {
      this.colour(i)
        .copy(colour)
        .multiplyScalar(i === 0 ? fire : 1);
    });
    return t;
  }

  /** Lets go of the light, for when the room is taken away. */
  dispose() {
    ROOM.uRoom.value[this.room].w = 0;
  }
}

/** The light of the lodge, with a mirror ball that follows the music. */
export class RoomLight extends Lighting {
  constructor(at: THREE.Vector3, turn: number) {
    super(0);
    const { x, z, eaves, pitch } = ROOM_SHAPE;
    this.move({ at, turn, shape: [x, z, eaves, pitch], lamps });
    this.update(0, 0);
  }

  update(dt: number, beat: number) {
    const wave = 0.5 + 0.5 * Math.sin(this.flicker(dt) * 0.9);
    const disco = this.colour(DISCO).multiplyScalar(0.6 + beat * 1.1);
    disco.g *= 0.55 + 0.45 * wave;
    disco.b *= 0.5 + 1.3 * (1 - wave);
  }
}

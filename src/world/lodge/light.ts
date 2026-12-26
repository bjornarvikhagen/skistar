import * as THREE from 'three';
import { LAMPS, ROOM } from '../../indoors';
import { BALL } from './furniture';
import { BAR, HEARTH, ROOM_SHAPE, TABLES } from './plan';

/** Where the lamps are, and what colour and strength. Several real ones near each other count as one. */
const GLOW = '#ffe0be';
const FIRE = 0;
const DISCO = 4;
const lamps: { at: [number, number, number]; colour: string; power: number; shade?: boolean }[] = [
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

/** Tells every material where the room is and how it is lit. */
export class RoomLight {
  private colours = lamps.map(({ colour, power }) => new THREE.Color(colour).multiplyScalar(power));
  private time = 0;

  constructor(at: THREE.Vector3, turn: number) {
    ROOM.uRoom.value.set(at.x, at.y, at.z, 1);
    ROOM.uRoomTurn.value.set(Math.cos(turn), Math.sin(turn));
    ROOM.uRoomShape.value.set(ROOM_SHAPE.x, ROOM_SHAPE.z, ROOM_SHAPE.eaves, ROOM_SHAPE.pitch);
    for (let i = 0; i < LAMPS; i++) {
      const [x, y, z] = lamps[i].at;
      ROOM.uLampAt.value[i].set(x, y, z, lamps[i].shade ? 1 : 0);
    }
    this.update(0, 0);
  }

  update(dt: number, beat: number) {
    this.time += dt;
    const t = this.time;
    const flicker =
      1 + 0.1 * Math.sin(t * 9.1) + 0.08 * Math.sin(t * 14.7 + 1.3) + 0.06 * Math.sin(t * 23.9 + 4);
    this.colours.forEach((colour, i) => {
      const strength = i === FIRE ? flicker : i === DISCO ? 0.6 + beat * 1.1 : 1;
      ROOM.uLampCol.value[i].copy(colour).multiplyScalar(strength);
    });
    const disco = ROOM.uLampCol.value[DISCO];
    const wave = 0.5 + 0.5 * Math.sin(t * 0.9);
    disco.g *= 0.55 + 0.45 * wave;
    disco.b *= 0.5 + 1.3 * (1 - wave);
  }

  /** Lets go of the light, for when the lodge is taken away. */
  dispose() {
    ROOM.uRoom.value.w = 0;
  }
}

import type { Loadout, Slot } from '../src/skier/gear';
import { type Pose, restPose } from '../src/skier/pose.ts';

export const PATH = '/multiplayer';
export const CAPACITY = 4;
export const CODE_LENGTH = 6;
export const VILLAGE = -1;
export const STEP_MS = 50;

export interface Player {
  /** Stable seat in this room, also determines colour and starting lane. */
  id: number;
  name: string;
  waiting: boolean;
}

export const POSE = Object.keys(restPose()) as (keyof Pose)[];
export const SLOTS: Slot[] = ['skis', 'jacket', 'pants', 'head', 'lens', 'mask', 'gloves', 'pack'];

/** The local game owns physics, collisions and scoring. */
export interface Frame {
  /** when this was, in milliseconds on the server's clock */
  time: number;
  pos: number[];
  /** metres per second, to tell where someone is by now */
  vel: number[];
  /** how hard the skis turn (-1 to 1) and slide (0 to 1), for the snow they throw up */
  edge: number;
  skid: number;
  air: boolean;
  turn: number[];
  pose: number[];
  outfit: Loadout;
  gear: 'on' | 'off' | 'carried';
  changing: number | null;
  goggles: boolean;
  mode: 'walk' | 'ski' | 'lift';
  /** Seconds to the summit while seated. */
  chair: number | null;
  /** During a tumble only, joint positions and the two loose skis. */
  fall: number[] | null;
  paused: boolean;
  score: number | null;
  finished: boolean;
}

export type ClientMessage =
  | { type: 'enter'; name: string; code: string; waiting: boolean }
  | { type: 'wait'; waiting: boolean }
  | { type: 'pick'; place: number }
  | { type: 'start' }
  | { type: 'move'; frame: Frame | null }
  | { type: 'bump'; to: number; push: number[] };

export type ServerMessage =
  | { type: 'welcome'; id: number; code: string; now: number }
  | { type: 'room'; players: Player[]; place: number }
  | { type: 'start'; place: number; at: number }
  | { type: 'move'; id: number; frame: Frame | null }
  /** `id` crashed into you; `push` is the change in your speed, x and z */
  | { type: 'bump'; id: number; push: number[] }
  | { type: 'error'; message: string };

const numbers = (a: unknown, length: number, limit: number): a is number[] =>
  Array.isArray(a) && a.length === length && a.every((n) => Number.isFinite(n) && Math.abs(n) <= limit);

function outfit(gear: Loadout) {
  return (
    gear &&
    Object.keys(gear).length === SLOTS.length &&
    SLOTS.every((k) => Number.isInteger(gear[k]) && gear[k] >= 0 && gear[k] < 100)
  );
}

/** Players further apart than this can't have touched, however slow the connection is. */
const BUMP_REACH = 15;
export const validPush = (push: unknown) => numbers(push, 2, 60);
/** Whether two players are close enough to crash. */
export const canBump = (a: Frame | null, b: Frame | null) =>
  !!a &&
  !!b &&
  !a.paused &&
  !b.paused &&
  a.mode !== 'lift' &&
  b.mode !== 'lift' &&
  Math.hypot(...a.pos.map((n, i) => n - b.pos[i])) < BUMP_REACH;

/** Check all network values before relaying them to another player's renderer. */
export function validFrame(f: Frame): boolean {
  return (
    !!f &&
    Object.keys(f).length === 18 &&
    Number.isFinite(f.time) &&
    numbers(f.pos, 3, 5000) &&
    numbers(f.vel, 3, 100) &&
    numbers([f.edge, f.skid], 2, 2) &&
    typeof f.air === 'boolean' &&
    numbers(f.turn, 4, 1.01) &&
    Math.abs(Math.hypot(...f.turn) - 1) < 0.01 &&
    numbers(f.pose, POSE.length, 150) &&
    outfit(f.outfit) &&
    ['on', 'off', 'carried'].includes(f.gear) &&
    (f.changing === null || (Number.isFinite(f.changing) && f.changing >= 0 && f.changing <= 10)) &&
    typeof f.goggles === 'boolean' &&
    ['walk', 'ski', 'lift'].includes(f.mode) &&
    (f.chair === null || (f.mode === 'lift' && Number.isFinite(f.chair) && Math.abs(f.chair) <= 1000)) &&
    (f.fall === null || numbers(f.fall, 14 * 3 + 2 * 7, 5000)) &&
    typeof f.paused === 'boolean' &&
    typeof f.finished === 'boolean' &&
    (f.score === null || (Number.isInteger(f.score) && f.score >= 0 && f.score <= 1e9))
  );
}

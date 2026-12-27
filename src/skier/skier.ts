import * as THREE from 'three';
import { clamp, damp, lerp } from '../math';
import type { Slope } from '../world/mountain';
import { LIMITS } from '../world/pistes';
import { type Rail, Slide } from '../world/rails';
import { facing, headingOn } from './directions';
import { Fall } from './fall';
import { type Input, noInput } from './input';
import type { SkierModel } from './model';
import type { Solids, Walls } from './ragdoll';

export interface Landing {
  /** seconds in the air */
  air: number;
  /** half turns and whole flips */
  spins: number;
  flips: number;
  /** seconds the grab was held */
  grab: number;
  grabName: string;
  quality: 'perfect' | 'clean' | 'sketchy';
  impact: number;
}
/** One ride on a rail, when it is over. */
export interface Ride {
  kind: Rail['kind'];
  metres: number;
  /** half turns on the way on and while sliding */
  spins: number;
  /** the skis lay across it */
  sideways: boolean;
}
export interface SkierEvents {
  /** `power` is 0 when the snow only drops away for a moment, and 1 for the highest jump */
  takeoff?(power: number): void;
  land?(landing: Landing): void;
  /** the skis meet a rail; `force` 0 to 1 */
  clank?(force: number): void;
  slide?(ride: Ride): void;
  crash?(why: string): void;
  /** a body part hits the snow during a fall */
  thud?(force: number): void;
  /** back on the feet after a fall */
  up?(): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const HALF_TURN = Math.PI;
const FULL_TURN = Math.PI * 2;
/** radians per second, for the turn after jumping off the lift */
const HALF_TURN_SPEED = 4.6;
const GRAVITY = 9.81;
/** The edge of a half-pipe, in metres per second: the least speed to fly, the most upwards, and back towards the middle. */
const LIP = { least: 2.5, most: 4.8, back: 0.9, slope: 0.28 };
/** a little more than real, so that jumps stay modest */
const GRAVITY_IN_THE_AIR = 10.4;

/** The slope below the village, where a gentle hand turns skiers round. */
const BOTTOM = LIMITS.bottom;

/** At speed the skis turn no further than this from straight down, in radians; slower than `SLOW` they go all round. */
const SIDEWAYS = 1.75;
const SLOW = 6;

/** Skis turned further than this off a rail lie across it, in radians. */
const ACROSS = 0.75;
/** metres above a rail, and below its top, where the skis still get onto it */
const ABOVE = 0.02;
const BELOW = 0.3;

/** What each grab is called, by hand and place. The pose reads the same numbers. */
const GRABS = ['Safety grab', 'Mute grab', 'Tail grab'];
const [SAFETY, MUTE, TAIL] = [0, 1, 2];

/** How far an angle is from the nearest multiple of `step`. */
const offBy = (angle: number, step: number) => angle - Math.round(angle / step) * step;

/** How a skier moves: on the snow, in the air, and (with `Fall`) when it goes wrong. */
export class Skier {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** which way the skis point; 0 is straight down the hill, positive to the right */
  yaw = 0;
  grounded = true;
  /** stands still and only poses */
  frozen = true;
  /** stepping up the hill */
  private climbs = false;
  /** fresh wax: everything glides a little better */
  waxed = false;
  /** glides to a stop on flat groomed snow instead of skating on; tuck to skate */
  coasting = false;
  /** 1 to 5, from the skis */
  stats = { speed: 3, turn: 3, pop: 3 };
  /** what a falling body can hit */
  solids?: Solids;
  walls?: Walls;

  // on the snow
  /** how hard the skis carve, -1 to 1 */
  edge = 0;
  /** how much the skis slide sideways, from 0 */
  skid = 0;
  /** legs pushed together by a landing, 0 to 1 */
  compress = 0;
  /** legs loaded for a jump, 0 to 1 */
  charge = 0;
  private wasLoading = false;

  // in the air
  airTime = 0;
  /** turned so far, in radians */
  spin = 0;
  flip = 0;
  private spinSpeed = 0;
  private flipSpeed = 0;
  private grabTime = 0;
  private grab = SAFETY;
  private takeoffYaw = 0;
  /** what is left of the half turn after jumping off the lift, in radians; steering ends it */
  private halfTurn = 0;
  /** opening up for the landing, 0 to 1 */
  private opening = 0;

  // on a rail
  /** what the skis slide on when it isn't snow; `grounded` is false then */
  sliding: Slide | null = null;
  /** the longest time across the rail, to name it by, in seconds */
  private across = 0;
  /** came off a rail: landing across the slope is fine */
  private offRail = false;

  // falling
  /** seconds since the fall began, or 0 */
  crashed = 0;
  /** seconds since getting up began, or 0 */
  rising = 0;
  /** seconds left of a moment of grace afterwards */
  private safe = 0;
  private fall: Fall;

  // what the body shows, following the physics a little behind
  readonly normal = new THREE.Vector3(0, 1, 0);
  readonly up = new THREE.Vector3(0, 1, 0);
  private bodyYaw = 0;
  /** the side the skis slide out to, from -1 to 1; it swings over */
  private slideSide = 0;
  /** how far a spin tips off its axis */
  private cork = 0;
  /** rocking back upright after an uneven flip */
  private pitchLeft = 0;
  /** stands still with the edges in, even on a steep slope */
  private parked = false;
  /** goes on the way it landed until the player steers */
  private holdsLine = false;

  constructor(
    readonly model: SkierModel,
    public track: Slope,
    readonly on: SkierEvents = {},
  ) {
    this.fall = new Fall(this);
  }

  /** metres down the mountain */
  get s() {
    return -this.pos.z;
  }
  get speed() {
    return this.vel.length();
  }

  reset(s: number, x = this.track.middle(0, s)) {
    this.pos.set(x, this.track.height(x, s), -s);
    this.vel.set(0, 0, 0);
    this.yaw = Math.atan((this.track.middle(x, s + 6) - this.track.middle(x, s)) / 6);
    this.grounded = true;
    this.crashed = this.rising = this.safe = 0;
    this.airTime = this.grabTime = 0;
    this.holdsLine = this.parked = this.offRail = false;
    this.sliding = null;
    this.relax();
    this.track.normal(x, s, this.normal);
    this.up.copy(this.normal);
    this.place(0.001, noInput(), true);
  }

  /** Stands still at a place on the snow, facing any way, until the player pushes off. */
  stand(at: THREE.Vector3, yaw: number) {
    this.reset(-at.z, at.x);
    this.yaw = this.bodyYaw = yaw;
    this.parked = true;
    this.place(0.001, noInput(), true);
  }

  /** Lets go of a chair in the air. Without steering, the body turns half round on the way down. */
  dropFrom(at: THREE.Vector3, vel: THREE.Vector3, yaw: number) {
    this.reset(-at.z, at.x);
    this.pos.copy(at);
    this.vel.copy(vel);
    this.yaw = this.bodyYaw = yaw;
    this.up.copy(UP);
    this.takeOff(0.3);
    this.halfTurn = HALF_TURN;
  }

  /** Lets go of everything the body was in the middle of. */
  private relax() {
    this.edge = this.skid = this.compress = this.charge = 0;
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0;
    this.opening = this.cork = this.pitchLeft = 0;
    this.wasLoading = false;
  }

  step(dt: number, input: Input) {
    if (!this.frozen) {
      if (this.crashed) {
        this.fall.step(dt, input.jump);
        return;
      }
      this.safe = Math.max(0, this.safe - dt);
      if (this.grounded) {
        this.ride(dt, input);
      } else if (this.sliding) {
        this.slide(dt, input, this.sliding);
      } else {
        this.fly(dt, input);
      }
    }
    if (!this.crashed) {
      this.place(dt, input);
    }
  }

  // --- on the snow ---

  private ride(dt: number, input: Input) {
    const { x } = this.pos;
    this.track.normal(x, this.s, this.normal);
    const speed = this.speed;
    this.steer(dt, input, speed);
    this.parked &&= !input.tuck && !input.jump;
    if (this.parked) {
      this.vel.set(0, 0, 0);
      this.pos.y = this.track.height(this.pos.x, this.s);
      return;
    }
    this.glide(dt, input, speed);
    this.stayNearPiste(dt);
    const pop = this.loadLegs(dt, input);
    this.followSnow(dt, pop, speed);
  }

  private steer(dt: number, { steer, tuck, brake }: Input, speed: number) {
    this.edge = damp(this.edge, steer, steer ? 7 : 9, dt);
    const agility =
      (1.45 + this.stats.turn * 0.13) *
      (1 - 0.42 * clamp((speed - 8) / 26, 0, 1)) *
      (tuck ? 0.62 : 1) *
      clamp(speed / 3, 0.7, 1);
    const facesDown = Math.abs(this.yaw) <= SIDEWAYS;
    this.yaw += this.edge * agility * dt * (brake ? 1.25 : 1);
    this.holdsLine &&= !steer;
    if (!steer && speed > 2 && facesDown && !this.holdsLine) {
      // with hands off, skis drift back to the fall line, but not straight after a jump
      const drift = Math.atan2(this.vel.x, -this.vel.z) * 0.4 - this.yaw * 0.6;
      this.yaw += clamp(drift, -1, 1) * 0.5 * dt;
    }
    if (speed > SLOW && facesDown) {
      this.yaw = clamp(this.yaw, -SIDEWAYS, SIDEWAYS);
    }
    // the same way, counted from the other side
    const turns = Math.round(this.yaw / FULL_TURN) * FULL_TURN;
    this.yaw -= turns;
    this.bodyYaw -= turns;
  }

  /** Just got up: nothing knocks them down again right away. */
  get isSafe() {
    return this.safe > 0;
  }

  /** Sliding tails first, after landing a half turn. */
  get isBackwards() {
    const { vel, yaw } = this;
    return this.grounded && this.speed > 2.6 && vel.x * Math.sin(yaw) - vel.z * Math.cos(yaw) < 0;
  }

  /** A good push with the poles, the way the skis point. */
  pushOff() {
    this.parked = false;
    const forward = headingOn(this.normal, this.yaw);
    this.vel.addScaledVector(forward, forward.y > 0.04 ? 1.5 : 4);
  }

  /** Gravity pulls downhill, edges turn sideways speed into forward speed, snow and air slow it all down. */
  private glide(dt: number, { tuck, brake }: Input, speed: number) {
    const { vel, normal, stats, track } = this;
    const forward = headingOn(normal, this.yaw);
    const right = new THREE.Vector3().crossVectors(forward, normal).normalize();
    vel.addScaledVector(UP, -GRAVITY * 1.12 * dt);
    const intoSnow = vel.dot(normal);
    if (intoSnow < 0) {
      vel.addScaledVector(normal, -intoSnow);
    }
    const along = vel.dot(forward);
    const across = vel.dot(right);
    const away = vel.dot(normal);
    const deep = clamp((track.deep(this.pos.x, this.s) - 1) / 7, 0, 1);

    const grip = lerp(4.6 + stats.turn * 0.5, 2.4, deep) * (brake ? 0.55 : 1);
    const sideways = across * Math.exp(-grip * dt);
    // a perfect carve keeps all its energy, never more
    const perfect = Math.sqrt(along * along + across * across - sideways * sideways);
    let ahead = Math.sign(along || 1) * lerp(Math.abs(along), perfect, brake ? 0.1 : 0.84);
    this.skid = damp(
      this.skid,
      clamp(Math.abs(sideways) / 6, 0, 1) + (brake ? clamp(speed / 9, 0, 1) : 0),
      10,
      dt,
    );

    const wax = this.waxed ? 0.88 : 1;
    const drag = wax * (tuck ? 0.0029 : 0.0056) * (1.18 - stats.speed * 0.06) + deep * 0.006;
    const stopping = this.coasting && !tuck && normal.y > 0.993;
    const friction = 0.3 * wax + deep * 1.5 + (brake ? 8.5 : 0) + (stopping ? 1 : 0);
    ahead -= Math.sign(ahead) * Math.min(Math.abs(ahead), (friction + drag * ahead * ahead) * dt);
    const uphill = clamp(forward.y, 0, 0.7);
    this.climbs = uphill > 0.04 && speed < SLOW && tuck && !brake;
    if (this.climbs) {
      // skis in a V, step by step, slower where it is steep
      ahead = Math.max(ahead, damp(along, lerp(3.4, 1.5, uphill / 0.5), 12, dt));
    } else if (uphill > 0.04 && Math.abs(along) < 1.5) {
      ahead = 0; // the edges hold
    } else if (speed < 4.5 && !brake && (tuck || !this.coasting || deep > 0.2)) {
      ahead += 3.4 * dt; // skate off from a standstill
    }
    vel.copy(forward).multiplyScalar(ahead).addScaledVector(right, sideways).addScaledVector(normal, away);
  }

  /** Hold to load the legs, let go to jump. Returns the upward speed, or 0. */
  private loadLegs(dt: number, { jump }: Input) {
    if (jump) {
      this.charge = Math.min(1, this.charge + dt * 2.6);
      this.wasLoading = true;
      return 0;
    }
    if (!this.wasLoading) {
      return 0;
    }
    const onKicker = this.track.kicker(this.pos.x, this.s) > 0;
    const pop = (1.2 + 1.5 * this.charge) * (0.8 + this.stats.pop * 0.09) * (onKicker ? 0.55 : 1);
    this.wasLoading = false;
    this.charge = 0;
    return pop;
  }

  /** Moves on, and takes off when jumping or when the snow drops away. */
  private followSnow(dt: number, pop: number, speed: number) {
    const { pos, track } = this;
    const onKicker = track.kicker(pos.x, this.s) > 0;
    pos.addScaledVector(this.vel, dt);
    const snow = track.height(pos.x, this.s);
    const gap = pos.y - snow;
    if (this.overTheLip()) {
      this.vel.addScaledVector(UP, pop * 0.5);
      pos.y = Math.max(pos.y, snow) + 0.03;
      this.takeOff(0.5);
    } else if (pop) {
      this.vel.addScaledVector(UP, pop);
      pos.y = Math.max(pos.y, snow) + 0.03;
      this.takeOff(clamp(pop / 3, 0.2, 1));
    } else if (gap > (onKicker ? 0.12 : 0.3 + 0.004 * speed)) {
      this.takeOff(onKicker ? 0.4 : 0);
    } else {
      this.compress = damp(this.compress, clamp((-gap / dt) * 0.02, 0, 0.5), 8, dt);
      pos.y = snow;
      this.keepBesideRails();
    }
  }

  /**
   * The walls of a half-pipe end straight up, which the snow here is too coarse to show. So at the edge, speed towards
   * the side becomes speed upwards, and a little back in. Which way the skis point is up to the player.
   */
  private overTheLip() {
    const { vel, pos, track } = this;
    const side = track.lip?.(pos.x, this.s) ?? 0;
    const outwards = vel.x * side;
    if (outwards < LIP.least) {
      return false;
    }
    const falls = vel.z * LIP.slope; // the pipe itself goes downhill
    vel.y = falls + Math.min(outwards, LIP.most);
    vel.x = -side * LIP.back;
    return true;
  }

  // --- on rails ---

  /** From the snow a rail is a low wall: the skis slide along it. */
  private keepBesideRails() {
    const { pos, vel, track } = this;
    for (const rail of track.rails) {
      if (this.s < rail.from.s || this.s > rail.to.s) {
        continue;
      }
      const { along, side } = rail.measure(pos.x, this.s);
      const room = rail.half + 0.22;
      if (Math.abs(side) >= room || pos.y > rail.top(along) - 0.1) {
        continue;
      }
      const out = Math.sign(side || 1);
      const free = rail.place(along, out * room);
      pos.x = free.x;
      pos.z = -free.s;
      const [rightX, rightZ] = [Math.cos(rail.yaw), Math.sin(rail.yaw)];
      const into = Math.min(0, (vel.x * rightX + vel.z * rightZ) * out);
      vel.x -= rightX * into * out;
      vel.z -= rightZ * into * out;
    }
  }

  /** Coming down on top of a rail: the skis stay on it. Returns true if there was one. */
  private meetRail(dt: number) {
    const { pos, vel, track } = this;
    for (const rail of track.rails) {
      if (this.s < rail.from.s - 1 || this.s > rail.to.s + 1) {
        continue;
      }
      const { along, side } = rail.measure(pos.x, this.s);
      if (along < 0 || along > rail.length - 0.3 || Math.abs(side) > rail.reach) {
        continue;
      }
      const top = rail.top(along);
      const [sin, cos] = [Math.sin(rail.yaw), Math.cos(rail.yaw)];
      const speed = vel.x * sin - vel.z * cos;
      const sinking = speed * rail.climb(along) - vel.y;
      const wasAbove = pos.y + sinking * dt >= top - BELOW;
      if (speed > 1 && sinking >= 0 && pos.y <= top + ABOVE && wasAbove) {
        this.getOnRail(rail, speed, sinking);
        return true;
      }
    }
    return false;
  }

  private getOnRail(rail: Rail, speed: number, impact: number) {
    const flipLeft = offBy(this.flip, FULL_TURN);
    if (Math.abs(flipLeft) > 0.95) {
      this.crash('Not quite round');
      return;
    }
    const { on } = this;
    if (this.spin || this.flip || this.airTime > 0.45) {
      on.land?.({ ...this.trick(), quality: Math.abs(flipLeft) < 0.6 ? 'clean' : 'sketchy', impact });
    }
    const spins = Math.round(Math.abs(this.spin) / HALF_TURN);
    this.sliding = new Slide(rail, this.pos.x, this.s, speed, spins);
    this.bodyYaw += this.spin;
    this.yaw = this.takeoffYaw + this.spin;
    this.pitchLeft = flipLeft;
    this.compress = clamp(impact / 9, 0.12, 0.8);
    this.across = 0;
    this.airTime = 0;
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0;
    on.clank?.(clamp(impact / 7, 0.2, 1));
  }

  /** Steering turns the skis on top of the rail; hold and let go to jump off it. */
  private slide(dt: number, input: Input, slide: Slide) {
    const { pos, vel, normal } = this;
    const { rail } = slide;
    const stays = slide.step(dt, input.steer, 4.4 + this.stats.pop * 0.25);
    this.yaw += slide.turning * dt;
    const climb = rail.climb(slide.along);
    const [sin, cos] = [Math.sin(rail.yaw), Math.cos(rail.yaw)];
    vel.set(sin, climb, -cos).multiplyScalar(slide.speed);
    normal.set(-sin * climb, 1, cos * climb).normalize();
    const { x, y, s } = rail.place(slide.along, slide.side);
    pos.set(x, y, -s);
    this.across += Math.abs(offBy(this.yaw - rail.yaw, HALF_TURN)) > ACROSS ? dt : 0;
    this.edge = damp(this.edge, 0, 8, dt);
    this.skid = damp(this.skid, 0, 8, dt);
    const pop = this.loadLegs(dt, input);
    if (pop || !stays) {
      this.leaveRail(slide, pop);
    }
  }

  private leaveRail(slide: Slide, pop: number) {
    const { rail, metres, turned, spinsOn, turning } = slide;
    this.sliding = null;
    this.vel.y += pop;
    if (slide.speed <= 0.7) {
      // too slow: step off to the side
      this.vel.x += Math.cos(rail.yaw) * 1.6;
      this.vel.z += Math.sin(rail.yaw) * 1.6;
    }
    this.takeOff(pop ? clamp(pop / 3, 0.2, 1) : 0);
    this.offRail = true;
    this.spinSpeed = turning;
    this.on.slide?.({
      kind: rail.kind,
      metres,
      spins: spinsOn + Math.round(Math.abs(turned) / HALF_TURN),
      sideways: this.across > 0.12,
    });
  }

  /** A gentle hand back towards the runs, long before the edge of the world. */
  private stayNearPiste(dt: number) {
    const tooFar = this.track.beside(this.pos.x, this.s);
    if (tooFar) {
      const side = Math.sign(tooFar);
      this.vel.x -= side * Math.min(Math.abs(tooFar) * 1.6, 26) * dt;
      this.yaw -= side * clamp(Math.abs(tooFar) * 0.05, 0, 1.2) * dt;
    }
    const tooHigh = LIMITS.top - this.s;
    if (tooHigh > 0) {
      this.vel.z -= Math.min(tooHigh * 4, 30) * dt;
    }
    const tooLow = this.s - BOTTOM;
    if (tooLow > 0) {
      this.vel.z += Math.min(tooLow * 4, 30) * dt;
    }
  }

  // --- in the air ---

  private takeOff(power = 0) {
    this.grounded = false;
    this.airTime = this.grabTime = 0;
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0;
    this.opening = 0;
    this.offRail = false;
    this.takeoffYaw = this.yaw;
    this.halfTurn = 0;
    this.wasLoading = false;
    this.charge = 0;
    this.on.takeoff?.(power);
  }

  private fly(dt: number, input: Input) {
    const { pos, vel, track } = this;
    this.airTime += dt;
    vel.y -= GRAVITY_IN_THE_AIR * dt;
    pos.addScaledVector(vel, dt);
    const snow = track.height(pos.x, this.s);
    const clear = pos.y - snow;
    // how fast the snow comes closer, and how long until we meet it
    const snowSoon = track.height(pos.x + vel.x * 0.1, this.s - vel.z * 0.1);
    const closing = vel.y - (snowSoon - snow) / 0.1;
    const timeLeft = clear / Math.max(0.5, -closing);

    this.opening = damp(this.opening, closing < 0 && timeLeft < 0.34 ? 1 : 0, 11, dt);
    const squareUp = clear < 40 && closing < 0 && timeLeft < 0.62;
    // let go and the spin stops where it is: the player decides which way to land
    const spin = input.steer * (5.6 + this.stats.pop * 0.35) * (1 - this.opening * 0.45);
    this.spinSpeed = damp(this.spinSpeed, spin, input.steer ? 5.5 : 4, dt);
    this.flipSpeed = this.somersault(input.flip * (6.2 + this.stats.pop * 0.25), squareUp, dt);
    this.spin += this.spinSpeed * dt + this.turnHalf(dt, input);
    this.flip += this.flipSpeed * dt;
    if (input.grab) {
      if (!this.grabTime) {
        this.grab = this.chooseGrab();
      }
      this.grabTime += dt;
    }
    this.edge = damp(this.edge, 0, 6, dt);
    this.skid = damp(this.skid, 0, 8, dt);
    this.stayNearPiste(dt);
    if (this.meetRail(dt)) {
      return;
    }
    if (clear <= 0) {
      this.touchDown(snow);
    }
  }

  private turnHalf(dt: number, { steer, flip }: Input) {
    if (steer || flip) {
      this.halfTurn = 0;
    }
    const turn = Math.min(this.halfTurn, HALF_TURN_SPEED * Math.min(1, this.airTime * 4) * dt);
    this.halfTurn -= turn;
    return turn;
  }

  /** Flipping speed: builds while held; let go, or get near the snow, and the skier gets their feet down on their own. */
  private somersault(wanted: number, squareUp: boolean, dt: number) {
    const { flip, flipSpeed } = this;
    if (wanted) {
      return damp(flipSpeed, wanted, 5.5, dt);
    }
    if (squareUp || Math.abs(flipSpeed) < 2.4) {
      const target = Math.round(flip / FULL_TURN) * FULL_TURN;
      return damp(flipSpeed, (target - flip) * 8, 9, dt);
    }
    return flipSpeed * Math.exp(-0.7 * dt);
  }

  private chooseGrab() {
    if (Math.abs(this.flipSpeed) > 1.5 || this.spinSpeed > 1) {
      return TAIL;
    }
    return this.spinSpeed < -1 ? MUTE : SAFETY;
  }

  private touchDown(snow: number) {
    this.pos.y = snow;
    this.track.normal(this.pos.x, this.s, this.normal);
    const impact = Math.max(0, -this.vel.dot(this.normal));
    const flipLeft = offBy(this.flip, FULL_TURN);
    const tilt = Math.abs(flipLeft);
    // how far the skis point away from where they are going, forwards or backwards
    const goes = Math.atan2(this.vel.x, -this.vel.z);
    const twist = Math.abs(offBy(this.takeoffYaw + this.spin - goes, HALF_TURN));
    this.vel.addScaledVector(this.normal, impact);
    // stepping down from a rail is nothing to fall over
    const lowest = this.offRail && this.spin < HALF_TURN / 2 ? 0.55 : 0.3;
    if (this.airTime > lowest && !this.isSafe) {
      if (tilt > 0.95) {
        return this.crash('Not quite round');
      }
      if (impact > 17) {
        return this.crash('Big hit');
      }
      if (twist > 1.12) {
        return this.crash('Caught an edge');
      }
    }
    const quality = tilt < 0.3 && twist < 0.32 ? 'perfect' : tilt < 0.6 && twist < 0.7 ? 'clean' : 'sketchy';
    const landing: Landing = { ...this.trick(), quality, impact };
    // the skis stay exactly as they landed, backwards too; land a flip a little short and the body rocks back upright
    this.bodyYaw += this.spin;
    this.yaw = this.takeoffYaw + this.spin;
    this.holdsLine = true;
    this.pitchLeft = flipLeft;
    if (quality === 'sketchy') {
      this.vel.multiplyScalar(0.8);
    }
    this.model.pose.wobble = quality === 'sketchy' ? 1.2 : 0;
    this.compress = clamp(impact / 11, 0, 1);
    this.grounded = true;
    this.airTime = 0;
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0;
    this.on.land?.(landing);
  }

  /** What has been done in the air until now. */
  private trick() {
    return {
      air: this.airTime,
      spins: Math.round(Math.abs(this.spin) / HALF_TURN),
      flips: Math.round(Math.abs(this.flip) / FULL_TURN),
      grab: this.grabTime,
      grabName: GRABS[this.grab],
    };
  }

  // --- falling ---

  /** Lets go of the body. `hit` is the thing that was in the way, if any. */
  crash(why: string, hit?: { x: number; z: number }) {
    if (this.crashed || this.safe > 0) {
      return;
    }
    this.crashed = 0.001;
    this.rising = 0;
    this.wasLoading = false;
    this.charge = 0;
    this.opening = this.cork = this.pitchLeft = 0;
    this.sliding = null;
    this.grounded = true;
    this.fall.start(hit);
    this.on.crash?.(why);
  }

  /** The body has come to rest: sit up, facing down the piste. */
  startRising() {
    this.rising = 0.001;
    this.relax();
    this.vel.set(0, 0, 0);
    this.yaw = clamp(Math.atan2(this.track.middle(this.pos.x, this.s + 22) - this.pos.x, 22), -0.7, 0.7);
    this.bodyYaw = this.yaw;
  }

  /** Back on the skis, rolling. */
  recover() {
    this.crashed = this.rising = 0;
    this.safe = 1.2;
    this.grounded = true;
    this.vel.set(Math.sin(this.yaw) * 5, -1, -Math.cos(this.yaw) * 5);
    this.on.up?.();
  }

  // --- what it looks like ---

  /** Turns the physics into a place and a pose for the body. */
  private place(dt: number, input: Input, snap = false) {
    this.turnBody(dt, input, snap);
    this.poseBody(dt, input);
    this.model.update(dt);
    this.fall.remember(dt);
  }

  private turnBody(dt: number, { brake }: Input, snap: boolean) {
    const side = (this.edge || brake ? Math.sign(this.edge || 1) : 0) * (this.isBackwards ? -1 : 1);
    this.slideSide = snap ? side : damp(this.slideSide, side, 7, dt);
    const { root, pose } = this.model;
    const air = !this.grounded && !this.sliding;
    const wantedUp = air ? UP.clone().lerp(this.normal, 0.35) : this.normal;
    this.up.lerp(wantedUp, snap ? 1 : 1 - Math.exp(-(air ? 2.2 : 14) * dt)).normalize();
    this.bodyYaw = snap ? this.yaw : damp(this.bodyYaw, this.yaw + (air ? 0 : this.skidYaw(brake)), 12, dt);
    root.quaternion.copy(facing(headingOn(this.up, this.bodyYaw), this.up));
    root.position.copy(this.pos);

    const flipping = Math.abs(this.flipSpeed) > 1.5;
    const wantedCork = this.spinning * (flipping ? 0.2 : 0.4) * this.turning;
    this.cork = damp(this.cork, wantedCork, air ? 4.5 : 12, dt);
    this.pitchLeft = damp(this.pitchLeft, 0, 7, dt);
    if (air) {
      // turn about the centre of mass, tipped off axis like a real spin
      const turn = new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 0, 1), -this.cork)
        .multiply(new THREE.Quaternion().setFromAxisAngle(UP, -this.spin))
        .multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, this.flip));
      const centre = new THREE.Vector3(0, lerp(0.98, 0.62, pose.crouch), 0);
      const shift = centre.clone().sub(centre.clone().applyQuaternion(turn));
      root.position.add(shift.applyQuaternion(root.quaternion));
      root.quaternion.multiply(turn);
    } else if (Math.abs(this.pitchLeft) > 0.01) {
      root.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, this.pitchLeft * 0.6));
    }
  }

  /** Spinning, -1 to 1. */
  private get spinning() {
    return clamp(this.spinSpeed / 5.5, -1, 1);
  }
  /** How much the body is still in the trick: 1 in the air, falling to 0 as it opens up to land. */
  private get turning() {
    return this.grounded || this.sliding ? 0 : 1 - this.opening;
  }
  /** Sliding skis point further round than the skier travels. */
  private skidYaw(brake: boolean) {
    return this.skid * (brake ? 0.95 : 0.28) * this.slideSide;
  }

  private poseBody(dt: number, input: Input) {
    const { model, speed, opening, turning, spinning, isBackwards } = this;
    // backwards, the other side of the body is on the inside of the turn
    const edge = isBackwards ? -this.edge : this.edge;
    const steer = isBackwards ? -input.steer : input.steer;
    const onRail = !!this.sliding;
    const air = !this.grounded && !onRail;
    const fast = clamp(speed / 16, 0, 1);
    // tuck at walking speed means: get going
    const skates = input.tuck && !input.brake && !air && !onRail && (this.climbs || speed < 5.2);
    const grab = air && input.grab && opening < 0.5 ? 1 : 0;
    const reach = air && input.flip && this.airTime < 0.17 ? 1 : 0;
    const flipping = air && Math.abs(this.flipSpeed) > 1.6;
    const ball = flipping && !reach && !grab ? turning : 0;
    const lean = air ? 0 : clamp(edge * lerp(0.15, 0.98, fast), -1.02, 1.02);
    // shoulders wind up against a spin
    const wound = !air && input.jump ? this.charge : 0;
    this.compress = damp(this.compress, 0, 4.5, dt);

    model.ease(
      {
        lean: lean * (1 - wound * 0.35),
        twist: air ? 0 : edge * 0.55 * (1 - wound) - steer * wound * 1.5 + this.skidYaw(input.brake) * 0.8,
        air: air ? 1 : 0,
        grab,
        tuck: input.tuck && !air && !onRail && !skates ? 1 : 0,
        climb: skates ? 1 : 0,
        brake: input.brake && !air && !onRail ? 1 : 0,
        speed,
        idle: speed < 1.5 && !air && !onRail ? 1 : 0,
      },
      9,
      dt,
    );
    model.ease(
      {
        reach,
        ball,
        wrap: air ? spinning * (grab ? 0.5 : 1) * turning : 0,
        land: air ? opening : 0,
        mute: this.grab === MUTE ? 1 : 0,
        tail: this.grab === TAIL ? 1 : 0,
      },
      12,
      dt,
    );

    let crouch = 0.27 + Math.abs(edge) * 0.2 * fast + this.charge * 0.55 + this.compress * 0.7;
    if (air) {
      const spinTuck = Math.abs(spinning) > 0.4 ? 0.2 * turning : 0.14;
      crouch += (grab ? 0.62 : ball ? 0.72 : reach ? -0.2 : spinTuck) - opening * 0.12;
    } else {
      crouch += (input.tuck && !skates ? 0.42 : 0) + (input.brake ? 0.22 : 0);
    }
    if (onRail) {
      crouch = 0.42 + this.charge * 0.4 + this.compress * 0.6;
    } else if (speed < 1.5) {
      crouch -= 0.17;
    }
    model.ease({ crouch: clamp(crouch, 0, 1), wobble: 0 }, 10, dt);
    model.ease({ push: !air && !onRail && speed < 5 && speed > 0.4 ? 1 : 0 }, 6, dt);
  }
}

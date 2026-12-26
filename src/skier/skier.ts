import * as THREE from 'three';
import { clamp, damp, lerp } from '../math';
import type { Slope } from '../world/track';
import { facing, headingOn } from './directions';
import { Fall } from './fall';
import { type Input, noInput } from './input';
import type { SkierModel } from './model';
import type { Solids } from './ragdoll';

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
export interface SkierEvents {
  takeoff?(): void;
  land?(landing: Landing): void;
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
const GRAVITY = 9.81;
/** a little more than real, so that jumps stay modest */
const GRAVITY_IN_THE_AIR = 10.4;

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
  /** 1 to 5, from the skis */
  stats = { speed: 3, turn: 3, pop: 3 };
  /** what a falling body can hit */
  solids?: Solids;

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
  /** opening up for the landing, 0 to 1 */
  private opening = 0;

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
  /** how far a spin tips off its axis */
  private cork = 0;
  /** rocking back upright after an uneven flip */
  private pitchLeft = 0;
  /** seconds left of pivoting round after landing backwards */
  private pivoting = 0;

  constructor(
    readonly model: SkierModel,
    public track: Slope,
    readonly on: SkierEvents = {},
  ) {
    this.fall = new Fall(this);
  }

  /** metres down the track */
  get s() {
    return -this.pos.z;
  }
  get speed() {
    return this.vel.length();
  }

  reset(s: number, x = this.track.centre(s)) {
    this.pos.set(x, this.track.height(x, s), -s);
    this.vel.set(0, 0, 0);
    this.yaw = Math.atan((this.track.centre(s + 6) - this.track.centre(s)) / 6);
    this.grounded = true;
    this.crashed = this.rising = this.safe = 0;
    this.airTime = this.grabTime = 0;
    this.pivoting = 0;
    this.relax();
    this.track.normal(x, s, this.normal);
    this.up.copy(this.normal);
    this.place(0.001, noInput(), true);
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
      clamp(speed / 3, 0.25, 1);
    this.yaw += this.edge * agility * dt * (brake ? 1.25 : 1);
    if (!steer) {
      // with hands off, skis drift back to the fall line
      const drift = Math.atan2(this.vel.x, -this.vel.z) * 0.4 - this.yaw * 0.6;
      this.yaw += clamp(drift, -1, 1) * 0.5 * dt;
    }
    this.yaw = clamp(this.yaw, -1.75, 1.75);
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
    const offPiste = Math.max(0, Math.abs(this.pos.x - track.centre(this.s)) - track.half(this.s) - 1);
    const deep = clamp(offPiste / 7, 0, 1);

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

    const drag = (tuck ? 0.0029 : 0.0056) * (1.18 - stats.speed * 0.06) + deep * 0.006;
    const friction = 0.3 + deep * 1.5 + (brake ? 8.5 : 0);
    ahead -= Math.sign(ahead) * Math.min(Math.abs(ahead), (friction + drag * ahead * ahead) * dt);
    if (speed < 4.5 && !brake) {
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
    if (pop) {
      this.vel.addScaledVector(UP, pop);
      pos.y = Math.max(pos.y, snow) + 0.03;
      this.takeOff();
    } else if (gap > (onKicker ? 0.12 : 0.3 + 0.004 * speed)) {
      this.takeOff();
    } else {
      this.compress = damp(this.compress, clamp((-gap / dt) * 0.02, 0, 0.5), 8, dt);
      pos.y = snow;
    }
  }

  /** A gentle hand back towards the run, long before the edge of the world. */
  private stayNearPiste(dt: number) {
    const side = this.pos.x - this.track.centre(this.s);
    const tooFar = Math.abs(side) - this.track.half(this.s) - 22;
    if (tooFar > 0) {
      this.vel.x -= Math.sign(side) * Math.min(tooFar * 1.6, 26) * dt;
      this.yaw -= Math.sign(side) * clamp(tooFar * 0.05, 0, 1.2) * dt;
    }
  }

  // --- in the air ---

  private takeOff() {
    this.grounded = false;
    this.airTime = this.grabTime = 0;
    this.spin = this.flip = this.spinSpeed = this.flipSpeed = 0;
    this.opening = 0;
    this.takeoffYaw = this.yaw;
    this.wasLoading = false;
    this.charge = 0;
    this.on.takeoff?.();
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
    this.spinSpeed = this.rotate(
      { angle: this.spin, speed: this.spinSpeed, step: HALF_TURN, fade: 0.9 },
      input.steer * (5.6 + this.stats.pop * 0.35) * (1 - this.opening * 0.45),
      squareUp,
      dt,
    );
    this.flipSpeed = this.rotate(
      { angle: this.flip, speed: this.flipSpeed, step: FULL_TURN, fade: 0.7 },
      input.flip * (6.2 + this.stats.pop * 0.25),
      squareUp,
      dt,
    );
    this.spin += this.spinSpeed * dt;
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
    if (clear <= 0) {
      this.touchDown(snow);
    }
  }

  /** Turning speed: builds while held; let go, or get near the snow, and the skier squares up on their own. */
  private rotate(
    now: { angle: number; speed: number; step: number; fade: number },
    wanted: number,
    squareUp: boolean,
    dt: number,
  ) {
    if (wanted) {
      return damp(now.speed, wanted, 5.5, dt);
    }
    if (squareUp || Math.abs(now.speed) < 2.4) {
      const target = Math.round(now.angle / now.step) * now.step;
      return damp(now.speed, (target - now.angle) * 8, 9, dt);
    }
    return now.speed * Math.exp(-now.fade * dt);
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
    const twist = Math.abs(offBy(this.spin, HALF_TURN));
    this.vel.addScaledVector(this.normal, impact);
    if (this.airTime > 0.3) {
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
    const landing: Landing = {
      air: this.airTime,
      spins: Math.round(Math.abs(this.spin) / HALF_TURN),
      flips: Math.round(Math.abs(this.flip) / FULL_TURN),
      grab: this.grabTime,
      grabName: GRABS[this.grab],
      quality,
      impact,
    };
    // land backwards and the skis pivot round; land a little short and the body rocks back upright
    this.bodyYaw += offBy(this.spin, FULL_TURN);
    this.pivoting = 0.55;
    this.pitchLeft = flipLeft;
    const direction = Math.atan2(this.vel.x, -this.vel.z);
    this.yaw = clamp(lerp(this.takeoffYaw, direction, 0.85), -1.5, 1.5);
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
    this.grounded = true;
    this.fall.start(hit);
    this.on.crash?.(why);
  }

  /** The body has come to rest: sit up, facing down the piste. */
  startRising() {
    this.rising = 0.001;
    this.relax();
    this.vel.set(0, 0, 0);
    this.yaw = clamp(Math.atan2(this.track.centre(this.s + 22) - this.pos.x, 22), -0.7, 0.7);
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
    const { root, pose } = this.model;
    const air = !this.grounded;
    const wantedUp = air ? UP.clone().lerp(this.normal, 0.35) : this.normal;
    this.up.lerp(wantedUp, snap ? 1 : 1 - Math.exp(-(air ? 2.2 : 14) * dt)).normalize();
    this.bodyYaw = snap
      ? this.yaw
      : damp(this.bodyYaw, this.yaw + (air ? 0 : this.skidYaw(brake)), this.pivoting > 0 ? 6.5 : 12, dt);
    this.pivoting -= dt;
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
    return this.grounded ? 0 : 1 - this.opening;
  }
  /** Sliding skis point further round than the skier travels. */
  private skidYaw(brake: boolean) {
    const side = this.edge || brake ? Math.sign(this.edge || 1) : 0;
    return this.skid * (brake ? 0.95 : 0.28) * side;
  }

  private poseBody(dt: number, input: Input) {
    const { model, edge, speed, opening, turning, spinning } = this;
    const air = !this.grounded;
    const fast = clamp(speed / 16, 0, 1);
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
        twist: air
          ? 0
          : edge * 0.55 * (1 - wound) - input.steer * wound * 1.5 + this.skidYaw(input.brake) * 0.8,
        air: air ? 1 : 0,
        grab,
        tuck: input.tuck && !air ? 1 : 0,
        brake: input.brake && !air ? 1 : 0,
        speed,
        idle: speed < 1.5 && !air ? 1 : 0,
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
      crouch += (input.tuck ? 0.42 : 0) + (input.brake ? 0.22 : 0);
    }
    if (speed < 1.5) {
      crouch -= 0.17;
    }
    model.ease({ crouch: clamp(crouch, 0, 1), wobble: 0 }, 10, dt);
    model.ease({ push: !air && speed < 5 && speed > 0.4 ? 1 : 0 }, 6, dt);
  }
}

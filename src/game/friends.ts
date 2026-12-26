import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from '../math';
import { headingOn } from '../skier/directions';
import type { Loadout } from '../skier/gear';
import { noInput } from '../skier/input';
import { SkierModel } from '../skier/model';
import { restPose } from '../skier/pose';
import { Skier } from '../skier/skier';
import { FLAT, type Mountain } from '../world/mountain';
import type { ChairPlace, Lift } from '../world/props/lift';
import { STEP, StepClock } from './clock';
import { onChair, SEAT_TO_SKIS } from './on-lift';
import type { SnowEffects } from './snow';

const OUTFITS: Loadout[] = [
  { skis: 2, jacket: 5, pants: 1, head: 3, lens: 1, mask: 1, gloves: 1, pack: 3 },
  { skis: 1, jacket: 4, pants: 2, head: 1, lens: 2, mask: 3, gloves: 0, pack: 1 },
  { skis: 3, jacket: 3, pants: 3, head: 4, lens: 3, mask: 0, gloves: 2, pack: 3 },
];

export type Action = 'flip' | 'pack' | 'rail' | 'spin' | 'lift' | 'village' | 'night' | 'party';

const LANES = [0, -3, 3];

/** The three friends in the menu. They take the same jumps and ride the same lift as the player. */
export class Friends {
  readonly skiers: Skier[];
  private clock = new StepClock();
  private chair = 0;
  private place: ChairPlace = { at: new THREE.Vector3(), yaw: 0, swing: 0 };
  private lip = 0;

  constructor(
    rider: GLTF,
    scene: THREE.Scene,
    private mountain: Mountain,
    private snow: SnowEffects,
  ) {
    this.skiers = OUTFITS.map((outfit) => {
      const skier = new Skier(new SkierModel(rider), FLAT, {
        land: ({ impact }) => snow.spray.burst(skier.pos, skier.vel, 90, 1.5 + impact * 0.24),
      });
      skier.model.wear(outfit);
      scene.add(skier.model.root);
      return skier;
    });
  }

  hide() {
    for (const skier of this.skiers) {
      skier.model.root.visible = false;
      skier.frozen = true;
    }
  }

  /** Line up the take. Run in straight so the lip and the landing are the same at any frame rate. */
  start(action: Action, lift: Lift) {
    this.hide();
    this.snow.trails.clear();
    this.clock = new StepClock();
    const { pistes, rails } = this.mountain;
    const drop = (i: number, s: number, x: number, speed: number, yaw = 0) => {
      const skier = this.skiers[i];
      skier.model.root.visible = true;
      skier.frozen = false;
      Object.assign(skier.model.pose, restPose());
      skier.reset(s, x);
      skier.yaw = yaw;
      skier.vel.copy(headingOn(skier.normal, yaw)).multiplyScalar(speed);
    };
    switch (action) {
      case 'flip':
      case 'spin': {
        const flip = action === 'flip';
        const jump = flip ? pistes[0].jumps[5] : pistes[2].jumps[3];
        this.lip = jump.s;
        drop(flip ? 0 : 2, jump.s - 19, jump.x, 24);
        break;
      }
      case 'rail': {
        const rail = rails[4];
        const { s, x } = rail.place(-14, 0);
        drop(1, s, x, 13, rail.yaw);
        break;
      }
      case 'pack':
        for (const [i, offset] of LANES.entries()) {
          const s = i === 0 ? 240 : 243 + i * 2;
          drop(i, s, pistes[1].centre(s) + offset, 19);
        }
        break;
      case 'night':
        drop(0, 430, pistes[0].centre(430), 21);
        break;
      case 'lift': {
        // Find an uphill chair over the open slope, wherever the cable is in its journey.
        let nearest = Infinity;
        for (let i = 0; i < lift.count; i++) {
          const left = lift.untilLeaving(i);
          const distance = Math.abs(lift.where(i, this.place).at.z + 350);
          if (left > 0 && left < lift.rideTime && distance < nearest) {
            this.chair = i;
            nearest = distance;
          }
        }
        for (const { model } of this.skiers) {
          model.root.visible = true;
          model.seat = SEAT_TO_SKIS;
          Object.assign(model.pose, restPose(), { sit: 1, idle: 1 });
        }
        break;
      }
    }
  }

  /** Returns the person to follow, or nobody for a view of the mountain. */
  update(action: Action, lift: Lift, dt: number, rate: number) {
    if (action === 'village' || action === 'party') {
      return;
    }
    if (action === 'lift') {
      const place = lift.where(this.chair, this.place);
      this.skiers.forEach(({ model, pos }, i) => {
        onChair(place, i, pos, model.root.quaternion);
        model.root.position.copy(pos);
        model.update(dt);
      });
      return this.skiers[1];
    }
    const lead = this.skiers.find((skier) => !skier.frozen);
    // Keep sampling at 120 Hz through slow motion, so the skis don't stutter on the way round.
    this.clock.run(dt, () => {
      this.skiers.forEach((skier, i) => {
        if (!skier.frozen) {
          skier.step(STEP * rate, this.steer(action, skier, i));
        }
      });
    });
    for (const skier of this.skiers) {
      if (!skier.frozen) {
        this.snow.plough(skier, this.mountain, dt * rate, skier === lead);
      }
    }
    return lead;
  }

  private steer(action: Action, skier: Skier, i: number) {
    const input = noInput();
    const { s, airTime, sliding } = skier;
    if (action === 'pack' || action === 'night') {
      const piste = this.mountain.pistes[action === 'pack' ? 1 : 0];
      const offset = LANES[i] + Math.sin((s - 235) / 11) * (action === 'pack' ? 4.5 : 8);
      const x = piste.centre(s + 12) + offset;
      input.steer = clamp((Math.atan2(x - skier.pos.x, 12) - skier.yaw) * 3, -1, 1);
    } else if (action === 'rail') {
      // Turn across the rail, then unwind for the snow.
      if (sliding) {
        input.steer = sliding.along > sliding.rail.length - 4.1 ? -1 : sliding.turned < 1.02 ? 1 : 0;
      }
    } else if (skier.grounded) {
      input.jump = s > this.lip - 12 && s < this.lip - 0.44;
      if (s > this.lip) {
        input.steer = action === 'flip' ? 0.76 : -0.76;
      }
    } else {
      input.flip = action === 'flip' && airTime < 0.78 ? 1 : 0;
      input.steer = action === 'spin' && airTime < 0.88 ? -1 : 0;
      input.grab = airTime > 0.22 && airTime < 1.12;
    }
    return input;
  }
}

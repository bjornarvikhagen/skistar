import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from '../math';
import type { Loadout } from '../skier/gear';
import { type Input, noInput } from '../skier/input';
import { SkierModel } from '../skier/model';
import { Skier } from '../skier/skier';
import { FLAT, type Track } from '../world/track';
import { STEP } from './clock';

const OUTFITS: Loadout[] = [
  { skis: 2, jacket: 5, pants: 1, head: 3, lens: 1, mask: 1, gloves: 1, pack: 3 },
  { skis: 1, jacket: 4, pants: 2, head: 1, lens: 2, mask: 3, gloves: 0, pack: 1 },
  { skis: 3, jacket: 3, pants: 3, head: 4, lens: 3, mask: 0, gloves: 2, pack: 3 },
];
/** The one who does grabs; the others spin. */
const GRABBER = 1;

/** The friends who ski by themselves behind the menu. */
export class Friends {
  readonly skiers: Skier[];

  constructor(rider: GLTF, scene: THREE.Scene) {
    this.skiers = OUTFITS.map((outfit) => {
      const skier = new Skier(new SkierModel(rider), FLAT);
      skier.model.wear(outfit);
      scene.add(skier.model.root);
      return skier;
    });
  }

  /** Drops them in near the top, one behind the other. */
  start() {
    this.skiers.forEach((skier, i) => {
      skier.model.root.visible = true;
      skier.frozen = false;
      skier.reset(150 + i * 17);
      skier.vel.set(0, -2, -13);
    });
  }

  hide() {
    for (const skier of this.skiers) {
      skier.model.root.visible = false;
      skier.frozen = true;
    }
  }

  /** Decides what everyone does this frame, and returns a function that moves them one physics step. */
  plan(track: Track) {
    const inputs = this.skiers.map((skier, i) => steer(skier, i, track));
    return () => {
      this.skiers.forEach((skier, i) => {
        skier.step(STEP, inputs[i]);
      });
    };
  }

  anyoneNearTheEnd(track: Track) {
    return this.skiers.some((skier) => skier.s > track.def.length - 130);
  }
}

function steer(skier: Skier, i: number, track: Track): Input {
  const input = noInput();
  const { s } = skier;
  if (skier.grounded) {
    // weave down the piste, everyone in their own rhythm
    const x = track.centre(s + 13) + Math.sin(s / (15 + i * 3) + i * 2.1) * track.half(s) * 0.55;
    input.steer = clamp((Math.atan2(x - skier.pos.x, 13) - skier.yaw) * 2.4, -1, 1);
    input.brake = skier.speed > 19;
  } else if (i === GRABBER) {
    input.grab = skier.airTime > 0.15 && skier.airTime < 0.8;
  } else if (skier.airTime < 0.9 && track.jumps.some((jump) => Math.abs(s - jump.s) < 24)) {
    input.steer = i ? -1 : 1;
  }
  input.jump = track.jumps.some(
    (jump) => s > jump.s - 9 && s < jump.s - 1 && Math.abs(skier.pos.x - jump.x) < jump.w / 2,
  );
  return input;
}

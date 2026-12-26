import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from '../math';
import type { Loadout } from '../skier/gear';
import { type Input, noInput } from '../skier/input';
import { SkierModel } from '../skier/model';
import { Skier } from '../skier/skier';
import { FLAT, type Mountain, type Piste } from '../world/mountain';
import { LENGTH } from '../world/pistes';
import { STEP } from './clock';

const OUTFITS: Loadout[] = [
  { skis: 2, jacket: 5, pants: 1, head: 3, lens: 1, mask: 1, gloves: 1, pack: 3 },
  { skis: 1, jacket: 4, pants: 2, head: 1, lens: 2, mask: 3, gloves: 0, pack: 1 },
  { skis: 3, jacket: 3, pants: 3, head: 4, lens: 3, mask: 0, gloves: 2, pack: 3 },
];
/** The one who does grabs; the others spin. */
const GRABBER = 1;
/** metres from the player where friends give up and join again closer by */
const LOST = 260;

/** The friends who ski by themselves: one on every run, behind the menu and while you play. */
export class Friends {
  readonly skiers: Skier[];

  constructor(
    rider: GLTF,
    scene: THREE.Scene,
    private mountain: Mountain,
  ) {
    this.skiers = OUTFITS.map((outfit) => {
      const skier = new Skier(new SkierModel(rider), FLAT);
      skier.model.wear(outfit);
      skier.coasting = true;
      scene.add(skier.model.root);
      return skier;
    });
  }

  private pisteOf(i: number) {
    return this.mountain.pistes[i % this.mountain.pistes.length];
  }

  private drop(i: number, s: number) {
    const skier = this.skiers[i];
    skier.model.root.visible = true;
    skier.frozen = false;
    skier.reset(s, this.pisteOf(i).centre(s));
    skier.vel.set(0, -2, -13);
  }

  /** Drops them in near the top of their runs. */
  start() {
    this.skiers.forEach((_, i) => {
      this.drop(i, 150 + i * 17);
    });
  }

  hide() {
    for (const skier of this.skiers) {
      skier.model.root.visible = false;
      skier.frozen = true;
    }
  }

  /** Decides what everyone does this frame, and returns a function that moves them one physics step. */
  plan() {
    const inputs = this.skiers.map((skier, i) => steer(skier, i, this.pisteOf(i)));
    return () => {
      this.skiers.forEach((skier, i) => {
        skier.step(STEP, inputs[i]);
      });
    };
  }

  /** Keeps them around the player: whoever is far off joins again further up, out of sight. */
  accompany(at: THREE.Vector3) {
    const s = -at.z;
    this.skiers.forEach((skier, i) => {
      const isLost = skier.frozen || Math.abs(skier.s - s) > LOST;
      const from = s - 150 - i * 30;
      if (isLost && from > 40 && from < LENGTH - 200) {
        this.drop(i, from);
      }
    });
  }

  isNearTheEnd(i: number) {
    return this.skiers[i].s > LENGTH - 130;
  }
}

function steer(skier: Skier, i: number, piste: Piste): Input {
  const input = noInput();
  const { s } = skier;
  if (s > LENGTH + 14 + i * 9) {
    input.brake = true;
    return input;
  }
  if (skier.grounded) {
    // weave down the piste, everyone in their own rhythm
    const x = piste.centre(s + 13) + Math.sin(s / (15 + i * 3) + i * 2.1) * piste.half(s) * 0.55;
    input.steer = clamp((Math.atan2(x - skier.pos.x, 13) - skier.yaw) * 2.4, -1, 1);
    input.brake = skier.speed > 19;
    input.tuck = skier.speed < 4;
  } else if (i === GRABBER) {
    input.grab = skier.airTime > 0.15 && skier.airTime < 0.8;
  } else if (skier.airTime < 0.9 && piste.jumps.some((jump) => Math.abs(s - jump.s) < 24)) {
    input.steer = i ? -1 : 1;
  }
  input.jump = piste.jumps.some(
    (jump) => s > jump.s - 9 && s < jump.s - 1 && Math.abs(skier.pos.x - jump.x) < jump.w / 2,
  );
  return input;
}

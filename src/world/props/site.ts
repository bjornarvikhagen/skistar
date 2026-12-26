import * as THREE from 'three';
import { patch, tex } from '../../gfx';
import type { Terrain } from '../terrain';
import type { Track } from '../track';

/** Red, yellow and blue: small, medium and big jumps, and the gates in turn. */
export const COLOURS = ['#f4553a', '#ffc22e', '#2f9fd6'];

/** Something hard to run into: an upright cylinder. */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** ski over it above this height */
  top: number;
  /** what to say when someone does run into it */
  hitBy: string;
}

/** The mountain as the builders in this folder see it: where to put things, and what to build them from. */
export class Site {
  readonly group = new THREE.Group();
  readonly obstacles: Obstacle[] = [];

  readonly wood = patch(
    new THREE.MeshStandardMaterial({
      map: tex('wood_col.jpg', { srgb: true }),
      normalMap: tex('wood_nrm.jpg'),
      roughness: 0.85,
      color: 0xd8b090,
    }),
  );
  readonly steel = patch(new THREE.MeshStandardMaterial({ color: 0x8d969e, roughness: 0.5, metalness: 0.7 }));
  readonly settledSnow = patch(new THREE.MeshStandardMaterial({ color: 0xe9eef4, roughness: 0.8 }), {
    fragHead: 'uniform sampler2D tS;',
    uniforms: { tS: { value: tex('snow_rough.jpg') } },
    frag: {
      '#include <normal_fragment_maps>': `{ vec3 n=texture2D(tS,vWPos.xz*.35+vWPos.y*.2).xyz*2.-1.; normal=normalize(normal+vec3(n.xy*.28,0.)); }`,
    },
  });

  constructor(
    readonly track: Track,
    private terrain: Terrain,
    private toSun: THREE.Vector3,
  ) {}

  /** Adds something that casts and receives shadows. */
  add(object: THREE.Object3D) {
    object.traverse((part) => {
      if ((part as THREE.Mesh).isMesh) {
        part.castShadow = part.receiveShadow = true;
      }
    });
    this.group.add(object);
  }

  /** The point on the snow at x, s, or `above` it. */
  spot(x: number, s: number, above = 0) {
    return new THREE.Vector3(x, this.track.ground(x, s) + above, -s);
  }

  /** Paints the soft shadow that is seen from far away. */
  shade(x: number, s: number, height: number, radius: number) {
    this.terrain.shade(x, s, height, radius, this.toSun);
  }

  /** The side of the piste with the better view: -1 left, 1 right. */
  get openSide() {
    const [left, right] = this.track.def.sides;
    return left < right ? -1 : 1;
  }
}

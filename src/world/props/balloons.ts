import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patch, U } from '../../gfx';
import { rng } from '../noise';
import type { Site } from './site';

const COUNT = 6;
/** two colours for the stripes, one for the band */
const PALETTES = [
  ['#f4553a', '#ffc22e', '#fff4e0'],
  ['#2f9fd6', '#fff4e0', '#ff8fa8'],
  ['#ffc22e', '#f4553a', '#16324f'],
  ['#ff8fa8', '#fff4e0', '#2aa889'],
];

/** Hot-air balloons, because it is that kind of day. */
export class Balloons {
  private balloons: { object: THREE.Object3D; y: number }[] = [];

  constructor(site: Site) {
    const { track } = site;
    const { length, seed } = track.def;
    const random = rng(seed + 3);
    const envelope = envelopeShape();
    const basketShape = new RoundedBoxGeometry(1.7, 1.2, 1.7, 3, 0.15);
    for (let i = 0; i < COUNT; i++) {
      const object = new THREE.Group().add(
        new THREE.Mesh(envelope, envelopeMaterial(PALETTES[i % PALETTES.length], i % 2 === 1)),
        new THREE.Mesh(basketShape, site.wood),
      );
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 4, 4), site.steel);
          rope.position.set(x * 0.75, 2.4, z * 0.75);
          object.add(rope);
        }
      }
      const s = 260 + (i / COUNT) * (length + 200) + random() * 80;
      const side = (i % 2 ? 1 : -1) * (45 + random() * 70);
      const y = track.ground(track.centre(s), s) + 38 + random() * 34;
      object.position.set(track.centre(Math.min(s, length)) + side, y, -s);
      object.scale.setScalar(1.05);
      site.group.add(object); // too far up for shadows
      this.balloons.push({ object, y });
    }
  }

  update(dt: number) {
    this.balloons.forEach(({ object, y }, i) => {
      object.position.y = y + Math.sin(U.uTime.value * 0.22 + i * 2) * 3;
      object.rotation.y += dt * 0.03;
    });
  }
}

/** Round at the top, narrowing to the mouth. */
function envelopeShape() {
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 30; i++) {
    const up = i / 30;
    const angle = up * Math.PI;
    const belly = 8.6 * Math.sin(angle * 0.5 + 0.12 * Math.sin(angle)) ** 1.35;
    const crown = up > 0.62 ? Math.sqrt(Math.max(0, 1 - ((up - 0.62) / 0.385) ** 2.2)) : 1;
    profile.push(new THREE.Vector2(i === 30 ? 0.01 : Math.max(1.1, belly * crown), 4 + up * 18));
  }
  return new THREE.LatheGeometry(profile, 96);
}

function envelopeMaterial([a, b, c]: string[], checkered: boolean) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.65, side: THREE.DoubleSide }), {
    uniforms: {
      a: { value: new THREE.Color(a) },
      b: { value: new THREE.Color(b) },
      c: { value: new THREE.Color(c) },
    },
    vertHead: 'varying vec2 vU;',
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>\n vU=uv; transformed.xz*=1.+.022*abs(sin(uv.x*75.4));`,
    },
    fragHead: 'varying vec2 vU; uniform vec3 a,b,c;',
    frag: {
      '#include <color_fragment>': `{ float k=floor(vU.x*24.); float z=vU.y*9.+${checkered ? '(mod(k,2.)<1.?1.:0.)' : 'abs(fract(vU.x*6.)-.5)*3.'}; vec3 q=mod(k,2.)<1.?a:b; if(abs(z-5.2)<.55) q=c; diffuseColor.rgb=q; }`,
      '#include <emissivemap_fragment>': `totalEmissiveRadiance+=diffuseColor.rgb*uSunCol*.045;`,
    },
  });
}

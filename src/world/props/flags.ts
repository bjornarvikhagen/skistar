import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../../gfx';
import type { Gate } from '../mountain';
import { COLOURS, type Site } from './site';

/** Cloth that waves in the wind and to the beat; `flutter` 0 to 1 makes it go wild. */
function flagMaterial(colour: string, flutter = { value: 0 }) {
  return patch(new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.7 }), {
    uniforms: { uHit: flutter },
    vertHead: 'uniform float uHit;',
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>
        { float k=uv.x; vec3 o=(modelMatrix*vec4(0.,0.,0.,1.)).xyz; float w=uTime*(6.+uHit*9.)+o.z*.7+k*5.+uv.y*1.3; transformed.z+=sin(w)*k*(.07+.18*uHit+.06*uBeat); transformed.y+=cos(w*.8)*k*.025; }`,
    },
    frag: {
      '#include <emissivemap_fragment>': `totalEmissiveRadiance+=diffuseColor.rgb*(.10+.35*uBeat*.4)*uSunCol*.12;`,
    },
  });
}

/** A small flag on a pole. */
export function addPennant(site: Site, x: number, s: number, height: number, colour: string) {
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, height + 0.4, 8),
    patch(new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.5 })),
  );
  pole.position.y = height / 2 - 0.2;
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.42, 14, 6).translate(0.31, 0, 0),
    flagMaterial(colour),
  );
  flag.position.y = height - 0.24;
  const pennant = new THREE.Group().add(pole, flag);
  pennant.position.copy(site.spot(x, s));
  pennant.rotation.y = 0.5;
  site.add(pennant);
}

/** Metres from the camera where gates are too small to see. */
const VISIBLE_DISTANCE = 420;

/** Pairs of flags to ski between. */
export class Gates {
  /** how wildly each gate's flags wave */
  private flutter = new Map<Gate, { value: number }>();
  private groups: THREE.Group[] = [];

  constructor(site: Site) {
    const pole = new THREE.CylinderGeometry(0.02, 0.024, 2.1, 10).translate(0, 0.95, 0);
    const panel = new THREE.PlaneGeometry(0.72, 0.55, 14, 8).translate(0.36, 1.5, 0);
    const paints = COLOURS.map((color) => patch(new THREE.MeshStandardMaterial({ color, roughness: 0.4 })));
    for (const gate of site.mountain.gates) {
      const flutter = { value: 0 };
      const middle = site.spot(gate.x, gate.s);
      const poles: THREE.BufferGeometry[] = [];
      const panels: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        // each side: two poles with a panel stretched between
        const at = site.spot(gate.x + (side * gate.gap) / 2, gate.s).sub(middle);
        poles.push(
          pole.clone().translate(at.x, at.y, at.z),
          pole.clone().translate(at.x + side * 0.72, at.y, at.z),
        );
        panels.push(panel.clone().scale(side, 1, 1).translate(at.x, at.y, at.z));
      }
      const both = new THREE.Group().add(
        new THREE.Mesh(mergeGeometries(poles), paints[gate.colour]),
        new THREE.Mesh(mergeGeometries(panels), flagMaterial(COLOURS[gate.colour], flutter)),
      );
      both.position.copy(middle);
      site.add(both);
      this.groups.push(both);
      this.flutter.set(gate, flutter);
    }
  }

  /** Someone went through: let the flags fly. */
  wave(gate: Gate) {
    this.flutter.get(gate)!.value = 1;
  }
  update(dt: number, cam: THREE.Vector3) {
    for (const flutter of this.flutter.values()) {
      flutter.value = Math.max(0, flutter.value - dt * 1.3);
    }
    for (const group of this.groups) {
      group.visible = Math.abs(group.position.z - cam.z) < VISIBLE_DISTANCE;
    }
  }
}

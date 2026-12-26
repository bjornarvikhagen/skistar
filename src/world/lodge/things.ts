import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { TILE } from './materials';
import { about, type Parts, type Placing, random, timber, turned } from './parts';

export const pickFrom = <T>(list: T[]) => list[Math.floor(random() * list.length)];

type Model =
  | 'Rockingchair_01'
  | 'Ukulele_01'
  | 'book_encyclopedia_set_01'
  | 'boombox'
  | 'brass_pot_01'
  | 'carrot_cake'
  | 'chess_set'
  | 'croissant'
  | 'dartboard'
  | 'food_apple_01'
  | 'hanging_industrial_lamp'
  | 'helmet'
  | 'jacket'
  | 'jug_01'
  | 'metal_jug'
  | 'mid_century_lounge_chair'
  | 'pot_enamel_01'
  | 'standing_chalkboard_01'
  | 'strawberry_chocolate_cake'
  | 'throw_pillows_01'
  | 'wicker_basket_01'
  | 'wine_barrel_01'
  | 'wooden_axe_02'
  | 'wooden_bucket_01'
  | 'wooden_lantern_01'
  | 'wooden_stool_02';

/** Small things to put in a room: the models from `things.glb`, and what is made here. */
export class Things {
  private models = new Map<string, THREE.BufferGeometry>();

  constructor(
    protected inside: Parts,
    gltf: GLTF,
  ) {
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        this.models.set(o.name, (o as THREE.Mesh).geometry);
      }
    });
  }

  put(model: Model, placing: Placing, parts = this.inside) {
    const material = model === 'jacket' ? 'cloth' : model === 'helmet' ? 'paint' : 'things';
    parts.add(material, this.models.get(model)!, placing);
  }

  /** A mug of cocoa, sometimes with cream. */
  mug(x: number, y: number, z: number, parts = this.inside) {
    const tint = pickFrom(['#b5352a', '#e9e2d2', '#2f5d57', '#d9962b', '#31465f', '#e9e2d2']);
    const turn = random() * 6.28;
    const cup = turned(
      [
        [0.001, 0],
        [0.036, 0],
        [0.041, 0.006],
        [0.042, 0.09],
        [0.0405, 0.093],
        [0.038, 0.09],
        [0.037, 0.02],
      ],
      16,
    );
    parts.add('paint', cup, { at: [x, y, z], tint });
    const ear = new THREE.TorusGeometry(0.026, 0.0058, 6, 12, Math.PI * 1.15).rotateZ(-Math.PI * 0.57);
    parts.add('paint', ear, {
      at: [x + Math.cos(turn) * 0.041, y + 0.048, z - Math.sin(turn) * 0.041],
      turn: [0, turn, 0],
      tint,
    });
    const cocoa = new THREE.CircleGeometry(0.038, 14).rotateX(-Math.PI / 2);
    parts.add('paint', cocoa, { at: [x, y + 0.076, z], tint: '#3c1c0e' });
    if (random() < 0.5) {
      const cream = new THREE.SphereGeometry(0.027, 10, 6, 0, 6.29, 0, 1.6);
      parts.add('cloth', cream, { at: [x, y + 0.075, z], scale: [1, 0.8, 1], tint: '#fff6e8' });
    }
  }

  plate(x: number, y: number, z: number, radius = 0.11) {
    const profile: [number, number][] = [
      [0.001, 0.004],
      [radius * 0.62, 0.004],
      [radius, 0.017],
      [radius * 0.99, 0.012],
      [radius * 0.6, 0],
    ];
    this.inside.add('paint', turned(profile, 24), { at: [x, y, z], tint: '#efe9dc' });
  }

  candle(x: number, y: number, z: number, height = about(0.12, 0.05), parts = this.inside) {
    const wax = turned([
      [0.026, 0],
      [0.026, height],
      [0.018, height - 0.006],
      [0.001, height - 0.008],
    ]);
    parts.add('cloth', wax, { at: [x, y, z], tint: '#f6e6c4' });
    const flame = new THREE.SphereGeometry(0.009, 8, 8);
    parts.add('glow', flame, {
      at: [x, y + height + 0.018, z],
      scale: [1, 2.3, 1],
      tint: '#ffa03c',
      strength: 9,
    });
  }

  bottle(x: number, y: number, z: number) {
    const [r, h] = [about(0.036, 0.006), about(0.28, 0.05)];
    const glass = turned(
      [
        [0.001, 0],
        [r, 0],
        [r, h * 0.6],
        [r * 0.8, h * 0.7],
        [0.013, h * 0.8],
        [0.013, h],
        [0.016, h],
        [0.016, h * 1.03],
        [0.001, h * 1.03],
      ],
      12,
    );
    const tint = pickFrom(['#16311c', '#3d1a0b', '#6b3208', '#10222b', '#7d5a1c', '#3f0f12', '#c7bfa8']);
    this.inside.add('paint', glass, { at: [x, y, z], tint });
    // a plain paper label
    if (random() < 0.7) {
      const label = new THREE.CylinderGeometry(r * 1.015, r * 1.015, h * 0.24, 12, 1, true);
      const paper = pickFrom(['#e7dcc0', '#d8c39a', '#b9462f', '#e7dcc0']);
      this.inside.add('cloth', label, { at: [x, y + h * 0.3, z], tint: paper });
    }
  }

  /** A sheepskin of about 0.65 by 0.95 m lying on y = 0, or bent over an edge by `bend`. */
  sheepskin(placing: Placing, bend?: (x: number, z: number) => [y: number, z: number], parts = this.inside) {
    const skin = new THREE.CircleGeometry(1, 40, 0, Math.PI * 2);
    const rings = new THREE.RingGeometry(0.001, 1, 40, 9);
    skin.dispose();
    const { position, uv } = rings.attributes;
    const seed = random() * 9;
    for (let i = 0; i < position.count; i++) {
      const [px, py] = [position.getX(i), position.getY(i)];
      const angle = Math.atan2(py, px);
      const r = Math.min(1, Math.hypot(px, py));
      // four stubby legs and a neck
      const outline =
        0.86 + 0.13 * Math.cos(4 * angle + 0.4 * Math.sin(angle)) + 0.03 * Math.sin(angle * 9 + seed);
      const x = Math.cos(angle) * r * outline * 0.36;
      const z = Math.sin(angle) * r * outline * 0.52;
      const thick = 0.035 * Math.sqrt(1 - r ** 6) + 0.006 * Math.sin(x * 40 + seed) * Math.cos(z * 37);
      const [y, along] = bend?.(x, z) ?? [0, z];
      position.setXYZ(i, x, y + thick + 0.004, along);
      uv.setXY(i, x / TILE.fur, z / TILE.fur);
    }
    rings.index!.array.reverse();
    rings.computeVertexNormals();
    parts.add('fur', rings, { tint: pickFrom(['#fffaf0', '#efe2cb', '#e6d2b4']), ...placing });
  }

  /** A pair of skis standing up, tips on top, leaning by `lean` to the side and `back` towards the wall. */
  skis(
    parts: Parts,
    at: THREE.Vector3,
    lean: number,
    back: number,
    tint: string,
    stripe: string,
    length = 1.72,
  ) {
    for (const side of [-1, 1]) {
      const [across, along] = [2, 24];
      const ski = new THREE.PlaneGeometry(1, 1, across, along);
      const { position } = ski.attributes;
      const shades = new Float32Array(position.count * 3);
      const [a, b] = [new THREE.Color(tint), new THREE.Color(stripe)];
      for (let i = 0; i < position.count; i++) {
        const t = position.getY(i) + 0.5;
        const waist = 0.044 + 0.014 * (2 * t - 1) ** 2;
        const tip = Math.sqrt(Math.max(0, Math.min(1, (1 - t) / 0.07)));
        const curl = Math.max(0, t - 0.86) ** 2 * 6;
        position.setXYZ(i, position.getX(i) * 2 * waist * tip, t * length, curl + 0.012);
        const isStripe = (t > 0.62 && t < 0.7) || (t > 0.18 && t < 0.24) || t > 0.93;
        (isStripe ? b : a).toArray(shades, i * 3);
      }
      ski.setAttribute('color', new THREE.BufferAttribute(shades, 3));
      ski.computeVertexNormals();
      const placing: Placing = { at: [at.x, at.y, at.z], turn: [back, Math.PI, lean] };
      const dx = side * 0.056;
      parts.add('paint', ski.clone().translate(dx, lean && !back ? -length / 2 : 0, 0), placing);
      parts.add('cloth', ski.translate(dx, lean && !back ? -length / 2 : 0, -0.016), {
        ...placing,
        tint: '#554b46',
      });
      const y = length * 0.44 - (lean && !back ? length / 2 : 0);
      for (const [dy, h] of [
        [0, 0.11],
        [0.3, 0.09],
      ]) {
        parts.add('paint', timber('beam', 0.06, h, 0.055, 0.015).translate(dx, y + dy, 0.045), {
          ...placing,
          tint: '#24262a',
        });
      }
    }
  }
}

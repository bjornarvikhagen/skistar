import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch } from '../../gfx';
import type { Lamps } from '../lamps';
import { snowBank } from '../lodge/building';
import type { LodgeMaterials } from '../lodge/materials';
import { about, Parts, rod, timber, turned, wrap } from '../lodge/parts';
import { LENGTH, PARK } from '../pistes';
import type { Site } from '../props/site';
import { Cabin, Cabins } from './cabins';
import { addCabin } from './houses';
import { type CabinPlan, STEPS } from './plan';
import { makeFlames, makeSmoke } from './smoke';

const UPHILL = Math.PI;
const WARM = '#ffae5c';
const PLACES_WITHOUT_TREES = 11;

/** The big spruce with lights, and the stalls of the market around it. */
export const TREE = { x: -46, s: LENGTH + 104, height: 14.5 };
const STALLS: [x: number, s: number, colour: string][] = [
  [-58, 114, '#c8452f'],
  [-46, 121, '#d99a2c'],
  [-34, 114, '#3f7f6a'],
];

/** A place that has to stay open, such as the ground around a house. */
interface Clearing {
  x: number;
  s: number;
  radius: number;
}

/** Everything where people live: the village, the huts on the mountain, and the lamps along the runs. */
export class Village {
  readonly clearings: Clearing[] = [];
  /** where the fires of the huts burn */
  readonly fires: THREE.Vector3[] = [];
  readonly cabins = new Cabins();
  private parts = new Parts();
  private smoke: THREE.Vector3[] = [];

  constructor(
    private site: Site,
    private materials: LodgeMaterials,
    private things: GLTF,
    private lamps: Lamps,
  ) {
    const { cabins } = site.mountain;
    for (const plan of cabins.filter(({ kind }) => kind !== 'hut')) {
      this.build(plan);
    }
    this.addSquare();
    this.addLanterns();
    this.finish();
    for (const plan of cabins.filter(({ kind }) => kind === 'hut')) {
      this.build(plan);
      // a fire in front
      const [ahead, right] = [plan.outer.z + 5, 2.6];
      const { x, z } = plan.out({ x: plan.door + right, y: 0, z: -ahead });
      this.addFire(x, -z);
      this.clearings.push({ x, s: -z, radius: 8 });
      this.finish();
    }
    this.addFloodlights();
    site.group.add(makeSmoke(this.smoke), makeFlames(this.fires), this.cabins.group);
  }

  /** One mesh for every material, for all that was added since the last time. */
  private finish() {
    const group = this.parts.build(this.materials, ['glow', 'rooms', 'ice']);
    this.site.group.add(group);
    this.parts = new Parts();
  }

  /** The next shapes are measured from here. */
  private moveTo(x: number, s: number, turn: number, above = 0) {
    this.parts.origin.makeRotationY(turn).setPosition(x, this.site.mountain.ground(x, s) + above, -s);
  }

  private build(plan: CabinPlan) {
    const { site, lamps } = this;
    const { x, s, turn, y, ground, outer } = plan;
    this.moveTo(x, s, turn, y - ground);
    const room = new Parts();
    room.origin.copy(this.parts.origin);
    this.smoke.push(addCabin(this.parts, room, plan));
    this.cabins.add(new Cabin(plan, room, this.materials, this.things));
    site.shade(x, s, 5, plan.width * 0.5);
    this.clearings.push({ x, s, radius: PLACES_WITHOUT_TREES });
    // light falls out of the windows and the lantern onto the snow
    const step = plan.out({ x: plan.door, y: 0, z: -outer.z - STEPS.landing - 1.6 });
    lamps.add(step.x, -step.z, 8, WARM, plan.awning ? 3.2 : 1.9);
    lamps.add(x, s, 9, WARM, 0.7);
  }

  // --- the square ---

  private addSquare() {
    const { parts, site, lamps } = this;
    this.addTree();
    STALLS.forEach(([x, metres, colour], i) => {
      const s = LENGTH + metres;
      const turn = Math.atan2(-(TREE.x - x), TREE.s - s);
      this.moveTo(x, s, turn);
      addStall(parts, colour, i);
      site.obstacles.push({ x, z: -s, r: 1.6, top: Infinity, hitBy: 'Straight into the waffles' });
      lamps.add(x - Math.sin(turn) * 1.6, s + Math.cos(turn) * 1.6, 7, WARM, 3);
    });
    this.addSnowman(-38, LENGTH + 98);
    // a fire to stand around
    this.addFire(-22, LENGTH + 104);
  }

  /** Lights wound round the big spruce, and a star. The tree itself is one of the forest. */
  private addTree() {
    const { parts, site, lamps } = this;
    const { x, s, height } = TREE;
    this.moveTo(x, s, 0);
    const lights = 230;
    for (let i = 0; i < lights; i++) {
      const up = i / lights;
      const reach = 2.7 * (1 - up) ** 0.9 + 0.2;
      const angle = up * Math.PI * 22;
      parts.add('glow', new THREE.IcosahedronGeometry(0.055, 0), {
        at: [Math.sin(angle) * reach, 1.5 + up * (height - 2.2) + about(0, 0.1), Math.cos(angle) * reach],
        tint: ['#ffc067', '#ff7a4a', '#ffd98a', '#ff9f5a'][i % 4],
        strength: 3,
      });
    }
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.2 : 0.48;
      const angle = (i / 10) * Math.PI * 2;
      star[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * r, Math.cos(angle) * r);
    }
    const shape = new THREE.ExtrudeGeometry(star, { depth: 0.1, bevelSize: 0.03, bevelThickness: 0.05 });
    parts.add('glow', shape, { at: [0, height - 0.35, -0.05], tint: '#ffcf6a', strength: 2.6 });
    site.obstacles.push({
      x,
      z: -s,
      r: 1.9,
      top: site.mountain.ground(x, s) + height,
      hitBy: 'Hugged the big tree',
    });
    site.shade(x, s, height, 3);
    lamps.add(x, s, 13, '#ffb765', 2.6);
    this.clearings.push({ x, s, radius: 9 });
  }

  private addSnowman(x: number, s: number) {
    const { parts, site } = this;
    this.moveTo(x, s, UPHILL + 0.4);
    const ball = (r: number, y: number) =>
      parts.add('settledSnow', new THREE.SphereGeometry(r, 22, 16), { at: [0, y, 0], scale: [1, 0.92, 1] });
    ball(0.56, 0.4);
    ball(0.4, 1.13);
    ball(0.27, 1.65);
    parts.add('paint', new THREE.ConeGeometry(0.04, 0.27, 8).rotateX(-Math.PI / 2), {
      at: [0, 1.65, -0.37],
      tint: '#e8782a',
    });
    for (const [cx, cy, cz] of [
      [-0.09, 1.73, -0.235],
      [0.09, 1.73, -0.235],
      [0, 1.3, -0.35],
      [0, 1.12, -0.385],
      [0, 0.94, -0.36],
    ]) {
      parts.add('paint', new THREE.SphereGeometry(0.03, 8, 6), { at: [cx, cy, cz], tint: '#17181b' });
    }
    for (const side of [-1, 1]) {
      const twig = rod(
        new THREE.Vector3(side * 0.34, 1.2, 0),
        new THREE.Vector3(side * 0.95, 1.55, -0.1),
        0.018,
      );
      parts.add('beam', twig);
    }
    parts.add('cloth', new THREE.TorusGeometry(0.25, 0.06, 8, 20).rotateX(Math.PI / 2), {
      at: [0, 1.43, 0],
      tint: '#c8452f',
    });
    parts.add(
      'cloth',
      turned(
        [
          [0, 0.28],
          [0.14, 0.24],
          [0.25, 0.05],
          [0.27, 0],
        ],
        16,
      ),
      { at: [0, 1.76, 0], tint: '#2f5d74' },
    );
    parts.add('cloth', new THREE.SphereGeometry(0.07, 10, 8), { at: [0, 2.08, 0], tint: '#f4ecdc' });
    site.obstacles.push({ x, z: -s, r: 0.6, top: Infinity, hitBy: 'Sorry, snowman' });
  }

  /** Logs burning in a ring of stones, with benches around. */
  private addFire(x: number, s: number) {
    const { parts, site, lamps } = this;
    this.moveTo(x, s, 0);
    for (let i = 0; i < 11; i++) {
      const angle = (i / 11) * Math.PI * 2;
      const stone = wrap(new THREE.DodecahedronGeometry(about(0.2, 0.04)), 2, 'x');
      parts.add('stone', stone, {
        at: [Math.sin(angle) * 0.72, 0.06, Math.cos(angle) * 0.72],
        turn: [i, i * 2, 0],
      });
    }
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const log = rod(
        new THREE.Vector3(Math.sin(angle) * 0.5, 0.05, Math.cos(angle) * 0.5),
        new THREE.Vector3(-Math.sin(angle) * 0.06, 0.55, -Math.cos(angle) * 0.06),
        0.065,
        8,
      );
      parts.add('beam', log, { tint: '#5a4636' });
    }
    parts.add('glow', new THREE.SphereGeometry(0.34, 12, 6), {
      at: [0, 0.05, 0],
      scale: [1, 0.35, 1],
      tint: '#ff5a1e',
      strength: 2.2,
    });
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + 0.4;
      const [bx, bz] = [Math.sin(angle) * 2.3, Math.cos(angle) * 2.3];
      const turn: [number, number, number] = [0, angle, 0];
      parts.add('wood', timber('wood', 1.7, 0.09, 0.4), { at: [bx, 0.46, bz], turn });
      for (const side of [-1, 1]) {
        const [cos, sin] = [Math.cos(angle) * 0.6 * side, -Math.sin(angle) * 0.6 * side];
        parts.add('beam', new THREE.CylinderGeometry(0.15, 0.16, 0.6, 10), {
          at: [bx + cos, 0.15, bz + sin],
        });
      }
    }
    const at = site.spot(x, s);
    this.fires.push(at);
    this.smoke.push(at.clone().setY(at.y + 0.9));
    site.obstacles.push({ x, z: -s, r: 0.95, top: at.y + 0.6, hitBy: 'That is a fire' });
    lamps.add(x, s, 11, '#ff8a3c', 5);
  }

  // --- lights ---

  /** Iron lanterns along the houses. */
  private addLanterns() {
    const { parts, site, lamps } = this;
    const spots: [number, number][] = [];
    for (let x = -64; x <= 44; x += 18) {
      spots.push([x, LENGTH + 131]);
    }
    spots.push(
      [-81, LENGTH + 90],
      [-79, LENGTH + 108],
      [-12, LENGTH + 88],
      [12, LENGTH + 100],
      [46, LENGTH + 98],
      [46, LENGTH + 72],
    );
    for (const [x, s] of spots) {
      this.moveTo(x, s, 0);
      parts.add('paint', new THREE.CylinderGeometry(0.045, 0.07, 3.1, 10), {
        at: [0, 1.4, 0],
        tint: '#1d2025',
      });
      parts.add('paint', new THREE.CylinderGeometry(0.13, 0.15, 0.25, 10), {
        at: [0, 0.1, 0],
        tint: '#1d2025',
      });
      parts.add('glow', new THREE.CylinderGeometry(0.13, 0.09, 0.32, 6), {
        at: [0, 3.14, 0],
        tint: '#ffb45e',
        strength: 2.6,
      });
      parts.add('paint', new THREE.ConeGeometry(0.24, 0.2, 6), { at: [0, 3.4, 0], tint: '#1d2025' });
      parts.add('settledSnow', snowBank(0.4, 0.17, 0.1), { at: [0, 3.42, 0] });
      site.obstacles.push({ x, z: -s, r: 0.22, top: Infinity, hitBy: 'Met a lantern' });
      lamps.add(x, s, 9, WARM, 3);
    }
  }

  /** Tall lamps along the runs, so that they can be skied at night. */
  private addFloodlights() {
    const { site, lamps } = this;
    const places: { x: number; s: number; way: number }[] = [];
    const { pistes, park } = site.mountain;
    const strips = [
      ...pistes.map((strip) => ({ strip, from: 46, to: LENGTH - 30, step: 62 })),
      { strip: park, from: PARK.from + 70, to: PARK.to - 60, step: 38 },
    ];
    for (const [i, { strip: piste, from, to, step }] of strips.entries()) {
      let side = i % 2 ? 1 : -1;
      for (let s = from; s < to; s += step) {
        side = -side;
        // somewhere at the edge that isn't on another run
        const x = piste.centre(s) + side * (piste.half(s) + 2.4);
        lamps.add(x - side * 9, s + 4, 29, '#ffe3bd', 1.75);
        if (site.mountain.edgeAt(x, s) > 1.2) {
          places.push({ x, s, way: side });
        }
      }
    }
    const pole = new THREE.CylinderGeometry(0.075, 0.12, 9, 8).translate(0, 4.2, 0);
    const head = new THREE.BoxGeometry(0.9, 0.12, 0.42).translate(-0.6, 8.65, 0);
    const bulb = new THREE.BoxGeometry(0.8, 0.03, 0.34).translate(-0.6, 8.57, 0);
    const poles = new THREE.InstancedMesh(pole, site.steel, places.length);
    const heads = new THREE.InstancedMesh(head, site.steel, places.length);
    const bulbs = new THREE.InstancedMesh(bulb, nightGlow(), places.length);
    places.forEach(({ x, s, way }, i) => {
      const at = new THREE.Matrix4().makeRotationY(way > 0 ? 0 : Math.PI).setPosition(site.spot(x, s));
      for (const mesh of [poles, heads, bulbs]) {
        mesh.setMatrixAt(i, at);
      }
      site.obstacles.push({ x, z: -s, r: 0.3, top: Infinity, hitBy: 'Met a floodlight' });
    });
    for (const mesh of [poles, heads, bulbs]) {
      mesh.frustumCulled = false;
      site.group.add(mesh);
    }
    poles.castShadow = true;
  }
}

/** Shines at night only. */
function nightGlow() {
  return patch(new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.4 }), {
    frag: { '#include <emissivemap_fragment>': 'totalEmissiveRadiance+=vec3(1.,.88,.68)*7.*uNight;' },
  });
}

/** A market stall: a counter with things for sale, under a striped roof with snow on it. */
function addStall(parts: Parts, colour: string, seed: number) {
  const [w, d] = [2.6, 1.7];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      parts.add('beam', timber('beam', 0.1, 2.9, 0.1), { at: [(x * w) / 2, 1.1, (z * d) / 2], tint: DARK });
    }
  }
  parts.add('planks', timber('planks', w, 0.98, 0.08), { at: [0, 0.45, -d / 2], tint: '#c89a72' });
  parts.add('wood', timber('wood', w + 0.24, 0.07, 0.62), { at: [0, 0.97, -d / 2 + 0.05] });
  parts.add('planks', timber('planks', w, 2.2, 0.06), { at: [0, 1.1, d / 2], tint: '#b98f6a' });
  for (const x of [-1, 1]) {
    parts.add('planks', timber('planks', 0.06, 1.1, d), { at: [(x * w) / 2, 0.5, 0], tint: '#b98f6a' });
  }
  const strips = 8;
  for (let i = 0; i < strips; i++) {
    const width = (w + 0.6) / strips;
    const tint = i % 2 ? '#f6ecdc' : colour;
    const x = -(w + 0.6) / 2 + (i + 0.5) * width;
    for (const side of [-1, 1]) {
      const strip = new THREE.PlaneGeometry(width, 1.35).rotateX(-Math.PI / 2);
      parts.add('cloth', strip, { at: [x, 2.75, side * 0.58], turn: [side * 0.46, 0, 0], tint });
    }
    const hem = new THREE.CircleGeometry(width / 2, 10, Math.PI, Math.PI);
    parts.add('cloth', hem, { at: [x, 2.46, -1.18], tint });
  }
  parts.add('settledSnow', snowBank(w + 0.5, 0.62, 0.2), { at: [0, 2.98, 0] });
  // what they sell
  const goods = ['#c8452f', '#e9b44c', '#7a4a2c', '#f0e2c8', '#3f7f6a'];
  for (let i = 0; i < 9; i++) {
    const x = -w / 2 + 0.25 + (i * (w - 0.4)) / 8;
    const tint = goods[(i + seed) % goods.length];
    if (seed % 2) {
      parts.add(
        'paint',
        turned(
          [
            [0.001, 0],
            [0.055, 0.01],
            [0.062, 0.11],
            [0.03, 0.15],
            [0.001, 0.15],
          ],
          12,
        ),
        {
          at: [x, 1.01, -d / 2 - 0.05 + (i % 2) * 0.16],
          tint,
        },
      );
    } else {
      const bun = new THREE.SphereGeometry(0.075, 10, 7);
      parts.add('cloth', bun, { at: [x, 1.05, -d / 2 - 0.05 + (i % 2) * 0.17], scale: [1, 0.65, 1], tint });
    }
  }
  for (let i = 0; i < 9; i++) {
    parts.add('glow', new THREE.SphereGeometry(0.04, 8, 6), {
      at: [-w / 2 + (i * w) / 8, 2.38 - 0.1 * Math.sin((i / 8) * Math.PI), -d / 2 - 0.16],
      tint: '#ffbe6a',
      strength: 3,
    });
  }
  parts.add('glow', new THREE.SphereGeometry(0.09, 10, 8), {
    at: [0, 2.2, 0.1],
    tint: '#ffb45e',
    strength: 2.6,
  });
}
const DARK = '#c9b29c';

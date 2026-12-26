import * as THREE from 'three';
import { patch } from '../../gfx';
import type { Lamps } from '../lamps';
import { snowBank } from '../lodge/building';
import type { LodgeMaterials } from '../lodge/materials';
import { about, Parts, rod, timber, turned, wrap } from '../lodge/parts';
import { LENGTH, PARK } from '../pistes';
import type { Site } from '../props/site';
import { addHouse, type House } from './houses';
import { makeFlames, makeSmoke } from './smoke';

const UPHILL = Math.PI;
const TO_THE_RIGHT = -Math.PI / 2;
const TO_THE_LEFT = Math.PI / 2;
/** boards and shutters that go together */
const RED = ['#b4584a', '#e8dcc6'];
const HONEY = ['#ffe0b0', '#7d9a86'];
const BROWN = ['#a5795a', '#c9573c'];
const PALE = ['#e9e0d0', '#54748c'];
const GREEN = ['#93a68c', '#e9dcc0'];
const TAR = ['#6d5848', '#d9a441'];

const WARM = '#ffae5c';
const PLACES_WITHOUT_TREES = 11;

type Row = [
  x: number,
  s: number,
  turn: number,
  w: number,
  d: number,
  walls: number,
  colours: string[],
  more?: Partial<House>,
];
/** The houses of the village; `s` is metres past the finish. */
const HOUSES: Row[] = [
  // along the square, with their backs to the valley
  [-84, 140, UPHILL + 0.5, 7.4, 8.4, 4.7, HONEY, { tall: true }],
  [-67, 145, UPHILL + 0.25, 6.2, 7, 2.7, RED],
  [-50, 146, UPHILL + 0.1, 8.6, 9.4, 4.8, BROWN, { tall: true }],
  [-30, 147, UPHILL, 6.8, 11.5, 4.4, PALE, { tower: true }],
  [-12, 146, UPHILL, 8, 8.4, 4.7, RED, { tall: true, shop: '#c8452f' }],
  [6, 147, UPHILL - 0.05, 7.2, 8, 2.9, GREEN, { shop: '#3f7f6a' }],
  [23, 146, UPHILL - 0.1, 8.4, 9, 4.8, HONEY, { tall: true, shop: '#d99a2c' }],
  [42, 147, UPHILL - 0.1, 6.4, 7.4, 2.8, TAR],
  [60, 146, UPHILL - 0.15, 8.2, 9, 4.7, BROWN, { tall: true }],
  [80, 143, UPHILL - 0.3, 6.8, 8, 2.9, RED],
  // the left side
  [-90, 118, TO_THE_RIGHT - 0.25, 7.8, 8.4, 4.7, TAR, { tall: true }],
  [-93, 98, TO_THE_RIGHT - 0.1, 6.2, 7, 2.7, GREEN],
  [-94, 78, TO_THE_RIGHT, 7.6, 8.4, 4.7, RED, { tall: true }],
  [-95, 57, TO_THE_RIGHT + 0.1, 6.4, 7.4, 2.8, HONEY],
  // the right side
  [108, 128, TO_THE_LEFT + 0.35, 8, 8.8, 4.7, PALE, { tall: true }],
  [114, 106, TO_THE_LEFT + 0.1, 6.4, 7.4, 2.8, BROWN],
  [115, 85, TO_THE_LEFT, 7.8, 8.6, 4.8, HONEY, { tall: true }],
  [114, 62, TO_THE_LEFT - 0.1, 6.2, 7, 2.7, RED],
  // a second row, higher up the slopes on both sides
  [-116, 124, TO_THE_RIGHT - 0.2, 8, 8.6, 4.8, HONEY, { tall: true }],
  [-119, 98, TO_THE_RIGHT, 7.6, 8.4, 4.7, BROWN, { tall: true }],
  [-118, 70, TO_THE_RIGHT + 0.1, 7.8, 8.4, 4.7, PALE, { tall: true }],
  [-117, 42, TO_THE_RIGHT + 0.2, 6.4, 7.2, 2.8, TAR],
  [138, 118, TO_THE_LEFT + 0.2, 7.8, 8.6, 4.8, RED, { tall: true }],
  [140, 92, TO_THE_LEFT, 8, 8.6, 4.7, TAR, { tall: true }],
  [139, 66, TO_THE_LEFT - 0.1, 6.4, 7.4, 2.8, GREEN],
  [136, 40, TO_THE_LEFT - 0.2, 7.6, 8.2, 4.7, BROWN, { tall: true }],
];
/** Huts beside the runs with a fire in front: which run, metres down, and which side. */
export const HUTS: [piste: number, s: number, side: -1 | 1][] = [
  [0, 690, -1],
  [1, 1385, 1],
  [2, 980, 1],
];
/** The big spruce with lights, and the stalls of the market around it. */
export const TREE = { x: -46, s: LENGTH + 104, height: 14.5 };
const STALLS: [x: number, s: number, colour: string][] = [
  [-60, 112, '#c8452f'],
  [-55, 119, '#3f7f6a'],
  [-46, 121, '#d99a2c'],
  [-37, 119, '#54748c'],
  [-32, 112, '#c8452f'],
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
  private parts = new Parts();
  private smoke: THREE.Vector3[] = [];

  constructor(
    private site: Site,
    materials: LodgeMaterials,
    private lamps: Lamps,
  ) {
    for (const [x, s, turn, width, depth, walls, [paint, shutters], more] of HOUSES) {
      this.build({ x, s: LENGTH + s, turn, width, depth, walls, paint, shutters, ...more });
    }
    this.addSquare();
    this.addLanterns();
    this.finish(materials);
    for (const [piste, s, side] of HUTS) {
      this.addHut(piste, s, side);
      this.finish(materials);
    }
    this.addFloodlights();
    site.group.add(makeSmoke(this.smoke), makeFlames(this.fires));
  }

  /** One mesh for every material, for all that was added since the last time. */
  private finish(materials: LodgeMaterials) {
    const group = this.parts.build(materials, ['glow', 'rooms', 'ice']);
    this.site.group.add(group);
    this.parts = new Parts();
  }

  /** The next shapes are measured from here. */
  private moveTo(x: number, s: number, turn: number, above = 0) {
    this.parts.origin.makeRotationY(turn).setPosition(x, this.site.mountain.ground(x, s) + above, -s);
  }

  private build(house: House) {
    const { site, lamps } = this;
    const { x, s, turn, width, depth, tall } = house;
    this.moveTo(x, s, turn, 0.42);
    const chimney = addHouse(this.parts, house);
    if (chimney) {
      this.smoke.push(chimney);
    }
    site.shade(x, s, tall ? 7 : 5, width * 0.5);
    this.clearings.push({ x, s, radius: PLACES_WITHOUT_TREES });
    // a wall of posts that nobody gets through
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const post = 1.35;
    const [nx, nz] = [Math.ceil(width / 1.9), Math.ceil(depth / 1.9)];
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j <= nz; j++) {
        if (i % nx && j % nz) {
          continue;
        }
        const dx = (i / nx - 0.5) * (width - post * 1.5);
        const dz = (j / nz - 0.5) * (depth - post * 1.5);
        site.obstacles.push({
          x: x + dx * cos + dz * sin,
          z: -s - dx * sin + dz * cos,
          r: post,
          top: Infinity,
          hitBy: 'Knocked on the door',
        });
      }
    }
    // light falls out of the windows and the lantern onto the snow
    const ahead = depth / 2 + 2.6;
    lamps.add(x - sin * ahead, s + cos * ahead, 8, WARM, house.shop ? 3.2 : 1.9);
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
    for (let x = -76; x <= 88; x += 13.5) {
      spots.push([x, LENGTH + 131]);
    }
    for (let s = 44; s <= 118; s += 14.5) {
      spots.push([-81, LENGTH + s], [101, LENGTH + s]);
    }
    spots.push([-12, LENGTH + 88], [12, LENGTH + 100], [46, LENGTH + 98], [46, LENGTH + 72]);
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

  // --- on the mountain ---

  /** A small cabin beside a run, with a fire in front. */
  private addHut(index: number, s: number, side: -1 | 1) {
    const { site } = this;
    const piste = site.mountain.pistes[index];
    const x = piste.centre(s) + side * (piste.half(s) + 11);
    const [paint, shutters] = [TAR, RED, HONEY][index];
    const turn = side > 0 ? TO_THE_LEFT : TO_THE_RIGHT;
    this.build({ x, s, turn, width: 5.6, depth: 6, walls: 2.6, paint, shutters });
    this.addFire(x - side * 6.4, s + 3.5);
    this.clearings.push({ x: x - side * 6, s, radius: 8 });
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

import * as THREE from 'three';
import { patch, U } from '../../gfx';
import { NIGHT_LIGHTS } from '../../lamplight';
import type { Lamps } from '../lamps';
import { snowBank } from '../lodge/building';
import type { LodgeMaterials } from '../lodge/materials';
import { Parts, rod, timber, turned, wrap } from '../lodge/parts';
import type { Site } from '../props/site';
import { box, leave, sightPast } from '../solids';
import { addChalet } from './chalet';
import { DECK, ENTRANCE, PARTY, WINGS } from './plan';

const WALLS = [
  box(-3, 7.6, 18, 6, -1, 9),
  box(-3, 6.85, 18.55, 7.55, 3.15, 4.65),
  box(0, 0.32, 1.7, 1.27, -1, 1.36),
  box(-2.45, 0.24, 0.75, 1.55, -1, 0.36),
  box(2.45, 0.24, 0.75, 1.55, -1, 0.36),
  box(-11.85, -6.4, 1.2, 3.32, -1, 3.15),
  ...ENTRANCE.map(({ x0, x1, z }) => box((x0 + x1) / 2, z - 0.24, (x1 - x0) / 2, 0.55, -1, 1.95)),
  ...WINGS.map(({ left, right, front }) => ({
    x0: left,
    x1: right,
    z0: front,
    z1: 1.6,
    y0: -1,
    y1: DECK + 1.25,
  })),
];

/** metres from the middle of the stage to the middle of the dance floor, uphill */
const FLOOR = 7;
/** the height of the stage, and of the table the decks stand on */
export const STAGE = 0.36;
const TABLE = STAGE + 0.96;
const BLACK = '#1b1d21';
const COLOURS = ['#ff5a36', '#ffb52e', '#ff4f9a', '#4c7dff', '#28d0c0'];

/** The stage, the bar and everything around the dance floor. */
export class Stage {
  /** the middle of the dance floor */
  readonly floor: THREE.Vector3;
  readonly origin = new THREE.Matrix4();
  private inverse = new THREE.Matrix4();
  private local = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private beams: THREE.Mesh;
  private colour = new THREE.Color();
  private next = new THREE.Color();
  private beats = 0;

  constructor(
    private site: Site,
    materials: LodgeMaterials,
    lamps: Lamps,
  ) {
    const { x, s, turn } = PARTY;
    const parts = new Parts();
    this.origin.makeRotationY(turn).setPosition(site.spot(x, s));
    this.inverse.copy(this.origin).invert();
    parts.origin.copy(this.origin);
    addChalet(parts, site.group);
    this.floor = this.place(0, -FLOOR);
    addPlatform(parts);
    addBooth(parts);
    for (const side of [-1, 1]) {
      addSpeakers(parts, side * 3.7);
      this.block(side * 3.7, 0.2, 0.8);
    }
    addStringLights(parts);
    this.addBar(parts);
    addSnowCannon(parts, 16.8, 0.2);
    this.block(16.8, 0.2, 0.8);
    for (const side of [-1, 1]) {
      for (const z of [-2, -13]) {
        this.block(side * 8.4, z, 0.13);
      }
      this.block(side * 8, -0.22, 0.25);
      this.block(side * 4, -0.22, 0.2);
    }
    this.block(-12, -0.22, 0.25);
    for (const [bx, bz] of [
      [-7, -4],
      [7.2, -5.5],
      [-7.6, -9],
      [6.6, -10.5],
    ]) {
      addBarrel(parts, bx, bz);
      this.block(bx, bz, 0.4);
    }
    const chairs: [number, number, number][] = [
      [9.6, -2.5, 0.9],
      [10.2, -4.6, 1.1],
      [10.4, -6.9, 1.3],
      [10, -9.2, 1.5],
    ];
    chairs.forEach(([cx, cz, facing], i) => {
      addDeckChair(parts, cx, cz, facing, COLOURS[i % COLOURS.length]);
      this.block(cx, cz, 0.6);
    });
    parts.origin.multiply(new THREE.Matrix4().makeTranslation(0, DECK, 0));
    addParasol(parts, 13.3, -3.5, '#ba3822');
    addParasol(parts, 13.3, -7.4, '#ba3822');
    addParasol(parts, -18, -3.8, '#ba3822');
    addParasol(parts, -18, -8, '#ba3822');
    parts.origin.copy(this.origin);
    site.group.add(parts.build(materials, ['glow', 'rooms']));
    this.addLettering();
    for (const bx of [-17, -8, 0, 8, 13]) {
      const at = this.place(bx, 0);
      lamps.add(at.x, -at.z, 12, '#ffab69', 2);
      site.shade(at.x, -at.z, 7, 5);
    }
    for (const side of [-1, 1]) {
      const at = this.place(side * 7, -14);
      lamps.add(at.x, -at.z, 7, '#ffaf55', 2.2);
    }
    lamps.add(this.floor.x, -this.floor.z, 17, '#ffae66', 2.6);
    lamps.add(x, s, 9, '#ffc58a', 2.5);
    const { uParty } = NIGHT_LIGHTS;
    uParty.value.set(this.floor.x, this.floor.y, this.floor.z, 24);
    this.beams = makeBeams();
    this.beams.position.copy(site.spot(x, s));
    this.beams.rotation.y = turn;
    site.group.add(this.beams);
  }

  /** Metres across the stage, back from the DJ, and up from the terrace. */
  place(right: number, back: number, above = 0) {
    return new THREE.Vector3(right, above, back).applyMatrix4(this.origin);
  }

  keepOut(p: THREE.Vector3, radius: number) {
    if (Math.abs(p.z + PARTY.s) > 32 || Math.abs(p.x - PARTY.x) > 32) {
      return false;
    }
    this.local.copy(p).applyMatrix4(this.inverse);
    if (!leave(WALLS, this.local, radius)) {
      return false;
    }
    p.copy(this.local).applyMatrix4(this.origin);
    return true;
  }

  sightLine(from: THREE.Vector3, to: THREE.Vector3) {
    if (Math.abs(from.z + PARTY.s) > 36) {
      return 1;
    }
    return sightPast(
      WALLS,
      this.local.copy(from).applyMatrix4(this.inverse),
      this.eye.copy(to).applyMatrix4(this.inverse),
    );
  }

  private block(right: number, back: number, r: number) {
    const { x, z } = this.place(right, back);
    this.site.obstacles.push({ x, z, r, top: Infinity, hitBy: 'Crashed the party' });
  }

  /** A long counter with taps and glasses, under a roof of its own. */
  private addBar(parts: Parts) {
    const [bx, bz] = [-11.4, -6.4];
    const at = (dx: number, y: number, dz: number): [number, number, number] => [bx + dz, y, bz + dx];
    const long: [number, number, number] = [0, Math.PI / 2, 0];
    parts.add('planks', timber('planks', 6.4, 1.05, 0.12), {
      at: at(0, 0.5, 0.4),
      turn: long,
      tint: '#d8a87c',
    });
    parts.add('wood', timber('wood', 6.8, 0.08, 0.75), { at: at(0, 1.08, 0.35), turn: long });
    parts.add('planks', timber('planks', 6.4, 2.5, 0.1), {
      at: at(0, 1.2, -1.5),
      turn: long,
      tint: '#b98f6a',
    });
    for (const end of [-3.2, 3.2]) {
      for (const dz of [0.55, -1.5]) {
        parts.add('beam', timber('beam', 0.14, 3, 0.14), { at: at(end, 1.4, dz), tint: '#c9b29c' });
      }
    }
    const roof = wrap(new THREE.BoxGeometry(7.2, 0.1, 3), 1.7, 'x');
    parts.add('planks', roof, { at: at(0, 2.86, -0.35), turn: [0.12, Math.PI / 2, 0] });
    parts.add('settledSnow', snowBank(7.1, 1.4, 0.38), {
      at: at(0, 2.9, -0.35),
      turn: [0.12, Math.PI / 2, 0],
    });
    // bottles on a shelf, glasses on the counter
    parts.add('wood', timber('wood', 5.6, 0.05, 0.24), { at: at(0, 1.62, -1.32), turn: long });
    const bottle: [number, number][] = [
      [0.001, 0],
      [0.045, 0.005],
      [0.045, 0.2],
      [0.016, 0.27],
      [0.016, 0.34],
      [0.001, 0.34],
    ];
    for (let i = 0; i < 26; i++) {
      const tint = ['#7a3b1e', '#2f6b4a', '#d99a2c', '#c9d6da', '#8c2f3a'][i % 5];
      parts.add('paint', turned(bottle, 10), { at: at(-2.6 + i * 0.21, 1.65, -1.32), tint });
    }
    for (let i = 0; i < 9; i++) {
      const glass = turned(
        [
          [0.001, 0],
          [0.035, 0.005],
          [0.042, 0.13],
          [0.036, 0.13],
          [0.03, 0.02],
          [0.001, 0.02],
        ],
        10,
      );
      parts.add('paint', glass, {
        at: at(-2.7 + i * 0.66, 1.12, 0.45 + (i % 3) * 0.08),
        tint: i % 2 ? '#f2b84a' : '#efe6d6',
      });
    }
    for (let i = 0; i < 14; i++) {
      parts.add('glow', new THREE.SphereGeometry(0.05, 8, 6), {
        at: at(-3.2 + (i * 6.4) / 13, 2.62, 1.02),
        tint: COLOURS[i % COLOURS.length],
        strength: 2.2,
      });
    }
  }

  /** The name of the party on the front of the booth, shining a little more on every beat. */
  private addLettering() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = '900 190px "Anybody Variable", sans-serif';
    pen.fillText('AFTERSKI', 512, 138, 980);
    const map = new THREE.CanvasTexture(canvas);
    map.anisotropy = 8;
    const letters = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 0.675),
      patch(
        new THREE.MeshStandardMaterial({ color: 0x000000, alphaMap: map, transparent: true, roughness: 0.6 }),
        {
          frag: {
            '#include <emissivemap_fragment>':
              'totalEmissiveRadiance+=mix(vec3(1.,.30,.16),vec3(1.,.66,.22),smoothstep(-1.3,1.3,sin(vWPos.x*2.2+uTime*.8)))*(1.5+2.2*uBeat);',
          },
        },
      ),
    );
    // on the side of the crowd
    letters.rotation.y = PARTY.turn - Math.PI;
    letters.position.copy(this.place(0, -0.96, STAGE + 0.5));
    this.site.group.add(letters);
  }

  /** `beat` jumps to 1 on every beat of the party's song. */
  update(dt: number, beat: number) {
    this.beats += dt * 0.5;
    const { uPartyCol } = NIGHT_LIGHTS;
    const at = this.beats % COLOURS.length;
    this.colour
      .set(COLOURS[Math.floor(at)])
      .lerp(this.next.set(COLOURS[Math.ceil(at) % COLOURS.length]), at % 1);
    uPartyCol.value.copy(this.colour).multiplyScalar(2.2 + 5 * beat);
    this.beams.visible = U.uNight.value > 0.05;
  }
}

function addPlatform(parts: Parts) {
  for (let i = 0; i < 12; i++) {
    const board = timber('wood', 6.4, 0.07, 0.25, 0.01);
    parts.add('wood', board, { at: [0, STAGE - 0.035, -1.2 + i * 0.262] });
  }
  parts.add('planks', timber('planks', 6.3, 1.2, 3.1), { at: [0, STAGE - 0.68, 0.24], tint: '#c89a72' });
  // The lamps hang under the front edge of the gallery.
  for (const x of LAMPS) {
    parts.add('paint', new THREE.CylinderGeometry(0.11, 0.14, 0.3, 14), {
      at: [x, 3, -0.56],
      turn: [0.7, 0, 0],
      tint: BLACK,
    });
  }
}
const LAMPS = [-2.2, -1.1, 0, 1.1, 2.2];

/** The table with two pairs of decks and a mixer between them. */
function addBooth(parts: Parts) {
  parts.add('planks', timber('planks', 3.3, 0.94, 0.08), { at: [0, STAGE + 0.47, -0.9], tint: '#6b5140' });
  parts.add('wood', timber('wood', 3.4, 0.05, 0.9), { at: [0, TABLE - 0.025, -0.48] });
  for (const side of [-1, 1]) {
    parts.add('planks', timber('planks', 0.08, 0.94, 0.8), {
      at: [side * 1.62, STAGE + 0.47, -0.5],
      tint: '#6b5140',
    });
  }
  for (const x of [-1.12, -0.6, 0.6, 1.12]) {
    addDeck(parts, x);
  }
  // the mixer
  parts.add('paint', new THREE.BoxGeometry(0.5, 0.1, 0.5), { at: [0, TABLE + 0.05, -0.45], tint: BLACK });
  for (let column = 0; column < 4; column++) {
    const x = -0.17 + column * 0.113;
    for (let row = 0; row < 4; row++) {
      parts.add('paint', new THREE.CylinderGeometry(0.014, 0.016, 0.03, 8), {
        at: [x, TABLE + 0.115, -0.62 + row * 0.07],
        tint: row === 3 ? '#e2553a' : '#8d9197',
      });
    }
    parts.add('paint', new THREE.BoxGeometry(0.035, 0.03, 0.018), {
      at: [x, TABLE + 0.115, -0.3 + ((column * 7) % 4) * 0.022],
      tint: '#d6d9dc',
    });
    parts.add('glow', new THREE.BoxGeometry(0.008, 0.004, 0.12), {
      at: [x + 0.05, TABLE + 0.102, -0.33],
      tint: column % 2 ? '#58d06a' : '#ffb52e',
      strength: 1.6,
    });
  }
}

/** A player with a big wheel, a screen and rows of buttons. */
function addDeck(parts: Parts, x: number) {
  parts.add('paint', new THREE.BoxGeometry(0.44, 0.09, 0.52), {
    at: [x, TABLE + 0.045, -0.45],
    tint: '#b9bdc2',
  });
  parts.add(
    'paint',
    turned(
      [
        [0.001, 0.035],
        [0.135, 0.035],
        [0.15, 0.028],
        [0.165, 0.01],
        [0.17, 0],
      ],
      36,
    ),
    {
      at: [x, TABLE + 0.09, -0.4],
      tint: '#34373c',
    },
  );
  parts.add('paint', new THREE.CylinderGeometry(0.13, 0.13, 0.006, 36), {
    at: [x, TABLE + 0.128, -0.4],
    tint: '#d9dcdf',
  });
  parts.add('glow', new THREE.CylinderGeometry(0.045, 0.045, 0.004, 20), {
    at: [x, TABLE + 0.134, -0.4],
    tint: '#3a7bff',
    strength: 0.7,
  });
  parts.add('glow', new THREE.BoxGeometry(0.3, 0.006, 0.1), {
    at: [x, TABLE + 0.094, -0.645],
    tint: '#2a63a8',
    strength: 0.8,
  });
  for (let i = 0; i < 4; i++) {
    parts.add('glow', new THREE.CylinderGeometry(0.016, 0.016, 0.012, 10), {
      at: [x - 0.19, TABLE + 0.095, -0.28 + i * 0.05 - 0.02],
      tint: i % 2 ? '#58d06a' : '#ff8a2a',
      strength: 1.2,
    });
  }
}

/** Two big boxes for the bass and two for the rest. */
function addSpeakers(parts: Parts, x: number) {
  const cone = (r: number, y: number, z: number) => {
    parts.add('paint', new THREE.TorusGeometry(r, r * 0.12, 8, 28), { at: [x, y, z], tint: '#3a3d43' });
    parts.add(
      'paint',
      turned(
        [
          [0.001, 0.05],
          [r * 0.35, 0.03],
          [r * 0.95, 0.12],
        ],
        24,
      ),
      {
        at: [x, y, z + 0.1],
        turn: [-Math.PI / 2, 0, 0],
        tint: '#101114',
      },
    );
  };
  for (const y of [0.55, 1.45]) {
    parts.add('paint', timber('wood', 1.15, 0.88, 0.95, 0.03), { at: [x, y, 0.1], tint: BLACK });
    cone(0.34, y, -0.38);
  }
  for (const y of [2.22, 2.9]) {
    parts.add('paint', timber('wood', 0.78, 0.66, 0.62, 0.03), { at: [x, y, 0.1], tint: BLACK });
    cone(0.2, y - 0.08, -0.22);
    parts.add('paint', new THREE.BoxGeometry(0.42, 0.12, 0.03), {
      at: [x, y + 0.2, -0.215],
      tint: '#3a3d43',
    });
  }
  parts.add('settledSnow', snowBank(0.74, 0.28, 0.12), { at: [x, 3.22, 0.1] });
}

/** Bulbs on ropes from the stage out over the dance floor. */
function addStringLights(parts: Parts) {
  for (const side of [-1, 1]) {
    const poles = [new THREE.Vector3(side * 8.4, 4.4, -2), new THREE.Vector3(side * 8.4, 4.4, -13)];
    for (const { x, z } of poles) {
      parts.add('beam', new THREE.CylinderGeometry(0.06, 0.09, 5.2, 10), { at: [x, 1.85, z] });
    }
    const start = new THREE.Vector3(side * 5.4, 4.55, -0.7);
    const lines = [
      [start, poles[0]],
      [start, poles[1]],
      [poles[0], poles[1]],
    ];
    for (const [from, to] of lines) {
      const count = Math.round(from.distanceTo(to) / 0.62);
      const at = (t: number) =>
        from
          .clone()
          .lerp(to, t)
          .setY(THREE.MathUtils.lerp(from.y, to.y, t) - Math.sin(t * Math.PI) * 0.75);
      for (let i = 0; i < count; i++) {
        parts.add('steel', rod(at(i / count), at((i + 1) / count), 0.008, 4));
        const { x, y, z } = at((i + 0.5) / count);
        parts.add('glow', new THREE.SphereGeometry(0.045, 8, 6), {
          at: [x, y - 0.07, z],
          tint: '#ffbf6e',
          strength: 2.6,
        });
      }
    }
  }
}

function addBarrel(parts: Parts, x: number, z: number) {
  const staves = turned(
    [
      [0.001, 0],
      [0.27, 0],
      [0.33, 0.28],
      [0.35, 0.5],
      [0.33, 0.74],
      [0.27, 1],
      [0.001, 1],
    ],
    18,
  );
  parts.add('wood', staves, { at: [x, 0, z] });
  for (const y of [0.2, 0.78]) {
    parts.add('paint', new THREE.CylinderGeometry(0.335, 0.335, 0.05, 20, 1, true), {
      at: [x, y, z],
      tint: '#5b6067',
    });
  }
  for (let i = 0; i < 3; i++) {
    parts.add(
      'paint',
      turned(
        [
          [0.001, 0],
          [0.034, 0.004],
          [0.04, 0.11],
          [0.033, 0.11],
          [0.001, 0.09],
        ],
        10,
      ),
      {
        at: [x + Math.sin(i * 2.1) * 0.15, 1, z + Math.cos(i * 2.1) * 0.15],
        tint: ['#e2553a', '#efe6d6', '#2f6b8c'][i],
      },
    );
  }
}

/** Canvas in a wooden frame, leaning back. */
function addDeckChair(parts: Parts, x: number, z: number, facing: number, colour: string) {
  const before = parts.origin.clone();
  parts.origin.multiply(new THREE.Matrix4().makeRotationY(facing).setPosition(x, 0, z));
  for (const side of [-1, 1]) {
    const leg = (a: [number, number], b: [number, number]) =>
      parts.add(
        'wood',
        rod(new THREE.Vector3(side * 0.32, a[1], a[0]), new THREE.Vector3(side * 0.32, b[1], b[0]), 0.022),
      );
    leg([-0.55, 0.32], [0.62, 1.12]);
    leg([-0.6, 0], [0.35, 0.62]);
    leg([0.5, 0], [-0.3, 0.42]);
  }
  const canvas = new THREE.PlaneGeometry(0.6, 1.4, 5, 10);
  const { position } = canvas.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / 1.4 + 0.5;
    position.setXYZ(i, position.getX(i), 0.33 + t * 0.78 - Math.sin(t * Math.PI) * 0.2, -0.54 + t * 1.14);
  }
  canvas.computeVertexNormals();
  parts.add('cloth', canvas, { tint: colour });
  parts.origin.copy(before);
}

function addParasol(parts: Parts, x: number, z: number, colour: string) {
  parts.add('beam', new THREE.CylinderGeometry(0.035, 0.035, 3, 8), { at: [x, 1.4, z], tint: '#f3e4d0' });
  for (let i = 0; i < 8; i++) {
    const slice = new THREE.ConeGeometry(1.7, 0.55, 3, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4);
    parts.add('cloth', slice, { at: [x, 2.85, z], tint: i % 2 ? '#f6ecdc' : colour });
  }
  parts.add(
    'settledSnow',
    turned(
      [
        [0.001, 0.2],
        [0.35, 0.14],
        [0.8, 0],
      ],
      14,
    ),
    { at: [x, 2.98, z] },
  );
}

/** A yellow fan that makes snow when the sky doesn't. */
function addSnowCannon(parts: Parts, x: number, z: number) {
  const before = parts.origin.clone();
  parts.origin.multiply(new THREE.Matrix4().makeRotationY(-0.7).setPosition(x, 0, z));
  const tilt: [number, number, number] = [Math.PI / 2 - 0.35, 0, 0];
  parts.add('paint', new THREE.CylinderGeometry(0.42, 0.46, 1, 26, 1, true), {
    at: [0, 1.65, 0],
    turn: tilt,
    tint: '#f0b01e',
  });
  parts.add('paint', new THREE.TorusGeometry(0.43, 0.05, 10, 30), {
    at: [0, 1.82, -0.47],
    turn: [-0.35, 0, 0],
    tint: '#22252a',
  });
  for (let i = 0; i < 9; i++) {
    const blade = new THREE.BoxGeometry(0.36, 0.07, 0.02).translate(0.2, 0, 0).rotateZ((i / 9) * Math.PI * 2);
    parts.add('paint', blade, { at: [0, 1.7, -0.14], turn: [-0.35, 0, 0], tint: '#5b6067' });
  }
  parts.add('paint', new THREE.CylinderGeometry(0.07, 0.09, 1.2, 12), {
    at: [0, 0.75, 0.05],
    tint: '#f0b01e',
  });
  parts.add('paint', new THREE.BoxGeometry(0.5, 0.5, 0.32), { at: [0.02, 0.85, 0.42], tint: '#f0b01e' });
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + 0.5;
    const foot = new THREE.Vector3(Math.sin(angle) * 0.95, 0.05, Math.cos(angle) * 0.95);
    parts.add('paint', rod(new THREE.Vector3(0, 0.45, 0.05), foot, 0.04, 8), { tint: '#22252a' });
  }
  parts.origin.copy(before);
}

/** Light you can see in the cold air, swinging over the crowd at night. */
function makeBeams() {
  const position: number[] = [];
  const beam: number[] = [];
  const sides = 14;
  LAMPS.forEach((x, i) => {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
      for (const [angle, far] of [
        [a, 0],
        [b, 0],
        [a, 1],
        [b, 0],
        [b, 1],
        [a, 1],
      ]) {
        const r = 0.08 + far * 1.25;
        position.push(Math.cos(angle) * r, Math.sin(angle) * r, -far * 15);
        beam.push(x, i, far);
      }
    }
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('beam', new THREE.Float32BufferAttribute(beam, 3));
  const mesh = new THREE.Mesh(
    shape,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { ...U },
      vertexShader: /* glsl */ `attribute vec3 beam; uniform float uTime; varying float vFar; varying vec3 vTone; varying vec3 vN,vV;
      void main(){ vec3 p=position; float i=beam.y; float yaw=sin(uTime*.7+i*1.9)*.55, tip=-.22+sin(uTime*.9+i*2.3)*.2;
        vec3 n=normalize(vec3(p.xy,0.)); mat3 X=mat3(1.,0.,0.,0.,cos(tip),sin(tip),0.,-sin(tip),cos(tip)), Y=mat3(cos(yaw),0.,-sin(yaw),0.,1.,0.,sin(yaw),0.,cos(yaw));
        p=Y*(X*p); n=Y*(X*n); p+=vec3(beam.x,2.96,-0.62); vFar=beam.z; vTone=.5+.5*cos(vec3(0.,2.1,4.2)+i*1.3+uTime*.25);
        vec4 v=modelViewMatrix*vec4(p,1.); vN=normalMatrix*n; vV=-v.xyz; gl_Position=projectionMatrix*v; }`,
      fragmentShader: /* glsl */ `uniform float uNight,uBeat; varying float vFar; varying vec3 vTone,vN,vV;
      void main(){ float soft=pow(abs(dot(normalize(vN),normalize(vV))),1.5); gl_FragColor=vec4(vTone*soft*pow(max(0.,1.-vFar),1.6)*(.12+.3*uBeat)*uNight,1.); }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

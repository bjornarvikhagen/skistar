import * as THREE from 'three';
import { lerp } from '../math';
import { type LodgeMaterials, TILE } from './lodge/materials';
import { Parts, timber } from './lodge/parts';
import { PARK } from './pistes';
import { addPennant } from './props/flags';
import { putSign } from './props/signs';
import type { Site } from './props/site';
import type { Rail } from './rails';

const PAINT = ['#28b8a8', '#ff5a36', '#ffc22e', '#7a5cff'];
const DARK = '#23262b';

/** The rails and boxes of the terrain park, with signs on the way in. The snow is shaped by `Mountain`. */
export function addPark(site: Site, materials: LodgeMaterials) {
  const { mountain } = site;
  const parts = new Parts();
  mountain.rails.forEach((rail, i) => {
    if (rail.kind === 'rail') {
      addRail(parts, site, rail, PAINT[i % PAINT.length]);
    } else {
      addBox(parts, site, rail, PAINT[i % PAINT.length]);
    }
  });
  addDye(parts, site);
  site.group.add(parts.build(materials, ['paint']));

  const run = mountain.pistes[PARK.beside];
  const s = PARK.from - 34;
  putSign(site, [`${PARK.name} →`], PARK.colour, run.centre(s) + run.half(s) + 1, s, -0.25);
  putSign(
    site,
    [PARK.name, 'Rails, a big jump, a half-pipe'],
    PARK.colour,
    mountain.park.centre(1372) - 8,
    1372,
    0.3,
  );
  for (const at of [1390, 1450, 1512, 1590, 1655, 1765, 1800, 1832]) {
    for (const side of [-1, 1]) {
      addPennant(site, mountain.park.centre(at) + side * (PARK.half - 0.6), at, 1.7, PAINT[(at + side) & 3]);
    }
  }
}

/** Blue lines on the snow of the half-pipe: along both lips, and down the walls. Without them it is white on white. */
function addDye(parts: Parts, { mountain }: Site) {
  const { from, to, floor, lip } = PARK.pipe;
  /** a strip through these places, given as metres from the middle and metres down */
  const line = (places: [number, number][], width: number) => {
    const position: number[] = [];
    const index: number[] = [];
    places.forEach(([out, s], i) => {
      const [before, after] = [places[Math.max(i - 1, 0)], places[Math.min(i + 1, places.length - 1)]];
      const along = Math.hypot(after[0] - before[0], after[1] - before[1]);
      const [ax, as] = [(after[0] - before[0]) / along, (after[1] - before[1]) / along];
      for (const side of [-1, 1]) {
        const ps = s - (ax * side * width) / 2;
        const x = mountain.park.centre(s) + out + (as * side * width) / 2;
        position.push(x, mountain.ground(x, ps) + 0.03, -ps);
      }
      if (i) {
        index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
      }
    });
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    strip.setIndex(index);
    strip.computeVertexNormals();
    parts.add('cloth', strip, { tint: '#2f86d6' });
  };
  const steps = 90;
  for (const side of [-1, 1]) {
    const edge = Array.from({ length: steps + 1 }, (_, i): [number, number] => [
      side * (lip + 0.15),
      from + 12 + ((to - from - 20) * i) / steps,
    ]);
    line(edge, 0.3);
    for (let s = from + 26; s < to - 14; s += 11) {
      const wall = Array.from({ length: 12 }, (_, i): [number, number] => [
        side * lerp(floor + 1.4, lip, i / 11),
        s,
      ]);
      line(wall, 0.16);
    }
  }
}

/** Sweeps a flat outline along the top of a rail. Each point: metres to the right, and up from the top. */
function sweep(rail: Rail, outline: [number, number][], closed = true) {
  const steps = Math.ceil(rail.length / 0.35);
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const around = closed ? outline.length + 1 : outline.length;
  for (let i = 0; i <= steps; i++) {
    const along = (i / steps) * rail.length;
    for (let k = 0; k < around; k++) {
      const [side, up] = outline[k % outline.length];
      const { x, y, s } = rail.place(along, side);
      position.push(x, y + up, -s);
      uv.push(along / 2, k / around);
      if (i < steps && k < around - 1) {
        const a = i * around + k;
        index.push(a, a + 1, a + around, a + 1, a + around + 1, a + around);
      }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

const circle = (radius: number, below: number) =>
  Array.from({ length: 12 }, (_, i): [number, number] => {
    const angle = (i / 12) * Math.PI * 2;
    return [Math.sin(angle) * radius, Math.cos(angle) * radius - below];
  });

/** A round steel tube on painted legs, bent down into the snow at both ends. */
function addRail(parts: Parts, site: Site, rail: Rail, colour: string) {
  parts.add('steel', sweep(rail, circle(0.055, 0.055)));
  parts.add('paint', sweep(rail, circle(0.03, 0.3)), { tint: colour });
  const turn: [number, number, number] = [0, -rail.yaw, 0];
  const legs = Math.round(rail.length / 2.6);
  for (let i = 0; i <= legs; i++) {
    const { x, y, s } = rail.place(0.06 + (i / legs) * (rail.length - 0.12), 0);
    const height = y - site.mountain.ground(x, s) + 0.3;
    parts.add('paint', new THREE.CylinderGeometry(0.035, 0.035, height, 10), {
      at: [x, y - 0.05 - height / 2, -s],
      tint: colour,
    });
    const foot = new THREE.BoxGeometry(0.75, 0.06, 0.12);
    parts.add('paint', foot, { at: [x, site.mountain.ground(x, s) + 0.02, -s], turn, tint: DARK });
  }
}

/** Planks from the edge of a box down into the snow, seen from outside. */
function boxSide(site: Site, rail: Rail, side: number) {
  const steps = Math.ceil(rail.length / 0.35);
  const shape = new THREE.PlaneGeometry(1, 1, steps, 1);
  const { position, uv } = shape.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = position.getX(i) + 0.5;
    const along = (side > 0 ? t : 1 - t) * rail.length;
    const { x, y, s } = rail.place(along, side * (rail.half - 0.01));
    const height = position.getY(i) > 0 ? y - 0.01 : site.mountain.ground(x, s) - 0.25;
    position.setXYZ(i, x, height, -s);
    uv.setXY(i, along / TILE.planks, height / TILE.planks);
  }
  shape.computeVertexNormals();
  return shape;
}

/** A wide box: a slippery painted top with steel edges, and planks along the sides. */
function addBox(parts: Parts, site: Site, rail: Rail, colour: string) {
  const { half } = rail;
  parts.add(
    'paint',
    sweep(
      rail,
      [
        [-half, 0],
        [half, 0],
      ],
      false,
    ),
    { tint: colour },
  );
  // stripes across the middle of the top
  parts.add(
    'paint',
    sweep(
      rail,
      [
        [-0.05, 0.004],
        [0.05, 0.004],
      ],
      false,
    ),
    { tint: '#fff6e6' },
  );
  for (const side of [-1, 1]) {
    const edge = circle(0.028, 0.02).map(([x, y]): [number, number] => [x + side * half, y]);
    parts.add('steel', sweep(rail, edge));
  }
  const turn: [number, number, number] = [0, -rail.yaw, 0];
  for (const side of [-1, 1]) {
    parts.add('planks', boxSide(site, rail, side), { tint: '#c89a72' });
  }
  for (const along of [0, rail.length]) {
    const { x, y, s } = rail.place(along, 0);
    parts.add('planks', timber('planks', half * 2, 0.75, 0.05), {
      at: [x, y - 0.4, -s],
      turn,
      tint: '#c89a72',
    });
  }
}

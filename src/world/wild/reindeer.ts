import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../../gfx';
import { clamp, damp, lerp } from '../../math';
import { rng } from '../noise';
import { plain } from '../props/merge';
import type { Site } from '../props/site';

/** Where the herds live: open snow between the runs, in sight of the lift. */
export const HERDS = [
  { x: 27, s: 560, radius: 13, count: 8 },
  { x: -42, s: 1130, radius: 15, count: 10 },
  { x: 24, s: 1660, radius: 11, count: 7 },
];
/** metres within which they run from people, how fast, and how far from home they go */
const SHY = 21;
const RUN = 9.5;
const ROAM = 34;

interface Deer {
  x: number;
  s: number;
  yaw: number;
  speed: number;
  size: number;
  /** where it wants to be */
  toX: number;
  toS: number;
  /** seconds until the next idea */
  wait: number;
  /** 0 looks up, 1 has its nose in the snow */
  grazing: number;
  /** where the legs are, in radians */
  stride: number;
}

/** Reindeer that dig for moss, look up when somebody comes, and run off together. */
export class Reindeer {
  private herds: { home: (typeof HERDS)[number]; deer: Deer[]; first: number }[] = [];
  private mesh: THREE.InstancedMesh;
  private moves: THREE.InstancedBufferAttribute;
  private random = rng(2512);
  private matrix = new THREE.Matrix4();
  private up = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private right = new THREE.Vector3();

  constructor(private site: Site) {
    const { random } = this;
    let count = 0;
    for (const home of HERDS) {
      const deer = Array.from({ length: home.count }, (): Deer => {
        const angle = random() * Math.PI * 2;
        const away = Math.sqrt(random()) * home.radius;
        const x = home.x + Math.sin(angle) * away;
        const s = home.s + Math.cos(angle) * away;
        const size = random() < 0.25 ? 0.68 : 0.92 + random() * 0.18;
        const yaw = random() * 6.28;
        return {
          x,
          s,
          yaw,
          speed: 0,
          size,
          toX: x,
          toS: s,
          wait: random() * 9,
          grazing: 1,
          stride: random() * 6,
        };
      });
      this.herds.push({ home, deer, first: count });
      count += home.count;
    }
    const shape = deerShape();
    this.moves = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    shape.setAttribute('moves', this.moves);
    this.mesh = new THREE.InstancedMesh(shape, coat(), count);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    site.group.add(this.mesh);
    for (const herd of this.herds) {
      this.pose(herd.deer, herd.first);
    }
  }

  /** `people` are those who might scare them. */
  update(dt: number, cam: THREE.Vector3, person: THREE.Vector3) {
    let moved = false;
    for (const { home, deer, first } of this.herds) {
      if (Math.hypot(home.x - cam.x, home.s + cam.z) > 260) {
        continue;
      }
      moved = true;
      const scare = Math.hypot(home.x - person.x, home.s + person.z) < SHY + ROAM ? person : null;
      const isAlarmed = !!scare && deer.some((one) => Math.hypot(one.x - scare.x, one.s + scare.z) < SHY);
      for (const one of deer) {
        this.think(one, home, dt, isAlarmed ? scare : null);
        this.walk(one, deer, dt);
      }
      this.pose(deer, first);
    }
    if (moved) {
      this.mesh.instanceMatrix.needsUpdate = this.moves.needsUpdate = true;
    }
  }

  private think(one: Deer, home: (typeof HERDS)[number], dt: number, scare: THREE.Vector3 | null) {
    one.wait -= dt;
    if (scare) {
      // away from the person, but not away from home for good
      const [dx, ds] = [one.x - scare.x, one.s + scare.z];
      const away = Math.max(0.1, Math.hypot(dx, ds));
      const x = one.x + (dx / away) * 16;
      const s = one.s + (ds / away) * 16;
      const far = Math.max(1, Math.hypot(x - home.x, s - home.s) / ROAM);
      one.toX = home.x + (x - home.x) / far;
      one.toS = home.s + (s - home.s) / far;
      one.wait = 3 + this.random() * 4;
      one.speed = Math.max(one.speed, 2);
      return;
    }
    if (one.wait < 0) {
      const angle = this.random() * Math.PI * 2;
      const away = Math.sqrt(this.random()) * home.radius;
      const stays = this.random() < 0.55;
      one.toX = stays ? one.x : home.x + Math.sin(angle) * away;
      one.toS = stays ? one.s : home.s + Math.cos(angle) * away;
      one.wait = 6 + this.random() * 14;
    }
  }

  private walk(one: Deer, herd: Deer[], dt: number) {
    const [dx, ds] = [one.toX - one.x, one.toS - one.s];
    const left = Math.hypot(dx, ds);
    const runs = one.speed > 1.9;
    const wanted = left < 1 ? 0 : runs ? RUN * clamp(left / 7, 0.35, 1) : 0.8;
    one.speed = damp(one.speed, wanted, runs ? 2.5 : 1.5, dt);
    if (left > 1) {
      const turn = Math.atan2(dx, ds) - one.yaw;
      const short = Math.atan2(Math.sin(turn), Math.cos(turn));
      one.yaw += clamp(short, -1, 1) * Math.min(1, dt * (runs ? 5 : 1.6));
    }
    one.x += Math.sin(one.yaw) * one.speed * dt;
    one.s += Math.cos(one.yaw) * one.speed * dt;
    for (const other of herd) {
      const [ox, os] = [one.x - other.x, one.s - other.s];
      const near = Math.hypot(ox, os);
      if (other !== one && near < 1.7 && near > 0.01) {
        one.x += (ox / near) * dt * 1.4;
        one.s += (os / near) * dt * 1.4;
      }
    }
    one.stride += (dt * (one.speed * lerp(3.6, 1.5, clamp(one.speed / RUN, 0, 1)))) / one.size;
    const eats = one.speed < 0.25 && one.wait < 11 && one.wait > 1.5;
    one.grazing = damp(one.grazing, eats ? 1 : 0, 2.2, dt);
  }

  private pose(deer: Deer[], first: number) {
    const { mountain } = this.site;
    const { matrix, up, ahead, right } = this;
    deer.forEach((one, i) => {
      mountain.normal(one.x, one.s, up).lerp(UP, 0.45).normalize();
      ahead.set(Math.sin(one.yaw), 0, -Math.cos(one.yaw));
      right.crossVectors(ahead, up).normalize();
      ahead.crossVectors(up, right);
      const { size } = one;
      matrix.makeBasis(right, up, ahead.negate()).scale(this.scale.setScalar(size));
      matrix.setPosition(one.x, mountain.ground(one.x, one.s) - 0.07, -one.s);
      this.mesh.setMatrixAt(first + i, matrix);
      this.moves.setXYZ(first + i, one.stride, clamp(one.speed / 5, 0, 1), one.grazing);
    });
  }
  private scale = new THREE.Vector3();
}
const UP = new THREE.Vector3(0, 1, 0);

/** Tapering limbs and a soft body, painted by how far up and forward a point is. It looks towards -z. */
function deerShape() {
  const shapes: THREE.BufferGeometry[] = [];
  /** `part`: 0 body, 1 to 4 the legs, 5 neck and head */
  const add = (
    shape: THREE.BufferGeometry,
    part: number,
    colour: (x: number, y: number, z: number) => string,
  ) => {
    const made = plain(shape);
    const { position } = made.attributes;
    const colours = new Float32Array(position.count * 3);
    const paint = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      paint.set(colour(position.getX(i), position.getY(i), position.getZ(i))).toArray(colours, i * 3);
    }
    made.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    made.setAttribute('part', new THREE.BufferAttribute(new Float32Array(position.count).fill(part), 1));
    shapes.push(made);
  };
  /** a limb through points, each with its thickness */
  const limb = (points: [x: number, y: number, z: number, r: number][], around = 10, flat = 1) => {
    const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const steps = points.length * 4;
    const tube = new THREE.TubeGeometry(path, steps, 1, around);
    const { position } = tube.attributes;
    const centre = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = Math.floor(i / (around + 1)) / steps;
      path.getPointAt(t, centre);
      const f = t * (points.length - 1);
      const k = Math.min(points.length - 2, Math.floor(f));
      const r = lerp(points[k][3], points[k + 1][3], f - k);
      v.fromBufferAttribute(position, i).sub(centre).multiplyScalar(r);
      position.setXYZ(i, centre.x + v.x * flat, centre.y + v.y, centre.z + v.z);
    }
    tube.computeVertexNormals();
    return tube;
  };
  const BROWN = '#6d5a49';
  const PALE = '#cfc3b2';
  const DARK = '#3b3029';
  const body = limb(
    [
      [0, 0.98, 0.72, 0.03],
      [0, 0.97, 0.66, 0.17],
      [0, 0.94, 0.42, 0.265],
      [0, 0.9, 0.05, 0.285],
      [0, 0.91, -0.3, 0.27],
      [0, 0.96, -0.52, 0.2],
      [0, 1, -0.62, 0.05],
    ],
    16,
    0.84,
  );
  add(body, 0, (_x, y, z) => (z > 0.58 ? '#ece4d8' : y < 0.74 ? PALE : z < -0.38 ? '#a7998a' : BROWN));
  // a thick pale neck with a mane, and the head
  const neck = limb(
    [
      [0, 0.94, -0.42, 0.2],
      [0, 1.08, -0.62, 0.17],
      [0, 1.24, -0.8, 0.125],
      [0, 1.35, -0.92, 0.1],
    ],
    12,
    0.8,
  );
  add(neck, 5, (_x, y) => (y < 1.12 ? '#ddd3c4' : PALE));
  const head = limb(
    [
      [0, 1.4, -0.84, 0.05],
      [0, 1.4, -0.92, 0.1],
      [0, 1.35, -1.06, 0.085],
      [0, 1.27, -1.22, 0.06],
      [0, 1.23, -1.3, 0.05],
      [0, 1.22, -1.33, 0.01],
    ],
    12,
    0.82,
  );
  add(head, 5, (_x, _y, z) => (z < -1.27 ? '#e6ddd0' : DARK));
  for (const side of [-1, 1]) {
    add(
      limb(
        [
          [side * 0.07, 1.44, -0.88, 0.02],
          [side * 0.15, 1.47, -0.85, 0.035],
          [side * 0.22, 1.49, -0.83, 0.006],
        ],
        6,
      ),
      5,
      () => BROWN,
    );
    const ANTLER = '#8a7257';
    const beam = limb(
      [
        [side * 0.05, 1.47, -0.91, 0.02],
        [side * 0.16, 1.66, -0.76, 0.017],
        [side * 0.27, 1.9, -0.7, 0.015],
        [side * 0.25, 2.12, -0.84, 0.012],
        [side * 0.2, 2.22, -0.98, 0.004],
      ],
      6,
    );
    add(beam, 5, () => ANTLER);
    for (const [y, z, up, ahead] of [
      [1.58, -0.84, 0.05, -0.27],
      [1.86, -0.71, 0.1, 0.16],
      [2.05, -0.78, 0.17, 0.05],
    ]) {
      const x = side * (0.12 + (y - 1.5) * 0.28);
      add(
        limb(
          [
            [x, y, z, 0.013],
            [x * 1.12, y + up * 0.6, z + ahead * 0.6, 0.01],
            [x * 1.1, y + up, z + ahead, 0.003],
          ],
          5,
        ),
        5,
        () => ANTLER,
      );
    }
  }
  [
    [-0.15, -0.4],
    [0.15, -0.4],
    [-0.15, 0.48],
    [0.15, 0.48],
  ].forEach(([x, z], i) => {
    const back = i > 1;
    const bend = back ? 0.07 : -0.02;
    const leg = limb(
      [
        [x, 0.88, z, back ? 0.13 : 0.1],
        [x, 0.62, z - bend * 0.6, back ? 0.075 : 0.06],
        [x, 0.4, z + bend, 0.037],
        [x, 0.13, z + bend * 0.4, 0.029],
        [x, 0.06, z - 0.02, 0.045],
        [x, 0, z - 0.04, 0.05],
      ],
      8,
    );
    add(leg, i + 1, (_x, y) => (y > 0.6 ? BROWN : y < 0.16 ? '#e2d8ca' : DARK));
  });
  return mergeGeometries(shapes);
}

/** Fur, with the legs, the neck and the body moved by `moves`: the stride, how fast, and whether it grazes. */
function coat() {
  const turn = 'mat2 r_=mat2(cos(a_),sin(a_),-sin(a_),cos(a_));';
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), {
    vertHead: 'attribute float part; attribute vec3 moves;',
    vert: {
      '#include <beginnormal_vertex>': `#include <beginnormal_vertex>
        float a_=0.; vec2 at_=vec2(0.);
        if(part>.5&&part<4.5){ bool back=part>2.5; float run=smoothstep(.35,1.,moves.y);
          float walk=(mod(part,2.)<.5?3.1416:0.)+(back?1.57:0.); float gallop=(back?2.6:0.)+(mod(part,2.)<.5?.5:0.);
          a_=sin(moves.x+mix(walk,gallop,run))*mix(.42,.75,run)*smoothstep(0.,.12,moves.y); at_=vec2(.86,back?.48:-.4); a_*=1.; }
        else if(part>4.5){ a_=moves.z*1.28+sin(moves.x)*.05*moves.y+.03*sin(uTime*1.3+moves.x); at_=vec2(1.,-.48); a_=-a_; }
        ${turn} objectNormal.yz=r_*objectNormal.yz;`,
      '#include <begin_vertex>': `#include <begin_vertex>
        transformed.yz=r_*(transformed.yz-at_)+at_; transformed.y+=abs(sin(moves.x))*.09*smoothstep(.35,1.,moves.y);`,
    },
  });
}

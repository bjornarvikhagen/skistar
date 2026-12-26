import * as THREE from 'three';
import { patch, U } from '../../gfx';
import type { Site } from '../props/site';

/** Flocks and the place each circles: metres across, down and up, and how wide. */
const FLOCKS = [
  { x: 40, s: 330, up: 34, wide: 42, count: 9 },
  { x: -70, s: 1010, up: 30, wide: 38, count: 12 },
  { x: 60, s: 1530, up: 32, wide: 46, count: 10 },
  { x: -20, s: 2110, up: 30, wide: 55, count: 13 },
];

/** Black birds that sail round and round and flap now and then. All of it happens on the graphics card. */
export class Birds {
  private mesh: THREE.InstancedMesh;

  constructor({ mountain, group }: Site) {
    const count = FLOCKS.reduce((sum, flock) => sum + flock.count, 0);
    const shape = birdShape();
    const ways = new Float32Array(count * 4);
    this.mesh = new THREE.InstancedMesh(shape, feathers(), count);
    let n = 0;
    for (const { x, s, up, wide, count: birds } of FLOCKS) {
      const place = new THREE.Matrix4().makeTranslation(x, mountain.ground(x, s) + up, -s);
      for (let i = 0; i < birds; i++) {
        ways.set(
          [i * 2.4, wide * (0.55 + 0.45 * ((i * 0.618) % 1)), ((i * 0.37) % 1) * 12, i % 4 ? 1 : -1],
          n * 4,
        );
        this.mesh.setMatrixAt(n++, place);
      }
    }
    shape.setAttribute('way', new THREE.InstancedBufferAttribute(ways, 4));
    this.mesh.frustumCulled = false;
    group.add(this.mesh);
  }

  /** At night and in heavy snow they sit in the trees. */
  update() {
    this.mesh.visible = U.uNight.value < 0.6 && U.uSnowing.value < 0.7;
  }
}

/** A body and two wings of two pieces each, looking towards -z. */
function birdShape() {
  const corners = {
    beak: [0, 0, -0.34],
    tailL: [-0.09, 0, 0.36],
    tailR: [0.09, 0, 0.36],
    back: [0, 0.06, 0],
    belly: [0, -0.06, 0],
    left: [-0.06, 0, -0.05],
    right: [0.06, 0, -0.05],
  };
  const position: number[] = [];
  const add = (...points: number[][]) => position.push(...points.flat());
  const { beak, tailL, tailR, back, belly, left, right } = corners;
  add(beak, left, back, beak, back, right, back, left, tailL, back, tailL, tailR, back, tailR, right);
  add(beak, belly, left, beak, right, belly, belly, tailL, left, belly, tailR, tailL, belly, right, tailR);
  for (const side of [-1, 1]) {
    const [a, b] = [
      [side * 0.05, 0.02, -0.14],
      [side * 0.05, 0.02, 0.12],
    ];
    const [c, d] = [
      [side * 0.42, 0.02, -0.18],
      [side * 0.4, 0.02, 0.1],
    ];
    const tip = [side * 0.86, 0.02, 0.06];
    add(a, b, c, b, d, c, c, d, tip);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.computeVertexNormals();
  return shape;
}

function feathers() {
  return patch(new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.7, side: THREE.DoubleSide }), {
    vertHead: 'attribute vec4 way;',
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>
        float t_=uTime*(5.2/way.y)*way.w+way.x; float flap=smoothstep(-.1,.5,sin(uTime*.55+way.x*3.)); float beat=sin(uTime*9.+way.x*5.);
        float out_=abs(transformed.x); transformed.y+=out_*(.16+beat*.55*flap)+max(out_-.4,0.)*beat*.5*flap; transformed.x*=1.-.1*flap*abs(beat);
        transformed*=1.05; float bank=-.42*way.w; transformed.xy=mat2(cos(bank),sin(bank),-sin(bank),cos(bank))*transformed.xy;
        float yaw_=way.w>0.?t_:t_+3.1416; transformed.xz=mat2(cos(yaw_),-sin(yaw_),sin(yaw_),cos(yaw_))*transformed.xz;
        transformed+=vec3(cos(t_)*way.y,way.z+sin(uTime*.23+way.x)*3.,-sin(t_)*way.y);`,
    },
  });
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../../gfx';
import { rod, turned } from '../lodge/parts';
import { rng } from '../noise';
import { BALCONY, DECK, WINGS } from './plan';

const PARKAS = [
  '#222936',
  '#e8dbc5',
  '#323d4b',
  '#ff6337',
  '#267798',
  '#242931',
  '#d59c35',
  '#315b57',
  '#b0394e',
  '#20232c',
  '#8398ba',
  '#e9e8dd',
  '#b88096',
  '#6c5952',
  '#2c3744',
];

/** Guests behind the railings. Share a handful of poses across the galleries, without a rig per guest. */
export function gallery() {
  const random = rng(416);
  const group = new THREE.Group();
  const poses = Array.from({ length: 5 }, () => [] as THREE.Matrix4[]);
  function guest(x: number, y: number, z: number, turn: number) {
    const height = 0.9 + random() * 0.18;
    const build = height * (0.94 + random() * 0.18);
    const pose = Math.floor(random() * poses.length);
    poses[pose].push(
      new THREE.Matrix4()
        .makeRotationY(turn + (random() - 0.5) * 1.65)
        .scale(new THREE.Vector3(build, height, build))
        .setPosition(x, y, z),
    );
  }
  // Friends at the rail face the party. The people further back turn towards one another.
  for (let row = 0; row < 4; row++) {
    for (let x = -20.9; x < 15; x += 0.68 + random() * 0.3) {
      if (random() < 0.06 + row * 0.13) {
        continue;
      }
      guest(x, BALCONY, 0.04 + row * 0.84 + random() * 0.28, row < 2 ? x * 0.06 : random() * 6);
    }
  }
  for (const { left, right, front } of WINGS) {
    for (let z = front + 0.53; z < -0.8; z += 0.85) {
      for (let x = left + 0.5; x < right - 0.3; x += 0.8) {
        if (random() < 0.18) {
          continue;
        }
        guest(x + random() * 0.17, DECK, z + random() * 0.22, Math.atan2(x, z + 2));
      }
    }
  }
  const material = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), {
    vert: {
      '#include <color_vertex>': /* glsl */ `
        // Only the white cloth takes the instance colour.
        vColor = vec4(color.r > .99 ? instanceColor : color, 1.);`,
      '#include <begin_vertex>': /* glsl */ `
        #include <begin_vertex>
        float phase=hash1(instanceMatrix[3].xz)*6.28;
        float sway=sin(uTime*2.8+phase);
        float bounce=sin(uTime*6.2+phase)*.035+.075*uBeat;
        transformed.x+=sway*.065*position.y*position.y;
        transformed.y+=bounce*smoothstep(.15,1.1,position.y);`,
    },
  });
  poses.forEach((matrices, pose) => {
    const guests = new THREE.InstancedMesh(outfit(pose), material, matrices.length);
    matrices.forEach((matrix, i) => {
      guests.setMatrixAt(i, matrix);
      guests.setColorAt(i, new THREE.Color(PARKAS[Math.floor(random() * PARKAS.length)]));
    });
    guests.castShadow = guests.receiveShadow = true;
    group.add(guests);
  });
  return group;
}

/** Padded jackets, boots, goggles and bobble hats. The different poses raise one, both or neither hand. */
function outfit(pose: number) {
  const pieces: THREE.BufferGeometry[] = [];
  const black = '#1a1c24';
  const jacket = '#ffffff';
  function add(shape: THREE.BufferGeometry, tint: string) {
    const c = new THREE.Color(tint);
    const colour = new Float32Array(shape.attributes.position.count * 3);
    for (let i = 0; i < colour.length; i += 3) {
      c.toArray(colour, i);
    }
    shape.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    pieces.push(shape);
  }
  function oval(x: number, y: number, z: number, rx: number, ry: number, rz: number, tint: string) {
    add(new THREE.SphereGeometry(1, 8, 5).scale(rx, ry, rz).translate(x, y, z), tint);
  }
  for (const side of [-1, 1]) {
    const x = side * 0.116;
    add(
      new THREE.CylinderGeometry(0.12, 0.092, 0.82, 7).translate(x, 0.54, 0),
      pose === 1 ? '#9a8c73' : '#273043',
    );
    oval(x, 0.1, -0.045, 0.109, 0.118, 0.178, black);
    const up = pose === 3 || (pose === 1 && side === 1) || (pose === 4 && side === -1);
    const shoulder = new THREE.Vector3(side * 0.18, 1.37, 0);
    const elbow = new THREE.Vector3(side * (up ? 0.37 : 0.26), up ? 1.62 : 1.07, -0.055);
    const hand = new THREE.Vector3(side * (up ? 0.39 : 0.16), up ? 1.96 : pose === 2 ? 0.86 : 1.23, -0.3);
    add(rod(shoulder, elbow, 0.105, 7), jacket);
    add(rod(elbow, hand, 0.092, 7), jacket);
    oval(elbow.x, elbow.y, elbow.z, 0.103, 0.104, 0.105, jacket);
    oval(hand.x, hand.y, hand.z, 0.075, 0.1, 0.082, black);
  }
  add(
    turned(
      [
        [0.01, 0.78],
        [0.21, 0.78],
        [0.25, 0.86],
        [0.21, 1.07],
        [0.26, 1.35],
        [0.2, 1.45],
        [0.01, 1.48],
      ],
      9,
    ).scale(1, 1, 0.75),
    jacket,
  );
  oval(0, 1.465, 0.036, 0.2, 0.095, 0.17, pose % 2 ? '#e9d6b1' : black);
  oval(0, 1.617, -0.025, 0.12, 0.151, 0.128, pose === 4 ? '#794b37' : '#d19271');
  oval(0, 1.642, -0.082, 0.135, 0.064, 0.094, pose === 1 ? '#b76730' : '#17202d');
  oval(0, 1.73, -0.01, 0.14, 0.124, 0.146, pose % 2 ? jacket : '#303a44');
  if (pose !== 2) {
    oval(0, 1.863, 0, 0.059, 0.062, 0.059, pose % 2 ? black : jacket);
  }
  return mergeGeometries(pieces);
}

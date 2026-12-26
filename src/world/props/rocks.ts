import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch } from '../../gfx';
import { rng } from '../noise';
import type { Site } from './site';

/** The models in `rocks.glb`: boulders beside the piste, and rock faces further out. */
const BOULDERS = ['boulder_01', 'rock_07', 'rock_09'];
const FACES = ['rock_face_01', 'rock_face_02'];
const MODELS = [...BOULDERS, ...FACES];

export function addRocks(site: Site, gltf: GLTF) {
  const { track } = site;
  const { def } = track;
  const random = rng(def.seed + 7);
  const placed: THREE.Matrix4[][] = MODELS.map(() => []);

  /** `sink` is how much of its size is buried. */
  const put = (model: number, x: number, s: number, size: number, sink: number) => {
    const isFace = model >= BOULDERS.length;
    const y = track.ground(x, s) - sink * size;
    const tiltX = (random() - 0.5) * 0.4;
    const towardsPiste = x < track.centre(s) ? Math.PI / 2 : -Math.PI / 2;
    const turn = isFace ? towardsPiste + (random() - 0.5) * 0.8 : random() * 6.28;
    const tiltZ = (random() - 0.5) * 0.4;
    placed[model].push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, -s),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, turn, tiltZ)),
        new THREE.Vector3(size, size, size),
      ),
    );
    const r = (isFace ? 3.2 : 0.62) * size;
    site.obstacles.push({ x, z: -s, r, top: y + (isFace ? 6 : 0.95) * size, hitBy: 'Found a rock' });
    site.shade(x, s, (isFace ? 5 : 1) * size, r);
  };

  for (let s = 60; s < def.length + 60; s += 13) {
    if (random() > 0.42 * def.rocks) {
      continue;
    }
    const side = random() < 0.5 ? -1 : 1;
    const out = 2.5 + random() * random() * 34;
    const x = track.centre(s) + side * (track.half(s) + out);
    const model = Math.floor(random() * BOULDERS.length);
    const size = 0.7 + random() * 1.3;
    put(model, x, s, size, 0.12);
    if (random() < 0.5) {
      // a smaller one next to it
      const other = Math.floor(random() * BOULDERS.length);
      const otherX = x + (random() - 0.5) * 4 + side * 1.5;
      put(other, otherX, s + (random() - 0.5) * 4, size * 0.55, 0.1);
    }
  }
  for (let s = 150; s < def.length - 40; s += 74) {
    if (random() > 0.5 * def.rocks) {
      continue;
    }
    const leftIsSteeper = def.sides[0] > def.sides[1];
    const side = leftIsSteeper || random() < 0.25 ? -1 : 1;
    const model = BOULDERS.length + Math.floor(random() * FACES.length);
    put(model, track.centre(s) + side * (track.half(s) + 15 + random() * 16), s, 0.7 + random() * 0.8, 1.1);
  }

  MODELS.forEach((name, i) => {
    const model = findMesh(gltf.scene.getObjectByName(name)!);
    const mesh = new THREE.InstancedMesh(
      model.geometry,
      rockMaterial(model.material as THREE.MeshStandardMaterial),
      Math.max(1, placed[i].length),
    );
    mesh.count = placed[i].length;
    placed[i].forEach((matrix, k) => {
      mesh.setMatrixAt(k, matrix);
    });
    mesh.computeBoundingSphere();
    site.add(mesh);
  });
}

function findMesh(object: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  object.traverse((part) => {
    if ((part as THREE.Mesh).isMesh) {
      meshes.push(part as THREE.Mesh);
    }
  });
  return meshes[0];
}

/** Bare rock with snow lying on everything that points up. */
function rockMaterial({ map, normalMap }: THREE.MeshStandardMaterial) {
  return patch(new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.92, color: 0xc9ccd2 }), {
    sun: 'cloudShade(vWPos)',
    vertHead: 'varying vec3 vWN;',
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>\n vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);`,
    },
    fragHead: 'varying vec3 vWN; float gS;',
    frag: {
      '#include <color_fragment>': `{ float n=vnoise(vWPos.xz*2.1+vWPos.y)*.6+vnoise(vWPos.xz*7.)*.4; gS=smoothstep(.42,.74,vWN.y+(n-.5)*.75); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.91,.95),gS); }`,
      '#include <normal_fragment_maps>': `#include <normal_fragment_maps>\n normal=normalize(mix(normal,normalize((viewMatrix*vec4(normalize(vWN+vec3(0.,.8,0.)),0.)).xyz),gS));`,
    },
  });
}

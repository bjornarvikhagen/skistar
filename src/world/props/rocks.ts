import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch } from '../../gfx';
import { lighter } from '../lighter';
import { rng } from '../noise';
import { LENGTH } from '../pistes';
import type { Site } from './site';

/** The models in `rocks.glb`: boulders beside the piste, and rock faces further out. */
const BOULDERS = ['boulder_01', 'rock_07', 'rock_09'];
const FACES = ['rock_face_01', 'rock_face_02'];
const MODELS = [...BOULDERS, ...FACES];

/** How much of a rock's triangles are drawn, from how many times its own radius away. Furthest first. */
const DETAIL = [
  { from: 40, share: 0.1 },
  { from: 14, share: 0.35 },
  { from: 0, share: 1 },
];
/** Rocks this close are drawn even when they are off screen, because their shadow may not be. */
const SHADOW_REACH = 110;

interface Rock {
  matrix: THREE.Matrix4;
  bounds: THREE.Sphere;
}

/** Every rock on the mountain. Only those in sight are drawn, with less detail further away. */
export class Rocks {
  /** for each model its rocks, and one mesh for each level of `DETAIL` */
  private models: { rocks: Rock[]; levels: THREE.InstancedMesh[] }[];

  constructor(site: Site, gltf: GLTF) {
    this.models = placeRocks(site).map((matrices, i) => {
      const { geometry, material } = findMesh(gltf.scene.getObjectByName(MODELS[i])!);
      geometry.computeBoundingSphere();
      const rocks = matrices.map((matrix) => ({
        matrix,
        bounds: geometry.boundingSphere!.clone().applyMatrix4(matrix),
      }));
      const bare = rockMaterial(material as THREE.MeshStandardMaterial);
      const levels = DETAIL.map(({ share }) => {
        const shape = share < 1 ? lighter(geometry, share) : geometry;
        const mesh = new THREE.InstancedMesh(shape, bare, Math.max(1, rocks.length));
        mesh.frustumCulled = false; // `show` already did that, rock by rock
        site.add(mesh);
        return mesh;
      });
      return { rocks, levels };
    });
  }

  show(view: THREE.Frustum, cam: THREE.Vector3) {
    for (const { rocks, levels } of this.models) {
      const counts = levels.map(() => 0);
      for (const { matrix, bounds } of rocks) {
        const distance = bounds.center.distanceTo(cam);
        if (distance - bounds.radius > SHADOW_REACH && !view.intersectsSphere(bounds)) {
          continue;
        }
        const level = DETAIL.findIndex(({ from }) => distance >= from * bounds.radius);
        levels[level].setMatrixAt(counts[level]++, matrix);
      }
      levels.forEach((mesh, i) => {
        mesh.count = counts[i];
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
  }
}

/** Decides where the rocks go. Returns a list for each model. */
function placeRocks(site: Site) {
  const { mountain } = site;
  let random = rng(0);
  const placed: THREE.Matrix4[][] = MODELS.map(() => []);

  /** `sink` is how much of its size is buried. */
  const put = (model: number, x: number, s: number, size: number, sink: number) => {
    const isFace = model >= BOULDERS.length;
    const y = mountain.ground(x, s) - sink * size;
    const tiltX = (random() - 0.5) * 0.4;
    const towardsPiste = x < mountain.middle(x, s) ? Math.PI / 2 : -Math.PI / 2;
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

  mountain.pistes.forEach((piste, i) => {
    const { def } = piste;
    random = rng(def.seed + 7);
    /** Rocks don't lie on another run, under the lift or in the village. */
    const isFree = (x: number, s: number, room: number) =>
      mountain.edgeAt(x, s) > room && mountain.fromLift(x, s) > 9 && s < LENGTH - 30;

    for (let s = 90; s < LENGTH - 40; s += 13) {
      if (random() > 0.42 * def.rocks) {
        continue;
      }
      const side = random() < 0.5 ? -1 : 1;
      const out = 2.5 + random() * random() * 34;
      const x = piste.centre(s) + side * (piste.half(s) + out);
      const model = Math.floor(random() * BOULDERS.length);
      const size = 0.7 + random() * 1.3;
      const hasNeighbour = random() < 0.5;
      const other = Math.floor(random() * BOULDERS.length);
      const otherX = x + (random() - 0.5) * 4 + side * 1.5;
      const otherS = s + (random() - 0.5) * 4;
      if (isFree(x, s, 2)) {
        put(model, x, s, size, 0.12);
      }
      if (hasNeighbour && isFree(otherX, otherS, 1.5)) {
        put(other, otherX, otherS, size * 0.55, 0.1);
      }
    }
    for (let s = 150; s < LENGTH - 60; s += 74) {
      if (random() > 0.5 * def.rocks) {
        continue;
      }
      // rock faces belong on the steep side: up towards the ridge, or in the woods between the runs
      const side = i === 0 ? 1 : random() < 0.75 ? 1 : -1;
      const x = piste.centre(s) + side * (piste.half(s) + 15 + random() * 16);
      const model = BOULDERS.length + Math.floor(random() * FACES.length);
      const size = 0.7 + random() * 0.8;
      if (isFree(x, s, 11)) {
        put(model, x, s, size, 1.1);
      }
    }
  });

  return placed;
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

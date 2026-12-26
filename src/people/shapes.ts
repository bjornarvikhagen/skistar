import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { tex } from '../gfx';
import type { Head } from '../skier/model';
import { LOOKS } from './looks';
import looks from './looks.json';

/*
 * Reads people.glb, made by tools/rider/9_people.py from MakeHuman's CC0 shapes. To keep the download small it holds
 * whole numbers: places reach from -SMALL to SMALL metres.
 */
const SMALL = 0.5;

export type Heads = Head[];

/** Turns the small numbers back into normal ones. */
function unpack(source: THREE.BufferGeometry) {
  const read = (name: string, size: number, scale: number) => {
    const from = source.attributes[name];
    if (!from) {
      return null;
    }
    const out = new Float32Array(from.count * size);
    for (let i = 0; i < from.count; i++) {
      for (let k = 0; k < size; k++) {
        out[i * size + k] = from.getComponent(i, k) * scale;
      }
    }
    return new THREE.BufferAttribute(out, size);
  };
  const g = new THREE.BufferGeometry();
  const wanted: [string, string, number, number][] = [
    ['position', 'position', 3, SMALL / 32767],
    ['normal', 'normal', 3, 1 / 127],
    ['uv', 'uv', 2, 1 / 65535],
    ['color', 'color', 3, 2 / 127],
    ...['blink', 'talk', 'mug', 'open'].map((name): [string, string, number, number] => [
      `_${name}`,
      name,
      3,
      SMALL / 32767,
    ]),
  ];
  for (const [from, to, size, scale] of wanted) {
    const attribute = read(from, size, scale);
    if (attribute) {
      g.setAttribute(to, attribute);
    }
  }
  g.setIndex(source.index);
  return g;
}

/** Fetches the heads and hands of everyone in `LOOKS`, in that order. */
export async function loadHeads(): Promise<Heads> {
  const file = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}assets/people.glb`);
  const shapes: Record<string, THREE.BufferGeometry> = {};
  file.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      shapes[o.name] = unpack((o as THREE.Mesh).geometry);
    }
  });
  const picture = (name: string) => tex(`people/${name}.webp`, { srgb: true });
  return LOOKS.map(({ head, eyes, female }) => {
    const { name, hair, skin, neck } = looks.find((look) => look.name === head)!;
    // all faces are the same net of points, so they share everything but the places
    const face = shapes[`face_${name}`];
    for (const shared of ['uv', 'blink', 'talk']) {
      face.setAttribute(shared, shapes.face.attributes[shared]);
    }
    face.setIndex(shapes.face.index);
    const strands = tex(`people/${hair}.webp`, { repeat: false });
    return {
      shapes: {
        face,
        eyes: shapes[`eyes_${name}`],
        hair: shapes[`hair_${name}`],
        brows: shapes[`brow_${name}`],
        handL: shapes.handL,
        handR: shapes.handR,
      },
      maps: {
        skin: picture(name),
        eyes: eyes === 'brown' ? tex('rider/eye_col.webp', { srgb: true }) : picture(`eye_${eyes}`),
        hair: strands,
        brows: picture(female ? 'brows_f' : 'brows_m'),
      },
      tone: new THREE.Color().setRGB(skin[0], skin[1], skin[2], THREE.SRGBColorSpace),
      neck,
    };
  });
}

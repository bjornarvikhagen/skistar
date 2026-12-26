import * as THREE from 'three';
import { patch } from '../../gfx';
import { LENGTH } from '../pistes';
import type { Site } from './site';

const HALF_WIDTH = 9.5;
const HEIGHT = 6.2;

/** The inflated arches over the finish lines, breathing to the beat. */
export function addFinishArches(site: Site) {
  const path = [new THREE.Vector3(-HALF_WIDTH, -0.8, 0)];
  for (let i = 0; i <= 14; i++) {
    const angle = Math.PI * (1 - i / 14);
    // powers below 1 make the round arch squarer
    const across = Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** 0.55;
    path.push(new THREE.Vector3(across * HALF_WIDTH, 1.6 + Math.sin(angle) ** 0.6 * (HEIGHT - 1.6), 0));
  }
  path.push(new THREE.Vector3(HALF_WIDTH, -0.8, 0));
  const shape = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 120, 0.85, 28);
  const cloth = patch(new THREE.MeshPhysicalMaterial({ map: banner(), roughness: 0.42, clearcoat: 0.25 }), {
    vert: {
      '#include <begin_vertex>':
        '#include <begin_vertex>\n transformed+=normal*(.03*uBeat+.02*sin(uTime*2.+position.x));',
    },
  });
  for (const piste of site.mountain.pistes) {
    const arch = new THREE.Mesh(shape, cloth);
    arch.position.copy(site.spot(piste.centre(LENGTH), LENGTH));
    site.add(arch);
  }
}

/** Wraps around the tube: stripes at both ends, and the word twice so it reads from both directions. */
function banner() {
  const [width, height] = [4096, 512];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#f4553a';
  draw.fillRect(0, 0, width, height);
  for (let i = 0; i < 8; i++) {
    draw.fillStyle = i % 2 ? '#fff4e0' : '#ffc22e';
    draw.fillRect(i < 4 ? 220 + i * 130 : 3360 + (i - 4) * 130, 0, 65, height);
  }
  draw.fillStyle = '#fff8ec';
  draw.font = '900 190px "Anybody Variable", sans-serif';
  draw.textAlign = 'center';
  draw.textBaseline = 'middle';
  for (const y of [height / 4, (height * 3) / 4]) {
    draw.fillText('FINISH', width / 2, y);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

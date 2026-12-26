import * as THREE from 'three';
import { patch } from '../../gfx';
import { LENGTH } from '../pistes';
import { COLOURS, type Site } from './site';

const FLAGS = 45;

/** A sagging rope with little flags between two poles. */
export function addBunting(site: Site, from: THREE.Vector3, to: THREE.Vector3) {
  const middle = from.clone().lerp(to, 0.5);
  middle.y -= 1.6;
  const curve = new THREE.QuadraticBezierCurve3(from, middle, to);
  site.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.012, 5), site.steel));
  for (const end of [from, to]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6, 10), site.wood);
    pole.position.set(end.x, end.y - 2.8, end.z);
    site.add(pole);
  }

  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.24, 0, 0, 0.24, 0, 0, 0, -0.55, 0], 3),
  );
  triangle.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1], 2)); // only the tip waves
  triangle.setIndex([0, 2, 1]);
  const cloth = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), {
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>
        { vec3 o=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; float w=uTime*6.+o.x*1.7; transformed.z+=sin(w)*uv.x*(.12+.10*uBeat); transformed.x+=cos(w*.7)*uv.x*.05; }`,
    },
  });
  const colours = [...COLOURS, '#fff4e0', '#ff8fa8'].map((colour) => new THREE.Color(colour));
  const flags = new THREE.InstancedMesh(triangle, cloth, FLAGS);
  for (let i = 0; i < FLAGS; i++) {
    flags.setMatrixAt(i, new THREE.Matrix4().setPosition(curve.getPoint((i + 1) / (FLAGS + 1))));
    flags.setColorAt(i, colours[i % colours.length]);
  }
  site.add(flags);
}

/** Bunting across the starts and finishes. */
export function addStartsAndFinishes(site: Site) {
  for (const piste of site.mountain.pistes) {
    for (const s of [14, LENGTH + 22]) {
      const x = piste.centre(s);
      addBunting(site, site.spot(x - 13, s, 5), site.spot(x + 13, s, 5));
    }
  }
}

import * as THREE from 'three';
import { patch, tex } from '../../gfx';
import type { Jump } from '../mountain';
import { addPennant } from './flags';
import { COLOURS, type Site } from './site';

const COLUMNS = 20;
const ROWS = 44;

/** The jumps: groomed on top with blue dye along the edges, shovelled snow on the sides. */
export function addKickers(site: Site) {
  const material = kickerMaterial();
  for (const jump of site.mountain.jumps) {
    site.add(new THREE.Mesh(kickerGeometry(site, jump), material));
    if (jump.w < 2) {
      continue; // the ramps of the park
    }
    for (const side of [-1, 1]) {
      const x = jump.x + side * (jump.w / 2 + 0.7);
      addPennant(site, x, jump.s - 0.5, 2.3 + jump.size * 0.4, COLOURS[jump.size]);
    }
  }
}

function kickerGeometry({ mountain }: Site, jump: Jump) {
  const position: number[] = [];
  const normal: number[] = [];
  /** -1 to 1 across, 0 to 1 along, and 1 on the riding surface or 0 on the sides */
  const place: number[] = [];
  const index: number[] = [];
  const heightAt = (x: number, along: number) =>
    mountain.ground(x, jump.s - jump.len + along * jump.len) + jump.h * along ** jump.curve;

  // the riding surface, a finger above the snow
  for (let row = 0; row <= ROWS; row++) {
    const along = row / ROWS;
    const s = jump.s - jump.len + along * jump.len;
    const steepness = (jump.h * jump.curve * along ** (jump.curve - 1)) / jump.len;
    for (let column = 0; column <= COLUMNS; column++) {
      const x = jump.x + (column / COLUMNS - 0.5) * jump.w;
      position.push(x, heightAt(x, along) + 0.015 * Math.min(1, row / 4), -s);
      const e = 0.2;
      const dx = (mountain.ground(x + e, s) - mountain.ground(x - e, s)) / (2 * e);
      const ds = (mountain.ground(x, s + e) - mountain.ground(x, s - e)) / (2 * e) + steepness;
      normal.push(...new THREE.Vector3(-dx, 1, ds).normalize());
      place.push((column / COLUMNS) * 2 - 1, along, 1);
      if (row < ROWS && column < COLUMNS) {
        const a = row * (COLUMNS + 1) + column;
        const b = a + COLUMNS + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  // shovelled flanks and face, slightly splayed
  const addSide = (
    points: number,
    edge: (t: number) => [x: number, along: number],
    outX: number,
    outZ: number,
  ) => {
    const first = position.length / 3;
    for (let i = 0; i < points; i++) {
      const [x, along] = edge(i / (points - 1));
      const s = jump.s - jump.len + along * jump.len;
      const footX = x + outX * 0.55;
      const footS = s - outZ * 0.55;
      position.push(x, heightAt(x, along) + 0.015, -s);
      position.push(footX, mountain.ground(footX, footS) - 0.2, -footS);
      for (let k = 0; k < 2; k++) {
        normal.push(outX * 0.85, 0.5, outZ * 0.85);
        place.push(0, 0, 0);
      }
      if (i < points - 1) {
        const a = first + i * 2;
        // both ways round, so it shows from either side
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  };
  for (const side of [-1, 1]) {
    addSide(30, (t) => [jump.x + (side * jump.w) / 2, t], side, 0);
  }
  addSide(12, (t) => [jump.x + (t - 0.5) * jump.w, 1], 0, -1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('k', new THREE.Float32BufferAttribute(place, 3));
  geometry.setIndex(index);
  return geometry;
}

/** `k` in the shader is the attribute `place` above. */
function kickerMaterial() {
  return patch(new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.75 }), {
    uniforms: { tS: { value: tex('snow_rough.jpg') } },
    vertHead: 'attribute vec3 k; varying vec3 vK; varying vec3 vWN;',
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vK=k; vWN=normal;' },
    sun: 'cloudShade(vWPos)',
    fragHead: 'varying vec3 vK; varying vec3 vWN; uniform sampler2D tS;',
    frag: {
      '#include <color_fragment>': /* glsl */ `// blue dye marks the run-in, sprayed by hand
          float n=vnoise(vWPos.xz*9.)*.5+vnoise(vWPos.xz*31.)*.5; float edge=abs(abs(vK.x)-.86); float ln=smoothstep(.055,.02,edge+(n-.5)*.05);
          float lip=smoothstep(.045,.02,abs(vK.y-.955)+(n-.5)*.03); float d=vK.z>.5?max(ln,lip):0.; diffuseColor.rgb*=vK.z>.5?1.:.80+.2*smoothstep(.25,.7,vnoise(vWPos.xy*vec2(2.2,5.)+vWPos.z*2.2)*.6+n*.4); diffuseColor.rgb=mix(diffuseColor.rgb*.96,vec3(.10,.38,.86),d*(.62+.3*n));`,
      '#include <normal_fragment_maps>': `{ vec3 t=texture2D(tS,vWPos.xz*.4+vWPos.y*.3).xyz*2.-1.; float u=vK.x*26.; float cord=sin(u*6.2831)*(1.-smoothstep(.2,.5,fwidth(u)))*vK.z; vec3 t2=texture2D(tS,vec2(vWPos.x+vWPos.z,vWPos.y)*.55).xyz*2.-1.; float fl=1.-vK.z; vec3 N=normalize(vWN+vec3(t.x*.12+cord*.22+t2.x*fl*.7,t2.y*fl*.7,t.y*.12+t2.x*fl*.5)); normal=normalize((viewMatrix*vec4(N,0.)).xyz); }`,
    },
  });
}

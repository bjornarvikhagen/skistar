import * as THREE from 'three';
import { patch } from '../gfx';
import { clamp } from '../math';
import { GRIP, type Side } from './rig';

/** One ski: sidecut outline swept along a rockered profile. Toe points to -z. */
function skiGeometry() {
  const slices = 60;
  const length = 1.74;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // t runs from 0 at the tail to 1 at the tip
  const halfWidth = (t: number) => {
    const waist = 0.045 + 0.014 * (Math.abs(t - 0.46) / 0.5) ** 2 * (t > 0.46 ? 1.25 : 1);
    const roundEnds = Math.min(
      1,
      Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.9) / 0.1) ** 2)),
      Math.sqrt(Math.max(0, 1 - Math.max(0, (0.05 - t) / 0.05) ** 2.4)),
    );
    return Math.max(waist * roundEnds, 0.002);
  };
  const rocker = (t: number) =>
    0.13 * Math.max(0, (t - 0.82) / 0.18) ** 2.1 + 0.06 * Math.max(0, (0.12 - t) / 0.12) ** 2;
  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const w = halfWidth(t);
    const y = rocker(t);
    const z = 0.8 - t * length;
    const thickness = 0.016 * (0.45 + 0.55 * Math.sin(Math.PI * clamp(t * 0.96 + 0.02, 0, 1)));
    // x, y and which part of the top sheet; above 1 is the base
    const ring: [number, number, number][] = [
      [-w, y, 0],
      [-w * 0.93, y + thickness, 0.02],
      [0, y + thickness * 1.12, 0.5],
      [w * 0.93, y + thickness, 0.98],
      [w, y, 1],
      [0, y, 2],
    ];
    for (const [x, yy, u] of ring) {
      pos.push(x, yy, z);
      uv.push(u, t);
    }
    if (i < slices) {
      for (let k = 0; k < ring.length; k++) {
        const a = i * ring.length + k;
        const b = i * ring.length + ((k + 1) % ring.length);
        const c = a + ring.length;
        const d = b + ring.length;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  return g;
}
const SKI = skiGeometry();

/** Three colours and a pattern: 0 sunrise, 1 stripe, 2 blocks, 3 waves. */
export function skiMaterial() {
  const uniforms = {
    cA: { value: new THREE.Color() },
    cB: { value: new THREE.Color() },
    cC: { value: new THREE.Color() },
    uPat: { value: 0 },
  };
  const material = patch(
    new THREE.MeshPhysicalMaterial({
      roughness: 0.25,
      clearcoat: 0.7,
      clearcoatRoughness: 0.15,
      side: THREE.DoubleSide,
    }),
    {
      uniforms,
      vertHead: 'varying vec2 vU;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vU=uv;' },
      fragHead: 'varying vec2 vU; uniform vec3 cA,cB,cC; uniform float uPat;',
      frag: {
        '#include <color_fragment>': /* glsl */ `
        float u=vU.x-.5,t=vU.y; vec3 c=cA;
        if(vU.x>1.01) c=vec3(.03);
        else if(uPat<.5){ float r=length(vec2(u*.10,(t-.80)*1.74)); float k=floor(r/.022); if(t>.55) c=k<1.?cC:(k<8.?(mod(k,2.)<1.?cC:cB):cA); if(t<.25&&fract(t*24.)<.5) c=cB; }
        else if(uPat<1.5){ float q=u+(t-.5)*1.; c=(abs(u)<.09)?cB:cA; if(t>.72&&t<.82) c=cC; if(t>.84&&t<.86) c=cB; }
        else if(uPat<2.5){ vec2 k=floor(vec2(vU.x*2.,t*30.)); c=mod(k.x+k.y,2.)<1.?cA:(t>.6||t<.3?cB:cA); if(t>.66&&t<.7) c=cC; }
        else { float q=sin(t*44.)*.28; c=abs(u-q)<.13?cB:(abs(u+q)<.10?cC:cA); }
        diffuseColor.rgb=c;`,
      },
    },
  );
  return { material, uniforms };
}

/** Both skis with their bindings. */
export function makeSkis(topSheet: THREE.Material, shadows: boolean) {
  const metal = patch(new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.4, metalness: 0.5 }));
  const part = (size: [number, number, number], y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), metal);
    mesh.position.set(0, y, z);
    mesh.castShadow = shadows;
    return mesh;
  };
  return [0, 1].map(() => {
    const ski = new THREE.Mesh(SKI, topSheet);
    ski.castShadow = ski.receiveShadow = shadows;
    return new THREE.Group().add(
      ski,
      part([0.062, 0.02, 0.3], 0.026, -0.05), // plate
      part([0.07, 0.034, 0.07], 0.045, -0.225), // toe piece
      part([0.062, 0.05, 0.075], 0.052, 0.125), // heel piece
    );
  });
}

/** Poles for the left and right hand. They run through the closed gloves, so they hang from the hand bones. */
export function makePoles(shadows: boolean): Record<Side, THREE.Group> {
  const shaft = patch(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.32, metalness: 0.75 }));
  const rubber = patch(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }));
  const pole = (side: Side) => {
    const group = new THREE.Group();
    group.position.copy(GRIP[side].at);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), GRIP[side].along);
    const part = (top: number, bottom: number, length: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 14), material);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.z = z;
      mesh.castShadow = shadows;
      group.add(mesh);
    };
    part(0.015, 0.014, 0.17, 0, rubber); // grip
    part(0.021, 0.017, 0.022, -0.09, rubber); // its head
    part(0.0045, 0.0085, 0.98, 0.57, shaft);
    part(0.042, 0.03, 0.012, 1.0, rubber); // basket
    return group;
  };
  return { L: pole('L'), R: pole('R') };
}

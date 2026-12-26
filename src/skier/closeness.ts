import * as THREE from 'three';
import type { BoneName, Rig } from './rig';

/** Something round that keeps light away from what is next to it: from one point to another, with a radius. */
interface Capsule {
  from: BoneName;
  to: BoneName;
  radius: number;
  /** moves both ends, in the space of their bones */
  shift?: [x: number, y: number, z: number];
}
const LIMBS = (['L', 'R'] as const).flatMap((side): Capsule[] => [
  { from: `arm${side}`, to: `fore${side}`, radius: 0.062 },
  { from: `fore${side}`, to: `hand${side}`, radius: 0.055 },
  { from: `thigh${side}`, to: `shin${side}`, radius: 0.1 },
  { from: `shin${side}`, to: `foot${side}`, radius: 0.085 },
]);
const CAPSULES: Capsule[] = [
  { from: 'pelvis', to: 'spine', radius: 0.14 },
  { from: 'spine', to: 'chest', radius: 0.15 },
  { from: 'head', to: 'head', radius: 0.125, shift: [0, 0.2, 0] },
  { from: 'spine', to: 'chest', radius: 0.12, shift: [0, 0.02, 0.2] }, // the pack
  ...LIMBS,
];

/**
 * Soft shade where parts of the body come close to each other, such as under the arms and below the helmet. Sunlight has
 * real shadows; this is for the light that comes from everywhere.
 */
export class Closeness {
  readonly uniforms = {
    /** xyz and radius */
    uFrom: { value: CAPSULES.map(({ radius }) => new THREE.Vector4(0, 0, 0, radius)) },
    uTo: { value: CAPSULES.map(() => new THREE.Vector3()) },
  };

  /** Call right before drawing, when everything is in its place. */
  update(rig: Rig) {
    const at = new THREE.Vector3();
    CAPSULES.forEach(({ from, to, shift = [0, 0, 0] }, i) => {
      at.set(...shift).applyMatrix4(rig.bone(from).matrixWorld);
      this.uniforms.uFrom.value[i].set(at.x, at.y, at.z, CAPSULES[i].radius);
      this.uniforms.uTo.value[i].set(...shift).applyMatrix4(rig.bone(to).matrixWorld);
    });
  }
}

/** Shader function: how much light from around still reaches a point, 0 to 1. */
export const CLOSENESS = /* glsl */ `
uniform vec4 uFrom[${CAPSULES.length}]; uniform vec3 uTo[${CAPSULES.length}];
float openness(vec3 p, vec3 n){
  float open=1.;
  for(int i=0;i<${CAPSULES.length};i++){
    vec3 along=uTo[i]-uFrom[i].xyz, d=p-uFrom[i].xyz;
    vec3 to=along*clamp(dot(d,along)/max(dot(along,along),1e-6),0.,1.)-d;
    float l=max(length(to),uFrom[i].w);
    // the share of the view that a ball of this size covers; a surface doesn't shade itself, since it faces away
    open*=1.-.85*clamp(dot(n,to)/l+.12,0.,1.)*uFrom[i].w*uFrom[i].w/(l*l);
  }
  return open;
}`;

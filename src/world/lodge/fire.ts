import * as THREE from 'three';
import { patch } from '../../gfx';
import { HEARTH } from './plan';

const FLAMES = /* glsl */ `
float rising(vec2 p){ return vnoise(p)*.55+vnoise(p*2.1+7.)*.3+vnoise(p*4.3+3.)*.15; }
vec4 flames(vec2 uv, float layer){
  float t=uTime*1.55+layer*19.;
  float x=(uv.x-.5)*2.;
  // tongues lean and lick more the higher they get
  x+=(rising(vec2(uv.x*2.6+layer*5.,uv.y*1.7-t))-.5)*(.25+uv.y*1.15);
  float tongues=rising(vec2(x*3.1+layer*11.,uv.y*1.25-t*1.25));
  float height=(1.-x*x*1.15)*(.42+.75*tongues);
  float body=smoothstep(0.,.34,height-uv.y)*smoothstep(0.,.06,uv.y+.02);
  float hot=smoothstep(.08,.62,height-uv.y);
  vec3 col=mix(vec3(1.,.13,.015),vec3(1.,.42,.07),smoothstep(0.,.55,body));
  col=mix(col,vec3(1.,.74,.32),hot*hot);
  float sparks=0.;
  for(int i=0;i<3;i++){ float k=float(i)+layer*3.; float life=fract(uTime*(.42+.09*k)+hash1(vec2(k,3.)));
    float round_=floor(uTime*(.42+.09*k)+hash1(vec2(k,3.)));
    vec2 at=vec2(.5+(hash1(vec2(k,round_))-.5)*.5+.05*sin(life*9.+k),life*.95);
    sparks+=smoothstep(.011,.004,length((uv-at)*vec2(1.2,1.)))*(1.-life); }
  return vec4(col*body*(1.6+3.2*hot)+vec3(1.,.45,.12)*sparks*6.,1.);
}`;

/** For shapes with `uv` from 0 to 1 over a sheet of flames, and `layer`, a number that makes each sheet burn differently. */
export function flameMaterial() {
  return patch(
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
    {
      vertHead: 'attribute float layer; varying vec3 vFlame;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\nvFlame=vec3(uv,layer);' },
      fragHead: `varying vec3 vFlame;\n${FLAMES}`,
      frag: { '#include <opaque_fragment>': 'gl_FragColor=flames(vFlame.xy,vFlame.z);' },
    },
  );
}

/** Flames on three sheets behind each other, which gives them some depth when you walk past. */
export function makeFire() {
  const material = flameMaterial();
  // one shape: the sheets stand from the front to the back of the hearth
  const sheets = [
    { width: 0.82, height: 0.66, z: 0.2, x: -0.05 },
    { width: 1.1, height: 0.9, z: 0.36, x: 0 },
    { width: 0.86, height: 0.8, z: 0.5, x: 0.08 },
  ];
  const position: number[] = [];
  const uv: number[] = [];
  const layer: number[] = [];
  sheets.forEach(({ width, height, x, z }, i) => {
    for (const [u, v] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      position.push(x + (u - 0.5) * width, 0.38 + v * height, HEARTH.front + z);
      uv.push(u, v);
      layer.push(i);
    }
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1));
  const fire = new THREE.Mesh(shape, material);
  fire.name = 'fire';
  fire.renderOrder = 1;
  return fire;
}

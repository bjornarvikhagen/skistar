import * as THREE from 'three';
import { INDOORS, LIGHT_ROOM, ROOM } from './indoors';
import { LAMPLIGHT, LAMPS_ON, NIGHT_LIGHTS } from './lamplight';

/** Uniforms shared by every material, so light, haze and music stay in step. */
export const U = {
  uTime: { value: 0 },
  uBeat: { value: 0 },
  uSun: { value: new THREE.Vector3(0.5, 0.6, -0.6).normalize() },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSky: { value: new THREE.Color(1, 1, 1) },
  uFog: { value: new THREE.Color(0.7, 0.8, 1) },
  uFogSun: { value: new THREE.Color(1, 0.9, 0.7) },
  uFogDen: { value: 0.0009 },
  /** 0 by day, 1 at night; 0 for a blue sky, 1 for a grey one; how thick it snows, 0 to 1 */
  uNight: { value: 0 },
  uCloud: { value: 0 },
  uSnowing: { value: 0 },
  /** the hips of the skier in front, and the middles and directions of the two skis: they keep skylight off the snow */
  uBody: { value: new THREE.Vector3(0, -1e4, 0) },
  uSkis: { value: [new THREE.Vector3(0, -1e4, 0), new THREE.Vector3(0, -1e4, 0)] },
  uSkiAlong: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] },
  ...ROOM,
  ...NIGHT_LIGHTS,
};

const HEAD = /* glsl */ `
uniform float uTime, uBeat, uFogDen;
uniform vec3 uSun, uSunCol, uSky, uFog, uFogSun;
varying vec3 vWPos;
float hash1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 hash3(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash1(i),hash1(i+vec2(1,0)),f.x),mix(hash1(i+vec2(0,1)),hash1(i+vec2(1,1)),f.x),f.y); }
float cloudShade(vec3 w){ vec2 p=w.xz*.0045+vec2(uTime*.012,uTime*.005);
  return mix(.45,1.,smoothstep(.2,.52,vnoise(p)*.65+vnoise(p*2.7)*.35)); }
vec3 haze(vec3 col, vec3 wpos){
  vec3 v=wpos-cameraPosition; float d=length(v); v/=max(d,1e-3);
  float toSun=pow(max(dot(v,uSun),0.),6.);
  float f=1.-exp(-pow(d*uFogDen,1.35));
  return mix(col, mix(uFog,uFogSun,toSun), f);
}`;

type Swap = Record<string, string>;
export interface Patch {
  uniforms?: Record<string, THREE.IUniform>;
  vertHead?: string;
  vert?: Swap;
  fragHead?: string;
  frag?: Swap;
  /** glsl expression multiplying direct sunlight */
  sun?: string;
}

function swap(src: string, s: Swap = {}) {
  for (const [k, v] of Object.entries(s)) {
    if (!src.includes(k)) {
      throw new Error(`shader anchor missing: ${k}`);
    }
    src = src.replace(k, v);
  }
  return src;
}

/** Extends a built-in material: haze, the light of the lodge and shared uniforms for all, plus whatever the caller adds. */
export function patch<T extends THREE.Material>(mat: T, p: Patch = {}): T {
  // same shader text, same program: only the uniforms differ
  const id = JSON.stringify([p.vertHead, p.vert, p.fragHead, p.frag, p.sun]);
  mat.customProgramCacheKey = () => id;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, p.uniforms);
    let v = swap(sh.vertexShader, p.vert);
    v = v.replace('#include <common>', `#include <common>\n${HEAD}\n${p.vertHead ?? ''}`);
    v = v.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      { vec4 wp_=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp_=instanceMatrix*wp_;
        #endif
        vWPos=(modelMatrix*wp_).xyz; }`,
    );
    let f = sh.fragmentShader;
    if (p.sun) {
      const lights = THREE.ShaderChunk.lights_fragment_begin.replaceAll(
        'RE_Direct( directLight,',
        `directLight.color *= (${p.sun}); RE_Direct( directLight,`,
      );
      f = f.replace('#include <lights_fragment_begin>', lights);
    }
    f = swap(f, p.frag);
    f = f.replace('#include <common>', `#include <common>\n${HEAD}\n${p.fragHead ?? ''}`);
    f = f.replace('void main() {', `${INDOORS}\n${LAMPLIGHT}\nvoid main() {`);
    f = f.replace('vec3 totalDiffuse =', `${LAMPS_ON}\n${LIGHT_ROOM}`);
    f = f.replace(
      '#include <opaque_fragment>',
      '#include <opaque_fragment>\n gl_FragColor.rgb=max(haze(gl_FragColor.rgb,vWPos),0.); // never less than dark',
    );
    sh.vertexShader = v;
    sh.fragmentShader = f;
  };
  return mat;
}

interface TextureOptions {
  /** true for colours; leave it out for data such as normals */
  srgb?: boolean;
  repeat?: boolean;
  /** false for textures made for a GLTF model */
  flip?: boolean;
}
const loader = new THREE.TextureLoader();
const loaded = new Map<string, THREE.Texture>();

/** A texture from `public/assets`. Asking for the same one again returns the same object, so never dispose it. */
export function tex(name: string, { srgb = false, repeat = true, flip = true }: TextureOptions = {}) {
  const key = JSON.stringify([name, srgb, repeat, flip]);
  const known = loaded.get(key);
  if (known) {
    return known;
  }
  const texture = loader.load(`${import.meta.env.BASE_URL}assets/${name}`);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  }
  texture.anisotropy = 8;
  texture.flipY = flip;
  loaded.set(key, texture);
  return texture;
}

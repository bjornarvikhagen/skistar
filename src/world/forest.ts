import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { U, patch, tex, smooth } from '../gfx';
import { rng } from './noise';
import type { Terrain } from './terrain';
import type { Track } from './track';

export interface Tree { x: number; y: number; z: number; r: number; k: number; kind: number; height: number }
const HEIGHT = [13, 10, 8, 4.6], RADIUS = [0.34, 0.3, 0.26, 0.2];
const NEAR0 = 24, NEAR1 = 33, MAX_NEAR = 70;

/** shared by the visible billboard and its shadow: which of the 8 photographed sides faces the viewer */
const CARD = /* glsl */ `
attribute vec4 inst; attribute vec3 look; varying vec2 vCard; varying float vFade; varying vec3 vR; varying vec3 vF; varying float vTint;
vec3 placeCard(vec3 toEye){
  float H=look.y; vec2 f=normalize(toEye.xz); vec3 R=vec3(-f.y,0.,f.x)*-1.;
  vR=R; vF=vec3(f.x,0.,f.y);
  float az=atan(f.x,f.y)-look.x; float side=mod(floor(az/.7853982+.5),8.);
  vCard=vec2((side+uv.x)/8.,1.-(look.z+1.-uv.y)/4.);
  float h=H*1.06*inst.w; vec3 p=inst.xyz+R*(position.x*h*.5);
  p.y+=(uv.y-.5)*h+H*.5*inst.w; return p; }`;

export class Forest {
  group = new THREE.Group();
  trees: Tree[] = [];
  private near: { twig: THREE.InstancedMesh; bark: THREE.InstancedMesh; n: number }[] = [];
  private tick = 0;
  private buckets = new Map<number, Tree[]>();

  constructor(track: Track, terrain: Terrain, gltf: GLTF, sun: THREE.Vector3) {
    this.plant(track);
    for (const t of this.trees) terrain.shade(t.x, -t.z, t.height, t.height * 0.17, sun);
    for (const t of this.trees) { const b = Math.floor(-t.z / 20); (this.buckets.get(b) ?? this.buckets.set(b, []).get(b)!).push(t); }

    // --- close up: real branches ---
    const fade = `float hh=hash1(floor(gl_FragCoord.xy)+.5); if(hh<vFade) discard;`;
    const vertHead = `varying float vFade; varying float vSky; varying vec3 vWN; varying float vTint;`;
    const vert = { '#include <begin_vertex>': /* glsl */ `#include <begin_vertex>
      { vec3 o=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vFade=smoothstep(${NEAR0}.,${NEAR1}.,distance(o,cameraPosition)); vTint=hash1(o.xz);
        float sw=position.y*position.y*.00035+length(position.xz)*.008; transformed.x+=sin(uTime*1.3+o.x+position.y*.4)*sw; transformed.z+=cos(uTime*1.1+o.z)*sw;
        #ifdef USE_COLOR
          vSky=color.r;
        #endif
        vWN=normalize(mat3(instanceMatrix)*normal); }` };
    const twigTex = tex('twig.webp', { srgb: true, repeat: false, flip: false });
    const twig = patch(new THREE.MeshStandardMaterial({ map: twigTex, vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: true, transparent: false }), {
      vertHead, vert, fragHead: `varying float vFade; varying float vSky; varying vec3 vWN; varying float vTint;`, sun: 'cloudShade(vWPos)',
      frag: {
        '#include <color_fragment>': '',
        '#include <alphatest_fragment>': /* glsl */ `${fade}
          { float a=diffuseColor.a; vec2 tx=vMapUv*1024.; float lod=.5*log2(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx))));
            a*=1.+max(lod,0.)*.28; diffuseColor.a=clamp((a-.42)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.02) discard; }
          float lump=vnoise(vWPos.xz*2.3+vWPos.y*1.7)*.6+vnoise(vWPos.xy*6.)*.4;
          float snow=smoothstep(.62,1.02,vSky*.95+lump*.62)*(gl_FrontFacing==(vWN.y>0.)?1.:.55);
          diffuseColor.rgb=mix(diffuseColor.rgb*mix(vec3(.70,.84,.74),vec3(.92,.98,.82),vTint)*(.35+.65*vSky),vec3(.88,.91,.95),snow);`,
        // needles scatter light: bend card normals towards the shape of the whole tree
        '#include <normal_fragment_maps>': `{ vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); normal=normalize(mix(normal,up,.42)); }`,
      },
    });
    const bark = patch(new THREE.MeshStandardMaterial({ map: tex('bark_col.jpg', { srgb: true }), normalMap: tex('bark_nrm.jpg'), roughness: 0.95 }), {
      vertHead, vert, fragHead: 'varying float vFade;', frag: { '#include <alphatest_fragment>': fade } });
    for (let v = 0; v < 4; v++) {
      const g = (n: string) => (gltf.scene.getObjectByName(n) as THREE.Mesh).geometry;
      const mk = (geo: THREE.BufferGeometry, m: THREE.Material) => {
        const i = new THREE.InstancedMesh(geo, m, MAX_NEAR);
        i.frustumCulled = false; i.receiveShadow = true; i.count = 0; this.group.add(i); return i;
      };
      this.near.push({ twig: mk(g(`twig${v}`), twig), bark: mk(g(`bark${v}`), bark), n: 0 });
    }

    // --- distance: billboards, split along the track so off-screen ones are skipped ---
    const col = tex('trees_far.webp', { srgb: true, repeat: false }), nrm = tex('trees_far_nrm.jpg', { repeat: false });
    const alpha = /* glsl */ `vec4 t=texture2D(tCol,vCard); vec2 tx=vCard*2048.; float lod=.5*log2(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx))));
      float a=t.a*(1.+max(lod,0.)*.2);`;
    const cardMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.9, alphaToCoverage: true, side: THREE.DoubleSide }), {
      uniforms: { tCol: { value: col }, tNrm: { value: nrm } },
      vertHead: CARD, sun: 'cloudShade(vWPos)',
      vert: { '#include <begin_vertex>': /* glsl */ `vec3 transformed=placeCard(cameraPosition-inst.xyz); vTint=hash1(inst.xz);
        vFade=smoothstep(${NEAR0}.,${NEAR1}.,distance(inst.xyz,cameraPosition));` },
      fragHead: `uniform sampler2D tCol,tNrm; varying vec2 vCard; varying float vFade; varying vec3 vR,vF; varying float vTint; vec3 gN;`,
      frag: {
        '#include <map_fragment>': /* glsl */ `${alpha}
          float hh=hash1(floor(gl_FragCoord.xy)+.5); if(hh>=vFade) discard;
          diffuseColor.a=clamp((a-.42)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.02) discard;
          vec3 n=texture2D(tNrm,vCard).xyz; vec2 q=(n.xy-.5)*2.;
          gN=normalize(vR*q.x+vec3(0,1,0)*(q.y*.6+.55)+vF*sqrt(max(0.,1.-dot(q,q))));
          float white=smoothstep(.25,.6,min(t.r,t.b));
          diffuseColor.rgb=mix(t.rgb*mix(vec3(.70,.84,.74),vec3(.92,.98,.82),vTint)*mix(.62,1.12,smoothstep(.05,.75,n.z)),t.rgb,white);`,
        '#include <normal_fragment_maps>': `normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`,
      },
    });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    depth.onBeforeCompile = (sh) => {
      sh.uniforms.tCol = { value: col }; sh.uniforms.uSun = U.uSun;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uSun;\n${CARD}`)
        .replace('#include <begin_vertex>', 'vec3 transformed=placeCard(uSun);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tCol; varying vec2 vCard;')
        .replace('#include <map_fragment>', `${alpha} if(a<.45) discard;`);
    };
    const quad = new THREE.PlaneGeometry(1, 1);
    const groups = new Map<number, Tree[]>();
    for (const t of this.trees) { const b = Math.floor(-t.z / 80); (groups.get(b) ?? groups.set(b, []).get(b)!).push(t); }
    for (const list of groups.values()) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setAttribute('normal', quad.attributes.normal);
      g.instanceCount = list.length;
      g.setAttribute('inst', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((t) => [t.x, t.y, t.z, t.k])), 4));
      g.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((t) => [t.r, HEIGHT[t.kind], t.kind])), 3));
      const box = new THREE.Box3(); for (const t of list) { box.expandByPoint(new THREE.Vector3(t.x - 4, t.y - 1, t.z - 4)); box.expandByPoint(new THREE.Vector3(t.x + 4, t.y + 15, t.z + 4)); }
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, cardMat);
      m.castShadow = true; m.receiveShadow = false; m.customDepthMaterial = depth;
      this.group.add(m);
    }
  }

  private plant(t: Track) {
    const r = rng(t.def.seed + 99), cell = 4.6;
    for (let s = t.from + 6; s < t.def.length + 330; s += cell) {
      for (let d = -128; d < 128; d += cell) {
        const ss = s + r() * cell, dd = d + r() * cell, x = t.centre(ss) + dd, e = Math.abs(dd) - t.half(ss);
        const p = r(), size = r(), rot = r() * Math.PI * 2, scale = 0.78 + r() * 0.45;
        if (e < 3.2) continue;
        // woods come in stands with clearings between them
        const stand = 0.5 + 0.5 * Math.sin(ss / 47 + t.def.seed) * Math.cos(ss / 83 + (dd < 0 ? 2 : 0)) + 0.35 * Math.sin(dd / 19 + ss / 31);
        let dens = t.def.forest * smooth(0.12, 0.75, stand + t.def.forest * 0.3) * (0.24 + 0.5 * smooth(5, 26, e));
        if (ss < 14 && ss > -40) dens *= 0.25;
        if (ss > t.def.length - 40 && ss < t.def.length + 120) dens *= smooth(8, 26, e) * 0.8;
        if (p > dens) continue;
        const kind = size < 0.24 ? 3 : size < 0.55 ? 2 : size < 0.82 ? 1 : 0;
        this.trees.push({ x, y: t.ground(x, ss) - 0.35, z: -ss, r: rot, k: scale, kind, height: HEIGHT[kind] * scale });
      }
    }
  }

  /** Nearest trees along the skier's line, for collisions and close shaves. */
  around(z: number, fn: (t: Tree, radius: number) => void) {
    const b = Math.floor(-z / 20);
    for (let i = b - 1; i <= b + 1; i++) for (const t of this.buckets.get(i) ?? []) fn(t, RADIUS[t.kind] * t.k);
  }

  update(cam: THREE.Vector3) {
    if (this.tick++ % 3) return;
    for (const n of this.near) n.n = 0;
    const b = Math.floor(-cam.z / 20), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), lim = (NEAR1 + 2) ** 2;
    for (let i = b - 3; i <= b + 3; i++) for (const t of this.buckets.get(i) ?? []) {
      const d = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2 + (t.y - cam.y) ** 2;
      const n = this.near[t.kind];
      if (d > lim || n.n >= MAX_NEAR) continue;
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.r), new THREE.Vector3(t.k, t.k, t.k));
      n.twig.setMatrixAt(n.n, m); n.bark.setMatrixAt(n.n, m); n.n++;
    }
    for (const n of this.near) for (const x of [n.twig, n.bark]) { x.count = n.n; x.instanceMatrix.needsUpdate = true; }
  }
  dispose() {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (!(m as any).isInstancedMesh) m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); });
  }
}

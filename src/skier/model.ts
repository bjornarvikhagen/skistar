import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import rig from './rig.json';
import { clamp, damp, lerp, patch, tex } from '../gfx';
import { pick, type Loadout } from './gear';
import { JOINTS, type Joint, type Ragdoll } from './ragdoll';

/* The rider is a 3D scan of a real person in snow gear, cut free at the sleeves and rigged by tools/make_rider.py.
   Helmet, goggles, boots, gloves and pack are separate meshes that hang on single bones. */
type Side = 'L' | 'R';
type Limb = 'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot' | 'armH' | 'foreH' | 'thighH' | 'shinH';
type BoneName = 'pelvis' | 'spine' | 'chest' | 'head' | `${Limb}${Side}`;
const BONES = rig.bones as { name: BoneName; parent: BoneName | null; at: number[] }[];
const INDEX = Object.fromEntries(BONES.map((b, i) => [b.name, i])) as Record<BoneName, number>;
const PARENT = Object.fromEntries(BONES.map((b) => [b.name, b.parent])) as Record<BoneName, BoneName | null>;
const BIND = Object.fromEntries(BONES.map((b) => [b.name, new THREE.Vector3(...b.at)])) as Record<BoneName, THREE.Vector3>;

export interface Pose {
  crouch: number; lean: number; twist: number; tuck: number; brake: number; air: number; grab: number; spread: number;
  wobble: number; speed: number; idle: number; push: number; cheer: number;
  /** tricks: spin tightness (signed), balled up, arms thrown up, reaching for the snow, which grab */
  wrap: number; ball: number; reach: number; land: number; mute: number; tail: number;
}
export const restPose = (): Pose => ({ crouch: 0.2, lean: 0, twist: 0, tuck: 0, brake: 0, air: 0, grab: 0, spread: 0, wobble: 0, speed: 0, idle: 0, push: 0, cheer: 0, wrap: 0, ball: 0, reach: 0, land: 0, mute: 0, tail: 0 });
const HEAD_UP = 0.16;
/** Where each ragdoll joint sits on the rig. */
const AT: Record<Joint, BoneName> = { hipL: 'thighL', hipR: 'thighR', shL: 'armL', shR: 'armR', waist: 'chest', head: 'head', elL: 'foreL', elR: 'foreR', haL: 'handL', haR: 'handR', knL: 'shinL', knR: 'shinR', anL: 'footL', anR: 'footR' };
export const BIND_JOINTS = () => JOINTS.map((j) => BIND[AT[j]].clone().add(new THREE.Vector3(0, j === 'head' ? HEAD_UP : 0, 0)));

/** One ski: sidecut outline swept along a rockered profile. Toe points to -z. */
function skiGeometry() {
  const N = 60, L = 1.74, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const width = (t: number) => { // t 0 tail .. 1 tip
    const body = 0.045 + 0.014 * Math.pow(Math.abs(t - 0.46) / 0.5, 2) * (t > 0.46 ? 1.25 : 1);
    const end = Math.min(1, Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.9) / 0.1), 2))), Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (0.05 - t) / 0.05), 2.4))));
    return Math.max(body * end, 0.002);
  };
  const lift = (t: number) => 0.13 * Math.pow(Math.max(0, (t - 0.82) / 0.18), 2.1) + 0.06 * Math.pow(Math.max(0, (0.12 - t) / 0.12), 2);
  const ring = 6;
  for (let i = 0; i <= N; i++) {
    const t = i / N, w = width(t), y = lift(t), z = 0.8 - t * L, th = 0.016 * (0.45 + 0.55 * Math.sin(Math.PI * clamp(t * 0.96 + 0.02, 0, 1)));
    const P: [number, number, number][] = [[-w, y, 0], [-w * 0.93, y + th, 0.02], [0, y + th * 1.12, 0.5], [w * 0.93, y + th, 0.98], [w, y, 1], [0, y, 2]];
    for (const [x, yy, u] of P) { pos.push(x, yy, z); uv.push(u, t); }
    if (i < N) for (let k = 0; k < ring; k++) { const a = i * ring + k, b = i * ring + ((k + 1) % ring), c = a + ring, d = b + ring; idx.push(a, c, b, b, c, d); }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g = g.toNonIndexed(); g.computeVertexNormals();
  return g;
}
const SKI = skiGeometry();

const col3 = () => ({ value: new THREE.Color() });
let fabric: THREE.Texture | null = null;
const BUMP = /* glsl */ `vec3 bump(vec3 n, float h){ vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), r1=cross(sy,n), r2=cross(n,sx); float d=dot(sx,r1);
  vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`;

/** Shell jacket and trousers. The folds are real geometry; seams, zips, piping and weave are drawn here. */
function outfitMaterial() {
  fabric ??= tex('fabric_nrm.jpg');
  const uni = { jA: col3(), jB: col3(), jZ: col3(), pA: col3(), pB: col3(), uPat: { value: 0 }, tFab: { value: fabric }, uSnow: { value: 0.35 } };
  const V = 'varying vec3 vB, vBN; varying vec4 vR; varying vec2 vF;';
  const m = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.6, side: THREE.DoubleSide, sheen: 0.18, sheenRoughness: 0.55 }), {
    uniforms: uni, sun: 'mix(vF.x,1.,.5)',
    vertHead: `attribute vec3 color; attribute vec2 uv1; ${V}`, vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal; vR=vec4(uv,uv1); vF=vec2(color.r,color.g*2.);' },
    fragHead: `${V} uniform vec3 jA,jB,jZ,pA,pB; uniform float uPat,uSnow; uniform sampler2D tFab; float gH, gZip; ${BUMP}
      float ln(float d,float w){ return 1.-smoothstep(w*.55,w,abs(d)); }
      float seg(vec2 p,vec2 a,vec2 b){ vec2 q=b-a; return length(p-a-q*clamp(dot(p-a,q)/dot(q,q),0.,1.)); }`,
    frag: {
      '#include <color_fragment>': /* glsl */ `
        float x=vB.x,y=vB.y,hem=vR.x,arm=abs(vR.y),pipe=vR.z; bool front=vBN.z<-.12, sleeve=arm>.02; vec3 c; gH=0.; gZip=0.; float seam=0.;
        if(hem>0.){
          c=jA;
          if(uPat>.5&&uPat<1.5){ float q=sleeve?(.42-arm)*.25:(y-1.315-abs(x)*.12); c=q>0.?jB:jA; seam=max(seam,ln(q,.0022)); }
          if(uPat>1.5){ float q=sleeve?(arm-1.0)*.25:(1.045-y); c=q>0.?jB:jA; seam=max(seam,ln(q,.0022)); }
          if(!sleeve){
            if(front){
              float z=max(abs(x+.004)-.0,0.), top=step(1.255,y); // half zip under a storm flap
              gH+=.0022*top*(1.-smoothstep(.019,.022,abs(x+.012))); seam=max(seam,ln(abs(x+.012)-.0165,.0013)*top);
              gZip=max(gZip,ln(seg(vec2(x,y),vec2(.052,1.155),vec2(.050,1.275)),.0042));                       // chest pocket
              seam=max(seam,ln(seg(vec2(x,y),vec2(.052,1.150),vec2(.050,1.280))-.0085,.0012));
              float f=y-1.092-.10*x*x; gH+=.0020*(smoothstep(.0,.003,f)*(1.-smoothstep(.028,.031,f)))*step(abs(x),.098); // kangaroo pocket flap
              seam=max(seam,max(ln(f,.0016),ln(f-.029,.0011))*step(abs(x),.098));
            } else seam=max(seam,ln(y-1.335,.0016)*.8);
            seam=max(seam,ln(hem-.030,.0012)); gH-=.0010*(1.-smoothstep(.028,.031,hem));
          } else {
            seam=max(seam,max(ln(arm-1.0,.006)*.5,ln((arm-1.80)*.22,.0014)));
            if(vR.y<-.3&&vR.y>-.9&&vBN.x<-.25&&x<-.2) gZip=max(gZip,ln(seg(vec2(vB.z,arm*.27),vec2(.028,.110),vec2(.004,.215)),.0040)); // sleeve pocket
            float tab=smoothstep(1.80,1.815,arm); c=mix(c,c*.86,tab);
          }
          c=mix(c,jZ,gZip); gH+=gZip*.0012*sin((x+y+vB.z)*2600.)*.5+gZip*.001;
        } else {
          float w=1.-smoothstep(.0021,.0032,abs(pipe)); w*=step(y,.9); c=mix(pA*mix(1.,vF.y,.85),pB,w); gH+=w*.0016;
          seam=max(seam,ln(abs(pipe)-.0065,.0011)*.7); if(y<.115) seam=max(seam,ln(y-.1,.0014)); if(abs(y-.36)<.2&&abs(vBN.z)<.4) seam=max(seam,0.);
        }
        gH-=seam*.0011; c*=1.-seam*.38;
        if(!gl_FrontFacing) c*=.35;
        float dust=smoothstep(.55,1.05,vnoise(vB.xy*70.)*.35+vnoise(vB.zy*190.)*.45+vnoise(vB.xy*420.)*.2+.42*smoothstep(.40,.07,y))*uSnow*(.75*smoothstep(.34,.08,y)+.03);
        diffuseColor.rgb=mix(c*(.5+.5*vF.x),vec3(.88,.91,.95),clamp(dust,0.,.85));`,
      '#include <roughnessmap_fragment>': 'float roughnessFactor=roughness; roughnessFactor=mix(roughnessFactor,.35,gZip); if(vR.x<0.) roughnessFactor+=.12;',
      '#include <normal_fragment_maps>': /* glsl */ `#include <normal_fragment_maps>
        { vec3 w=abs(vBN); vec2 q=w.x>w.z?vB.zy:vB.xy; vec3 fn=texture2D(tFab,q*(vR.x>0.?14.:8.)).xyz*2.-1.; float fd=1.-smoothstep(2.,8.,length(vViewPosition));
          normal=normalize(normal+vec3(fn.xy*(vR.x>0.?.13:.32)*fd,0.)); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }`,
      '#include <aomap_fragment>': 'reflectedLight.indirectDiffuse*=vF.x; reflectedLight.indirectSpecular*=vF.x*vF.x;',
    },
  });
  return { m, uni };
}

/** Textured kit. `mode` says which part of the photo texture gets recoloured. */
function kitMaterial(file: string, mode: 'all' | 'bright' | 'orange' | 'goggles', base: number, rough: number, extra: THREE.MeshPhysicalMaterialParameters = {}) {
  const uni = { cA: col3(), cB: col3(), cC: col3(), uBase: { value: base } };
  const map = tex(`rider/${file}_col.webp`, { srgb: true }), normalMap = tex(`rider/${file}_nrm.webp`);
  const paint = {
    all: 'c=cA*clamp(l/uBase,.25,1.7);',
    bright: 'c=mix(c*.6,cA*1.,max(smoothstep(.18,.4,l),smoothstep(.19,.2,vB.y)));',
    orange: 'float o=smoothstep(.10,.28,c.r-c.b); c=mix(c*.8,cA*clamp(l/uBase,.35,1.5),o);',
    goggles: `float o=smoothstep(.10,.26,c.r-c.b)*(1.-vK.y); gLens=o; float up=clamp((vB.y-.09)/.06,0.,1.); vec3 lens=mix(cB,cA,clamp(up+dot(normalize(vViewPosition),normalize(vNormal))*-.35+.2,0.,1.)); c=mix(mix(cC,cC*.10+.015,vK.y),lens,o);`,
  }[mode];
  const m = patch(new THREE.MeshPhysicalMaterial({ map, normalMap, roughness: rough, side: THREE.DoubleSide, ...extra }), {
    uniforms: uni, vertHead: `varying vec3 vB; varying vec3 vK; ${mode === 'goggles' ? 'attribute vec3 color;' : ''}`, vert: { '#include <begin_vertex>': `#include <begin_vertex>\n vB=position; vK=${mode === 'goggles' ? 'color' : 'vec3(1.)'};` },
    fragHead: 'varying vec3 vB; varying vec3 vK; uniform vec3 cA,cB,cC; uniform float uBase; float gLens;',
    frag: {
      '#include <color_fragment>': `{ vec3 c=diffuseColor.rgb; float l=dot(c,vec3(.3,.59,.11)); gLens=0.; ${paint} diffuseColor.rgb=c; }`,
      '#include <roughnessmap_fragment>': 'float roughnessFactor=mix(roughness,.05,gLens);', '#include <metalnessmap_fragment>': 'float metalnessFactor=mix(metalness,.82,gLens);',
      '#include <normal_fragment_maps>': '#include <normal_fragment_maps>\n normal=normalize(mix(normal,nonPerturbedNormal,gLens*.85));',
    },
  });
  return { m, uni };
}

/** Photo skin: soft red light bleeding into the shaded side, a little shine on nose and cheekbones. */
function skinMaterial() {
  const map = tex('rider/face_col.webp', { srgb: true });
  return patch(new THREE.MeshPhysicalMaterial({ map, bumpMap: map, bumpScale: 0.6, roughness: 0.56, specularIntensity: 0.6, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff9a78) }));
}

/** Knit and jersey for the hat and neck warmer. */
function knitMaterial(rib: boolean) {
  const uni = { cA: col3() };
  const m = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.92, sheen: 0.5, sheenRoughness: 0.6 }), {
    uniforms: { ...uni, tFab: { value: (fabric ??= tex('fabric_nrm.jpg')) } }, vertHead: 'varying vec3 vB, vBN; attribute vec3 color; varying float vE;', vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal; vE=color.g;' },
    fragHead: `varying vec3 vB, vBN; varying float vE; uniform vec3 cA; uniform sampler2D tFab; float gH; ${BUMP}`,
    frag: {
      '#include <color_fragment>': rib ? `float a=atan(vB.x,-vB.z-.02); float r=abs(sin(a*46.)); float cuff=1.-smoothstep(.052,.055,vE); gH=.0016*r+.0026*cuff+.0005*sin(vB.y*1500.); diffuseColor.rgb=cA*(.62+.38*r)*(1.-.35*smoothstep(.004,.0,abs(vE-.055)));`
        : 'gH=0.; diffuseColor.rgb=cA;',
      '#include <normal_fragment_maps>': '#include <normal_fragment_maps>\n { vec3 w=abs(vBN); vec3 fn=texture2D(tFab,(w.x>w.z?vB.zy:vB.xy)*16.).xyz*2.-1.; float fd=1.-smoothstep(1.5,5.,length(vViewPosition)); normal=normalize(normal+vec3(fn.xy*.22*fd,0.)); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }',
    },
  });
  return { m, uni };
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), m4 = new THREE.Matrix4();
const basis = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(m4.makeBasis(x, y, z));

export class SkierModel {
  root = new THREE.Group();
  skis: THREE.Group[] = [];
  pose = restPose();
  private bones: THREE.Bone[] = [];
  private g: { p: THREE.Vector3; q: THREE.Quaternion }[] = BONES.map((b) => ({ p: BIND[b.name].clone(), q: new THREE.Quaternion() }));
  private outfit = outfitMaterial();
  private kit = {
    helmet: kitMaterial('helmet', 'bright', 0.86, 0.62, { normalScale: new THREE.Vector2(0.15, 0.15), envMapIntensity: 0.6 }), goggles: kitMaterial('goggles', 'goggles', 0.5, 0.42),
    boot: kitMaterial('boot', 'orange', 0.5, 0.42), glove: kitMaterial('glove', 'all', 0.5, 0.78), pack: kitMaterial('pack', 'all', 0.13, 0.8),
  };
  private hat = knitMaterial(true); private mask = knitMaterial(false);
  private skin = skinMaterial();
  private eye = patch(new THREE.MeshPhysicalMaterial({ map: tex('rider/eye_col.webp', { srgb: true }), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }));
  private lash = patch(new THREE.MeshStandardMaterial({ map: tex('rider/hair.webp', { srgb: true }), color: 0x6b5140, roughness: 0.8, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  private goggles: THREE.Mesh[] = []; private up = 0;
  /** goggles pushed up on the helmet */
  gogglesUp = false;
  private strap = patch(new THREE.MeshStandardMaterial({ roughness: 0.85 }));
  private mesh: Record<string, THREE.Mesh> = {};
  private skiU = { cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, cC: { value: new THREE.Color() }, uPat: { value: 0 } };
  private t = Math.random() * 10;
  /** ski position relative to root, updated every frame; x is sideways, y is height above snow */
  feet = [new THREE.Vector3(-0.14, 0, 0), new THREE.Vector3(0.14, 0, 0)];

  constructor(gltf: GLTF, readonly shadows = true) {
    for (const { name, parent } of BONES) {
      const b = new THREE.Bone(); b.name = name; b.position.copy(BIND[name]); if (parent) b.position.sub(BIND[parent]);
      (parent ? this.bones[INDEX[parent]] : this.root).add(b); this.bones.push(b);
    }
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(this.bones), geo: Record<string, THREE.BufferGeometry> = {};
    gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) geo[m.name] = m.geometry; });
    const show = (m: THREE.Mesh, name: string) => { m.castShadow = shadows; m.receiveShadow = shadows; m.frustumCulled = false; this.mesh[name] = m; return m; };
    for (const [n, mat] of [['body', this.outfit.m], ['strap', this.strap], ['pack', this.kit.pack.m]] as const) { const m = new THREE.SkinnedMesh(geo[n], mat); m.bind(skel, new THREE.Matrix4()); this.root.add(show(m, n)); }
    const hang = (n: string, bone: BoneName, mat: THREE.Material, as = n) => { const m = show(new THREE.Mesh(geo[n], mat), as); this.bones[INDEX[bone]].add(m); return m; };
    hang('helmet', 'head', this.kit.helmet.m); 
    for (const n of ['goggles_helmet', 'goggles_beanie']) { const g = geo[n], u = geo[`${n}_up`].attributes; g.morphAttributes = { position: [u.position], normal: [u.normal] }; this.goggles.push(hang(n, 'head', this.kit.goggles.m)); }
    hang('beanie', 'head', this.hat.m); hang('mask', 'head', this.mask.m); hang('buff', 'head', this.mask.m); hang('face', 'head', this.skin); hang('eyes', 'head', this.eye); hang('hair', 'head', this.lash).castShadow = false;
    hang('boot', 'footR', this.kit.boot.m, 'bootR'); hang('boot', 'footL', this.kit.boot.m, 'bootL').scale.x = -1;
    hang('gloveR', 'handR', this.kit.glove.m); hang('gloveL', 'handL', this.kit.glove.m);
    // skis and bindings
    const top = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.15, side: THREE.DoubleSide }), {
      uniforms: this.skiU, vertHead: 'varying vec2 vU;', vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vU=uv;' },
      fragHead: 'varying vec2 vU; uniform vec3 cA,cB,cC; uniform float uPat;',
      frag: { '#include <color_fragment>': /* glsl */ `
        float u=vU.x-.5,t=vU.y; vec3 c=cA;
        if(vU.x>1.01) c=vec3(.03);
        else if(uPat<.5){ float r=length(vec2(u*.10,(t-.80)*1.74)); float k=floor(r/.022); if(t>.55) c=k<1.?cC:(k<8.?(mod(k,2.)<1.?cC:cB):cA); if(t<.25&&fract(t*24.)<.5) c=cB; }
        else if(uPat<1.5){ float q=u+(t-.5)*1.; c=(abs(u)<.09)?cB:cA; if(t>.72&&t<.82) c=cC; if(t>.84&&t<.86) c=cB; }
        else if(uPat<2.5){ vec2 k=floor(vec2(vU.x*2.,t*30.)); c=mod(k.x+k.y,2.)<1.?cA:(t>.6||t<.3?cB:cA); if(t>.66&&t<.7) c=cC; }
        else { float q=sin(t*44.)*.28; c=abs(u-q)<.13?cB:(abs(u+q)<.10?cC:cA); }
        diffuseColor.rgb=c;` },
    });
    const metal = patch(new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.4, metalness: 0.5 }));
    const box = (w: number, h: number, d: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d, 1, 1, 1), metal); m.position.set(0, y, z); m.castShadow = shadows; return m; };
    for (let i = 0; i < 2; i++) {
      const s = new THREE.Group(), b = new THREE.Mesh(SKI, top);
      b.castShadow = shadows; b.receiveShadow = shadows;
      s.add(b, box(0.062, 0.02, 0.3, 0.026, -0.05), box(0.07, 0.034, 0.07, 0.045, -0.225), box(0.062, 0.05, 0.075, 0.052, 0.125));
      this.skis.push(s); this.root.add(s);
    }
    // poles run through the closed gloves
    const shaft = patch(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.32, metalness: 0.75 })), grip = patch(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }));
    for (const s of ['L', 'R'] as const) {
      const g = new THREE.Group(), h = rig.grip[s]; g.position.fromArray(h.grip); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(h.axis));
      const cyl = (r0: number, r1: number, l: number, z: number, m: THREE.Material) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, l, 14), m); c.rotation.x = Math.PI / 2; c.position.z = z; c.castShadow = shadows; g.add(c); };
      cyl(0.015, 0.014, 0.17, 0, grip); cyl(0.021, 0.017, 0.022, -0.09, grip); cyl(0.0045, 0.0085, 0.98, 0.57, shaft); cyl(0.042, 0.03, 0.012, 1.0, grip);
      this.bones[INDEX[`hand${s}`]].add(g);
    }
  }

  wear(l: Loadout) {
    const o = <K extends keyof Loadout>(k: K) => pick(k, l[k]), set = (u: Record<string, { value: any }>, names: string[], c: string[]) => names.forEach((n, i) => u[n].value.set(c[Math.min(i, c.length - 1)]));
    const j = o('jacket'), h = o('head'), k = o('skis'), pk = o('pack'), bob = h.pattern === 1;
    set(this.outfit.uni, ['jA', 'jB', 'jZ'], j.colours); this.outfit.uni.uPat.value = j.pattern ?? 0; set(this.outfit.uni, ['pA', 'pB'], o('pants').colours);
    set(this.kit.helmet.uni, ['cA'], h.colours); set(this.hat.uni, ['cA'], h.colours); set(this.mask.uni, ['cA'], o('mask').colours);
    set(this.kit.goggles.uni, ['cA', 'cB', 'cC'], o('lens').colours); set(this.kit.glove.uni, ['cA'], o('gloves').colours); set(this.kit.boot.uni, ['cA'], [k.boot ?? '#2b2e33']);
    set(this.kit.pack.uni, ['cA'], pk.colours); this.strap.color.set(pk.colours[1] ?? pk.colours[0]); this.mesh.pack.visible = this.mesh.strap.visible = pk.pattern !== 9;
    this.mesh.mask.visible = o('mask').pattern === 1; this.mesh.buff.visible = !this.mesh.mask.visible;
    this.mesh.beanie.visible = this.mesh.goggles_beanie.visible = bob; this.mesh.helmet.visible = this.mesh.goggles_helmet.visible = !bob;
    set(this.skiU, ['cA', 'cB', 'cC'], k.colours); this.skiU.uPat.value = k.pattern ?? 0;
  }

  /** Place one bone in root space, then hand its children the new frame. */
  private put(n: BoneName, q: THREE.Quaternion, p?: THREE.Vector3) {
    const i = INDEX[n], par = PARENT[n], me = this.g[i], bone = this.bones[i];
    me.q.copy(q);
    if (!par) { if (p) me.p.copy(p); bone.quaternion.copy(q); bone.position.copy(me.p); return; }
    const P = this.g[INDEX[par]]; qb.copy(P.q).invert();
    if (p) bone.position.copy(me.p.copy(p)).sub(P.p).applyQuaternion(qb); else { bone.position.copy(BIND[n]).sub(BIND[par]); me.p.copy(bone.position).applyQuaternion(P.q).add(P.p); }
    bone.quaternion.copy(qb).multiply(q);
  }
  /** Turns a limb bone along s to e, with its front facing `pn` so sleeves and knees don't roll. */
  private orient(from: BoneName, to: BoneName, s: THREE.Vector3, e: THREE.Vector3, pn: THREE.Vector3) {
    const y0 = BIND[to].clone().sub(BIND[from]).normalize(), y1 = e.clone().sub(s).normalize(), leg = from.startsWith('thigh') || from.startsWith('shin');
    const f0 = new THREE.Vector3(0, 0, leg ? -1 : 1), z0 = f0.addScaledVector(y0, -f0.dot(y0)).normalize(), z1 = pn.clone().addScaledVector(y1, -pn.dot(y1)).normalize();
    return basis(va.crossVectors(y1, z1).clone(), y1, z1).multiply(basis(vb.crossVectors(y0, z0).clone(), y0, z0).invert());
  }

  /** Joint positions in the world, to hand over to the ragdoll. */
  joints(out: THREE.Vector3[]) {
    const { quaternion: q, position: p } = this.root;
    JOINTS.forEach((j, i) => { const g = this.g[INDEX[AT[j]]]; out[i].set(0, j === 'head' ? HEAD_UP : 0, 0).applyQuaternion(g.q).add(g.p).applyQuaternion(q).add(p); });
  }

  /** Bends the body to match the ragdoll. k = 0 is fully limp, 1 is the normal pose again. */
  limp(r: Ragdoll, k: number, skiK: number) {
    const inv = this.root.quaternion.clone().invert(), P = r.p.map((v) => v.clone().sub(this.root.position).applyQuaternion(inv)), at = (j: Joint) => P[JOINTS.indexOf(j)], B = (n: BoneName) => BIND[n];
    const mix = (x: THREE.Vector3, y: THREE.Vector3) => x.clone().add(y).multiplyScalar(0.5);
    const frame = (l: THREE.Vector3, rr: THREE.Vector3, up: THREE.Vector3) => { const x = rr.clone().sub(l).normalize(), y = up.clone().addScaledVector(x, -up.dot(x)).normalize(); return basis(x, y, new THREE.Vector3().crossVectors(x, y)); };
    const pel = frame(at('hipL'), at('hipR'), at('waist').clone().sub(mix(at('hipL'), at('hipR')))).multiply(frame(B('thighL'), B('thighR'), B('chest').clone().sub(mix(B('thighL'), B('thighR')))).invert());
    const che = frame(at('shL'), at('shR'), mix(at('shL'), at('shR')).sub(at('waist'))).multiply(frame(B('armL'), B('armR'), mix(B('armL'), B('armR')).sub(B('chest'))).invert());
    const neck = B('head').clone().sub(B('chest')).applyQuaternion(che).add(at('waist')), hy = at('head').clone().sub(neck).normalize(), hx = new THREE.Vector3(1, 0, 0).applyQuaternion(che);
    const head = basis(hx.addScaledVector(hy, -hx.dot(hy)).normalize(), hy, new THREE.Vector3().crossVectors(hx, hy)).clone();
    const to: Partial<Record<BoneName, THREE.Quaternion>> = { pelvis: pel, spine: pel.clone().slerp(che, 0.5), chest: che, head };
    for (const s of ['L', 'R'] as const) {
      const limb = (a: Joint, m: Joint, e: Joint, up: BoneName, lo: BoneName, end: BoneName, fall: THREE.Vector3) => {
        const A = at(a), M = at(m), E = at(e), ax = E.clone().sub(A).normalize(), pn = M.clone().sub(A); pn.addScaledVector(ax, -pn.dot(ax)); fall.addScaledVector(ax, -fall.dot(ax)); pn.addScaledVector(fall, 0.06).normalize();
        to[up] = this.orient(up, lo, A, M, pn).clone(); to[lo] = this.orient(lo, end, M, E, pn).clone(); to[end] = to[lo]!.clone();
      };
      limb(`sh${s}`, `el${s}`, `ha${s}`, `arm${s}`, `fore${s}`, `hand${s}`, new THREE.Vector3(0, 0, 1).applyQuaternion(che));
      limb(`hip${s}`, `kn${s}`, `an${s}`, `thigh${s}`, `shin${s}`, `foot${s}`, new THREE.Vector3(0, 0, -1).applyQuaternion(pel));
    }
    const pp = B('pelvis').clone().sub(mix(B('thighL'), B('thighR'))).applyQuaternion(pel).add(mix(at('hipL'), at('hipR')));
    for (const { name } of BONES) { const q = to[name]; if (!q) continue; q.slerp(this.g[INDEX[name]].q, k); this.put(name, q, name === 'pelvis' ? pp.lerp(this.g[INDEX.pelvis].p, k) : undefined); }
    for (const s of ['L', 'R'] as const) { this.half(`thighH${s}`, `thigh${s}`); this.half(`shinH${s}`, `shin${s}`); this.half(`armH${s}`, `arm${s}`); this.half(`foreH${s}`, `fore${s}`); }
    r.skis.forEach((s, i) => { const g = this.skis[i]; g.position.lerpVectors(s.p.clone().sub(this.root.position).applyQuaternion(inv), g.position.clone(), skiK); g.quaternion.copy(inv.clone().multiply(s.q).slerp(g.quaternion, skiK)); });
  }

  /** Two-bone reach: bends the middle joint towards `pole`. */
  private limb(up: BoneName, lo: BoneName, end: BoneName, target: THREE.Vector3, pole: THREE.Vector3) {
    const P = this.g[INDEX[PARENT[up]!]];
    const a = BIND[up].clone().sub(BIND[PARENT[up]!]).applyQuaternion(P.q).add(P.p);
    if (up.startsWith('arm')) { // the collarbone lifts with the arm
      const lift = clamp((va.copy(target).sub(a).normalize().dot(vb.set(0, 1, 0).applyQuaternion(P.q)) + 0.35) / 1.2, 0, 1), sx = Math.sign(BIND[up].x);
      a.add(va.set(-sx * 0.022, 0.05, 0).multiplyScalar(lift).applyQuaternion(P.q));
    }
    const l1 = BIND[up].distanceTo(BIND[lo]), l2 = BIND[lo].distanceTo(BIND[end]);
    const to = target.clone().sub(a), d = clamp(to.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004); to.normalize();
    const k = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    const pn = pole.clone().addScaledVector(to, -pole.dot(to)).normalize();
    const mid = a.clone().addScaledVector(to, k).addScaledVector(pn, h), tip = a.clone().addScaledVector(to, d);
    this.put(up, this.orient(up, lo, a, mid, pn), a); this.put(lo, this.orient(lo, end, mid, tip, pn));
    return tip;
  }

  /** Helper bones turn half as far as the joint, which keeps cloth from collapsing. */
  private half(n: BoneName, joint: BoneName) { this.put(n, qa.copy(this.g[INDEX[PARENT[joint]!]].q).slerp(this.g[INDEX[joint]].q, 0.5).clone(), this.g[INDEX[joint]].p); }

  update(dt: number) {
    const o = this.pose; this.t += dt;
    this.up = damp(this.up, this.gogglesUp ? 1 : 0, 6, dt); for (const g of this.goggles) g.morphTargetInfluences![0] = this.up;
    const e = new THREE.Euler(), Q = (x: number, y: number, z: number, order: THREE.EulerOrder = 'YXZ') => new THREE.Quaternion().setFromEuler(e.set(x, y, z, order));
    const breathe = Math.sin(this.t * 1.9) * 0.006 * (1 - clamp(o.speed / 10, 0, 1));
    const shake = Math.sin(this.t * 31) * Math.sin(this.t * 17) * 0.006 * clamp(o.speed / 25, 0, 1) * (1 - o.air);
    const cr = clamp(o.crouch, 0, 1), tuck = o.tuck, lean = o.lean;
    // skis: edges tip with the lean, the inside ski slides ahead
    const gap = lerp(0.135, 0.2, cr) + o.spread * 0.12, roll = -lean * 0.95, lead = clamp(lean * 0.16, -0.12, 0.12);
    const footQ: THREE.Quaternion[] = [];
    for (const i of [0, 1]) {
      const sx = i ? 1 : -1, inside = Math.max(0, lean * sx);
      const f = this.feet[i];
      f.set(sx * gap, inside * 0.10 + o.grab * (i ? 0.1 : 0.2), lead * -sx * -1 + o.push * (Math.sin(this.t * 4 + i * Math.PI) * 0.12));
      f.z = -lead * sx * 1 + (o.push ? Math.sin(this.t * 4.2 + i * Math.PI) * 0.1 * o.push : 0);
      const tip = o.air * (0.10 - o.land * 0.22 - o.ball * 0.15) + o.grab * (0.3 - o.tail * 0.85), cross = o.grab * sx * (0.32 - o.mute * 0.1) + o.wobble * sx * 0.12;
      const q = Q(tip * (1 - o.brake), cross + o.brake * sx * -0.02, roll);
      footQ.push(q); this.skis[i].position.copy(f); this.skis[i].quaternion.copy(q);
    }
    // hips: sit back and drop, moving inside the turn
    const h = lerp(0.93, 0.5, cr) + breathe + shake, side = Math.sin(lean * 0.92) * h;
    const pelvis = new THREE.Vector3(side + o.wobble * 0.05, Math.cos(lean * 0.92) * h + 0.02, lerp(0.02, 0.2, cr) + tuck * 0.05);
    const pitch = lerp(0.12, 0.62, cr) + tuck * 0.32 + o.ball * 0.3 - o.reach * 0.62, yaw = -o.twist * 0.5 - o.wrap * 0.42 - o.grab * (o.tail * 0.45 - o.mute * 0.3);
    this.put('pelvis', Q(-pitch * 0.55, yaw * 0.4, -lean * 0.62), pelvis);
    this.put('spine', Q(-pitch * 0.95 - tuck * 0.15, yaw * 0.7, -lean * 0.42 + o.wobble * 0.1));
    this.put('chest', Q(-pitch * 1.25 - tuck * 0.32 + o.cheer * 0.35, yaw, -lean * 0.26 + o.wobble * 0.18));
    const nod = -pitch * 0.32 - tuck * 0.02 + o.idle * Math.sin(this.t * 0.8) * 0.06;
    this.put('head', Q(nod + o.air * -0.18 - o.land * 0.3 + o.reach * 0.35 - o.ball * 0.25, yaw * 0.3 - o.wrap * 0.6 + o.idle * Math.sin(this.t * 0.47) * 0.35, -lean * 0.12));
    // legs
    for (const i of [0, 1]) {
      const s = i ? 'R' : 'L', sx = i ? 1 : -1, q = footQ[i];
      const ankle = new THREE.Vector3(0, 0.128, 0.0).applyQuaternion(q).add(this.feet[i]);
      const knee = new THREE.Vector3(sx * 0.1 + Math.sin(lean) * 0.5, 0.1, -1);
      this.limb(`thigh${s}`, `shin${s}`, `foot${s}`, ankle, knee);
      this.put(`foot${s}`, q, undefined); this.half(`thighH${s}`, `thigh${s}`); this.half(`shinH${s}`, `shin${s}`);
    }
    // arms
    const C = this.g[INDEX.chest], swing = o.push * Math.sin(this.t * 4.2);
    for (const i of [0, 1]) {
      const s = i ? 'R' : 'L', sx = i ? 1 : -1;
      const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(C.q).add(C.p);
      const t = new THREE.Vector3(sx * lerp(0.36, 0.42, cr), pelvis.y + lerp(0.12, 0.2, cr), pelvis.z - lerp(0.36, 0.52, cr) + swing * sx * 0.12);
      t.lerp(new THREE.Vector3(sx * 0.31, pelvis.y + 0.1, pelvis.z - 0.2), o.idle);
      t.x += side * 0.35; t.y += lean * -sx * 0.16;
      t.lerp(at(sx * 0.11, -0.03, -0.42), tuck);                                                           // hands in front of the chin
      const free = clamp(o.air - o.grab, 0, 1), W = Math.abs(o.wrap);
      t.lerp(new THREE.Vector3(pelvis.x + sx * 0.54, pelvis.y + 0.3 + Math.sin(this.t * 5 + i * 2.6) * 0.07, pelvis.z - 0.24 + Math.cos(this.t * 5 + i * 2.6) * 0.06), free * 0.85);
      t.lerp(at(sx * 0.15 + o.wrap * 0.1, -0.16, -0.3), free * W * 0.85);                                  // arms in, spin faster
      t.lerp(new THREE.Vector3(pelvis.x + sx * 0.32, pelvis.y + 0.98, pelvis.z - 0.12), o.reach);          // throw them up to start a flip
      t.lerp(new THREE.Vector3(pelvis.x + sx * 0.21, pelvis.y - 0.06, pelvis.z - 0.5), o.ball * free);     // hold the shins
      t.lerp(new THREE.Vector3(pelvis.x + sx * 0.5, pelvis.y + 0.2, pelvis.z - 0.42), o.land * free);      // open up and reach for the snow
      const holds = i === 1 ? 1 - o.mute : o.mute, F1 = this.feet[1], loose = new THREE.Vector3(pelvis.x + sx * 0.58, pelvis.y + 0.72, pelvis.z + 0.14);
      const ski = new THREE.Vector3(F1.x + lerp(0.07, -0.08, o.mute), F1.y + 0.1, F1.z + lerp(lerp(-0.32, -0.4, o.mute), 0.42, o.tail));
      t.lerp(loose.lerp(ski, holds), o.grab);
      t.lerp(new THREE.Vector3(sx * 0.5, 1.5 + Math.sin(this.t * 7 + i * 0.6) * 0.05, pelvis.z - 0.22), o.cheer);
      const pole = new THREE.Vector3(sx * lerp(0.75, 0.35, tuck), -0.55, 0.75);
      const wrist = this.limb(`arm${s}`, `fore${s}`, `hand${s}`, t, pole);
      // hand: forearm sets the reach, the pole hangs where it should
      const el = this.g[INDEX[`fore${s}`]].p, F = wrist.clone().sub(el).normalize();
      const D = new THREE.Vector3(sx * 0.10, -0.62, 0.85).lerp(new THREE.Vector3(sx * 0.03, 0.05, 1), tuck).lerp(new THREE.Vector3(sx * 0.35, -0.5, 0.8), o.air * 0.6).lerp(new THREE.Vector3(sx * 0.12, -1, 0.12), Math.max(o.idle * (1 - o.cheer))).normalize();
      const z1 = D.clone().addScaledVector(F, -D.dot(F) * 0.85).normalize(), y1 = F.clone().addScaledVector(z1, -F.dot(z1)).normalize();
      const y0 = BIND[`hand${s}`].clone().sub(BIND[`fore${s}`]).normalize(), z0 = new THREE.Vector3().fromArray(rig.grip[s].axis);
      this.put(`hand${s}`, basis(new THREE.Vector3().crossVectors(y1, z1), y1, z1).multiply(basis(new THREE.Vector3().crossVectors(y0, z0), y0, z0).invert()));
      this.half(`armH${s}`, `arm${s}`); this.half(`foreH${s}`, `fore${s}`);
    }
  }
  ease(to: Partial<Pose>, rate: number, dt: number) { for (const [k, v] of Object.entries(to) as [keyof Pose, number][]) this.pose[k] = damp(this.pose[k], v, rate, dt); }
}

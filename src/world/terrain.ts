import * as THREE from 'three';
import { patch, tex, smooth } from '../gfx';
import type { Track } from './track';

const COLS: number[] = [];
{ // fine across the piste, coarse on the far hillsides
  const right: number[] = [];
  let d = 0;
  while (d < 150) { right.push(d); d += d < 22 ? 0.85 : Math.min(0.85 + (d - 22) * 0.075, 6.5); }
  COLS.push(...right.slice(1).reverse().map((v) => -v), ...right);
}
const CHUNK = 48;
export const SHADOW_FAR = 85;

export const snowTex = { value: null as THREE.Texture | null }, roughTex = { value: null as THREE.Texture | null };
export function snowMaterial(opt: { groomed: boolean }) {
  snowTex.value ??= tex('snow.jpg'); roughTex.value ??= tex('snow_rough.jpg');
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, envMapIntensity: 1 });
  return patch(mat, {
    uniforms: { tSnow: snowTex, tRough: roughTex, tCliff: { value: tex('cliff_col.jpg', { srgb: true }) }, tCliffN: { value: tex('cliff_nrm.jpg') } },
    vertHead: `attribute vec3 info; varying vec3 vInfo; varying float vAcross; attribute float across; varying vec3 vWN;`,
    vert: { '#include <begin_vertex>': `#include <begin_vertex>\n vInfo=info; vAcross=across; vWN=normalize(mat3(modelMatrix)*normal);` },
    fragHead: /* glsl */ `
      uniform sampler2D tSnow,tRough,tCliff,tCliffN; varying vec3 vInfo; varying float vAcross; varying vec3 vWN;
      vec3 gSnowN; float gRock=0.; float gCav=1.; float gDist;`,
    sun: `mix(1., vInfo.y, smoothstep(${(SHADOW_FAR * 0.6).toFixed(1)}, ${SHADOW_FAR.toFixed(1)}, gDist)) * cloudShade(vWPos)`,
    frag: {
      '#include <map_fragment>': /* glsl */ `
        gDist=distance(vWPos,cameraPosition);
        vec2 p=vWPos.xz; float groom=vInfo.x;
        vec3 a=texture2D(tSnow,p*.42).xyz, b=texture2D(tRough,p*.13+.3).xyz, c=texture2D(tSnow,p.yx*.031).xyz;
        vec2 fine=(a.xy-.5)*2., mid=(b.xy-.5)*2., wide=(c.xy-.5)*2.;
        float nearF=1.-smoothstep(12.,70.,gDist);
        vec2 bump=mix(fine*.34*nearF+mid*.5+wide*.42, fine*.16*nearF+mid*.10+wide*.20, groom);
        // corduroy left by the groomer, with the seams between its passes
        float u=vAcross/.13, w=fwidth(u);
        float cord=sin(u*6.2831)*(1.-smoothstep(.18,.55,w))*groom;
        float seam=abs(fract(vAcross/5.2+.5)-.5)*5.2; seam=exp(-seam*seam*90.)*groom;
        bump.x+=cord*.30*(.6+.4*b.z)+seam*.25*sign(fract(vAcross/5.2+.5)-.5);
        gCav=mix(.86+.14*a.z,1.,.5)*(.9+.1*b.z)-seam*.05;
        gSnowN=normalize(vWN+vec3(bump.x,0.,bump.y));
        vec3 snow=vec3(.90,.925,.95)*gCav;
        // steep faces shed their snow
        float steep=1.-vWN.y;
        gRock=smoothstep(.36,.47,steep+(b.z-.5)*.22+(vnoise(p*.35)-.5)*.12)*(1.-groom);
        if(gRock>.001){
          vec2 q=abs(vWN.x)>abs(vWN.z)?vWPos.zy:vWPos.xy;
          vec3 rk=texture2D(tCliff,q*.16).rgb*.8; vec3 rn=texture2D(tCliffN,q*.16).xyz*2.-1.;
          snow=mix(snow,rk,gRock); gSnowN=normalize(mix(gSnowN,normalize(vWN+vec3(rn.x,rn.y,rn.x)*.7),gRock));
        }
        diffuseColor.rgb=snow;`,
      '#include <roughnessmap_fragment>': `float roughnessFactor=mix(.72,.95,gRock);`,
      '#include <normal_fragment_maps>': `normal=normalize((viewMatrix*vec4(gSnowN,0.)).xyz);`,
      '#include <emissivemap_fragment>': /* glsl */ `
        { // ice crystals: each cell holds a tiny mirror with its own tilt
          vec3 V=normalize(cameraPosition-vWPos), H=normalize(V+uSun);
          float lit=smoothstep(.0,.25,dot(gSnowN,uSun))*(1.-gRock);
          for(int i=0;i<2;i++){
            float sc=i==0?70.:34.; float dd=i==0?11.:38.;
            vec2 cell=floor(vWPos.xz*sc); vec3 r=hash3(cell+float(i)*71.);
            vec3 m=normalize(gSnowN+(r-.5)*1.5);
            vec2 f=fract(vWPos.xz*sc)-.5;
            float g=smoothstep(.9965,.9995,dot(m,H))*smoothstep(.42,.12,length(f))*(1.-smoothstep(dd*.45,dd,gDist));
            totalEmissiveRadiance+=uSunCol*g*lit*(i==0?1.5:1.1);
          }
          // light that sinks in and comes back out
          totalEmissiveRadiance+=vec3(.55,.75,1.)*uSunCol*.012*(1.-gRock)*(1.-smoothstep(0.,.5,dot(gSnowN,uSun)));
        }`,
    },
  });
}

export class Terrain {
  group = new THREE.Group();
  private info: Float32Array; private rows: number; private infoAttrs: THREE.BufferAttribute[] = [];
  mat: THREE.MeshStandardMaterial;

  constructor(readonly track: Track) {
    const t = track, R = (this.rows = t.to - t.from + 1), C = COLS.length;
    const H = new Float32Array(R * C), X = new Float32Array(R * C);
    this.info = new Float32Array(R * C * 3);
    for (let r = 0; r < R; r++) {
      const s = t.from + r, c = t.centre(s), hw = t.half(s);
      for (let k = 0; k < C; k++) {
        const i = r * C + k;
        X[i] = c + COLS[k];
        H[i] = t.ground(X[i], s);
        this.info[i * 3] = 1 - smooth(hw - 1.2, hw + 0.8, Math.abs(COLS[k]));
        this.info[i * 3 + 1] = 1;
      }
    }
    this.mat = snowMaterial({ groomed: true });
    const idx: number[] = [];
    for (let r = 0; r < CHUNK; r++) for (let k = 0; k < C - 1; k++) {
      const a = r * C + k, b = a + 1, d = a + C, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    for (let r0 = 0; r0 < R - 1; r0 += CHUNK) {
      const n = Math.min(CHUNK, R - 1 - r0) + 1;
      const pos = new Float32Array(n * C * 3), nrm = new Float32Array(n * C * 3), inf = new Float32Array(n * C * 3), acr = new Float32Array(n * C);
      for (let r = 0; r < n; r++) for (let k = 0; k < C; k++) {
        const g = (r0 + r) * C + k, i = r * C + k, s = t.from + r0 + r;
        pos.set([X[g], H[g], -s], i * 3);
        const k0 = Math.max(k - 1, 0), k1 = Math.min(k + 1, C - 1), ra = Math.max(r0 + r - 1, 0), rb = Math.min(r0 + r + 1, R - 1);
        const row = (r0 + r) * C, dx = (H[row + k1] - H[row + k0]) / (COLS[k1] - COLS[k0]);
        // columns follow the piste, so remove its sideways drift from the downhill slope
        const drift = (X[rb * C + k] - X[ra * C + k]) / (rb - ra);
        const ds = (H[rb * C + k] - H[ra * C + k]) / (rb - ra) - dx * drift;
        const l = 1 / Math.hypot(dx, 1, ds);
        nrm.set([-dx * l, l, ds * l], i * 3);
        acr[i] = COLS[k];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute('across', new THREE.BufferAttribute(acr, 1));
      const ia = new THREE.BufferAttribute(inf, 3); ia.name = String(r0);
      this.infoAttrs.push(ia);
      geo.setAttribute('info', ia);
      geo.setIndex(n === CHUNK + 1 ? idx : idx.slice(0, (n - 1) * (C - 1) * 6));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, this.mat);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** Paint the soft long-range shadow of something standing at x, s. */
  shade(x: number, s: number, height: number, radius: number, sun: THREE.Vector3) {
    const C = COLS.length, len = Math.min((height * Math.hypot(sun.x, sun.z)) / Math.max(sun.y, 0.12), 34);
    const l = Math.hypot(sun.x, sun.z) || 1, ux = -sun.x / l, us = sun.z / l;                // away from the sun, in (x, s)
    const s0 = Math.floor(Math.min(s, s + us * len) - radius), s1 = Math.ceil(Math.max(s, s + us * len) + radius);
    for (let ss = Math.max(s0, this.track.from); ss <= Math.min(s1, this.track.to); ss++) {
      const c = this.track.centre(ss), row = (ss - this.track.from) * C;
      for (let k = 0; k < C; k++) {
        const dx = c + COLS[k] - x, ds = ss - s, along = dx * ux + ds * us, off = Math.abs(dx * us - ds * ux);
        if (along < -radius || along > len) continue;
        const w = radius * (1 - Math.max(along, 0) / len) + 0.5;
        const f = 1 - 0.8 * smooth(w + 0.8, w * 0.3, off) * smooth(len, len * 0.6, along);
        this.info[(row + k) * 3 + 1] *= f;
      }
    }
  }
  commit() {
    const C = COLS.length;
    for (const a of this.infoAttrs) { const r0 = +a.name; (a.array as Float32Array).set(this.info.subarray(r0 * C * 3, r0 * C * 3 + a.array.length)); a.needsUpdate = true; }
  }
  dispose() { this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.mat.dispose(); }
}

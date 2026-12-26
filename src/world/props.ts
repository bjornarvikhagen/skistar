import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { U, patch, smooth, tex } from '../gfx';
import { rng } from './noise';
import type { Terrain } from './terrain';
import type { Gate, Track } from './track';

export interface Rock { x: number; z: number; r: number; y: number }
const COL = ['#f4553a', '#ffc22e', '#2f9fd6'];

export class Props {
  group = new THREE.Group(); rocks: Rock[] = [];
  flags: { gate: Gate; hit: number; uni: { value: number } }[] = [];
  private chairs: { m: THREE.Object3D; t: number }[] = []; private chairPath!: THREE.CatmullRomCurve3; private balloons: THREE.Object3D[] = [];
  private wood = patch(new THREE.MeshStandardMaterial({ map: tex('wood_col.jpg', { srgb: true }), normalMap: tex('wood_nrm.jpg'), roughness: 0.85, color: 0xd8b090 }));
  private white = patch(new THREE.MeshStandardMaterial({ color: 0xe9eef4, roughness: 0.8 }), { fragHead: 'uniform sampler2D tS;', uniforms: { tS: { value: tex('snow_rough.jpg') } }, frag: { '#include <normal_fragment_maps>': `{ vec3 n=texture2D(tS,vWPos.xz*.35+vWPos.y*.2).xyz*2.-1.; normal=normalize(normal+vec3(n.xy*.28,0.)); }` } });
  private steel = patch(new THREE.MeshStandardMaterial({ color: 0x8d969e, roughness: 0.5, metalness: 0.7 }));

  constructor(readonly track: Track, terrain: Terrain, rocks: GLTF, sun: THREE.Vector3) {
    this.kickers(); this.gates(); this.boulders(rocks, terrain, sun); this.lift(terrain, sun); this.lodge(terrain, sun); this.finish(); this.fly();
  }
  private add<T extends THREE.Object3D>(o: T, cast = true) { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = true; } }); this.group.add(o); return o; }

  private kickers() {
    const m = patch(new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.75 }), {
      uniforms: { tS: { value: tex('snow_rough.jpg') } }, vertHead: 'attribute vec3 k; varying vec3 vK; varying vec3 vWN;', vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vK=k; vWN=normal;' }, sun: 'cloudShade(vWPos)',
      fragHead: 'varying vec3 vK; varying vec3 vWN; uniform sampler2D tS;',
      frag: {
        '#include <color_fragment>': /* glsl */ `// blue dye marks the run-in, sprayed by hand
          float n=vnoise(vWPos.xz*9.)*.5+vnoise(vWPos.xz*31.)*.5; float edge=abs(abs(vK.x)-.86); float ln=smoothstep(.055,.02,edge+(n-.5)*.05);
          float lip=smoothstep(.045,.02,abs(vK.y-.955)+(n-.5)*.03); float d=vK.z>.5?max(ln,lip):0.; diffuseColor.rgb*=vK.z>.5?1.:.80+.2*smoothstep(.25,.7,vnoise(vWPos.xy*vec2(2.2,5.)+vWPos.z*2.2)*.6+n*.4); diffuseColor.rgb=mix(diffuseColor.rgb*.96,vec3(.10,.38,.86),d*(.62+.3*n));`,
        '#include <normal_fragment_maps>': `{ vec3 t=texture2D(tS,vWPos.xz*.4+vWPos.y*.3).xyz*2.-1.; float u=vK.x*26.; float cord=sin(u*6.2831)*(1.-smoothstep(.2,.5,fwidth(u)))*vK.z; vec3 t2=texture2D(tS,vec2(vWPos.x+vWPos.z,vWPos.y)*.55).xyz*2.-1.; float fl=1.-vK.z; vec3 N=normalize(vWN+vec3(t.x*.12+cord*.22+t2.x*fl*.7,t2.y*fl*.7,t.y*.12+t2.x*fl*.5)); normal=normalize((viewMatrix*vec4(N,0.)).xyz); }`,
      },
    });
    for (const j of this.track.jumps) {
      const pos: number[] = [], nr: number[] = [], k: number[] = [], idx: number[] = [], W = 20, L = 44, t = this.track, n = new THREE.Vector3();
      for (let a = 0; a <= L; a++) for (let b = 0; b <= W; b++) { // riding surface
        const s = j.s - j.len + (a / L) * j.len, x = j.x + (b / W - 0.5) * j.w;
        pos.push(x, t.ground(x, s) + j.h * Math.pow(a / L, 2.1) + 0.015 * Math.min(1, a / 4), -s);
        const e = 0.2, sl = (j.h * 2.1 * Math.pow(a / L, 1.1)) / j.len, dx = (t.ground(x + e, s) - t.ground(x - e, s)) / (2 * e), ds = (t.ground(x, s + e) - t.ground(x, s - e)) / (2 * e) + sl;
        n.set(-dx, 1, ds).normalize(); nr.push(n.x, n.y, n.z); k.push((b / W) * 2 - 1, a / L, 1);
        if (a < L && b < W) { const i = a * (W + 1) + b; idx.push(i, i + 1, i + W + 1, i + 1, i + W + 2, i + W + 1); }
      }
      // shovelled flanks and face, slightly splayed
      const skirt = (P: [number, number, number][], out: THREE.Vector3) => { const o = pos.length / 3; P.forEach(([x, y, s]) => { pos.push(x, y, -s, x + out.x * 0.55, t.ground(x + out.x * 0.55, s - out.z * 0.55) - 0.2, -s + out.z * 0.55); for (let q = 0; q < 2; q++) { nr.push(out.x * 0.85, 0.5, out.z * 0.85); k.push(0, 0, 0); } });
        for (let i = 0; i < P.length - 1; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); } };
      const top = (x: number, u: number): [number, number, number] => { const s = j.s - j.len + u * j.len; return [x, t.ground(x, s) + j.h * Math.pow(u, 2.1) + 0.015, s]; };
      for (const sd of [-1, 1]) skirt(Array.from({ length: 30 }, (_, i) => top(j.x + (sd * j.w) / 2, i / 29)), new THREE.Vector3(sd, 0, 0));
      skirt(Array.from({ length: 12 }, (_, i) => top(j.x + (i / 11 - 0.5) * j.w, 1)), new THREE.Vector3(0, 0, -1));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.setAttribute('k', new THREE.Float32BufferAttribute(k, 3)); g.setIndex(idx);
      this.add(new THREE.Mesh(g, m));
      for (const sd of [-1, 1]) this.pennant(j.x + sd * (j.w / 2 + 0.7), j.s - 0.5, 2.3 + j.size * 0.4, COL[j.size]);
    }
  }
  private cloth = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), { vert: { '#include <begin_vertex>': `#include <begin_vertex>
 { vec3 o=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; float w=uTime*6.+o.x*1.7; transformed.z+=sin(w)*uv.x*(.12+.10*uBeat); transformed.x+=cos(w*.7)*uv.x*.05; }` } });
  private flagMat(col: string, hit = { value: 0 }) {
    return { hit, m: patch(new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, roughness: 0.7 }), {
      uniforms: { uHit: hit }, vertHead: 'uniform float uHit;', vert: { '#include <begin_vertex>': `#include <begin_vertex>
        { float k=uv.x; vec3 o=(modelMatrix*vec4(0.,0.,0.,1.)).xyz; float w=uTime*(6.+uHit*9.)+o.z*.7+k*5.+uv.y*1.3; transformed.z+=sin(w)*k*(.07+.18*uHit+.06*uBeat); transformed.y+=cos(w*.8)*k*.025; }` },
      frag: { '#include <emissivemap_fragment>': `totalEmissiveRadiance+=diffuseColor.rgb*(.10+.35*uBeat*.4)*uSunCol*.12;` } }) };
  }
  private pennant(x: number, s: number, h: number, col: string) {
    const g = new THREE.Group(), y = this.track.ground(x, s), p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, h + 0.4, 8), patch(new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.5 })));
    p.position.y = h / 2 - 0.2; const f = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.42, 14, 6).translate(0.31, 0, 0), this.flagMat(col).m); f.position.y = h - 0.24; g.add(p, f); g.position.set(x, y, -s); g.rotation.y = 0.5; this.add(g);
  }
  private gates() {
    const pole = new THREE.CylinderGeometry(0.02, 0.024, 2.1, 10).translate(0, 0.95, 0);
    for (const gate of this.track.gates) {
      const c = COL[gate.colour], { m, hit } = this.flagMat(c), pm = patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 })), g = new THREE.Group();
      for (const sd of [-1, 1]) { // each side: two poles with a panel stretched between
        const x = gate.x + (sd * gate.gap) / 2, q = new THREE.Group(); q.position.set(x, this.track.ground(x, gate.s), -gate.s);
        const a = new THREE.Mesh(pole, pm), b = new THREE.Mesh(pole, pm); b.position.x = sd * 0.72; const f = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.55, 14, 8).translate(0.36, 0, 0), m); f.position.y = 1.5; f.scale.x = sd; q.add(a, b, f); g.add(q);
      }
      this.add(g); this.flags.push({ gate, hit: 0, uni: hit });
    }
  }
  private boulders(gltf: GLTF, terrain: Terrain, sun: THREE.Vector3) {
    const t = this.track, r = rng(t.def.seed + 7), names = ['boulder_01', 'rock_07', 'rock_09', 'rock_face_01', 'rock_face_02'], at: THREE.Matrix4[][] = names.map(() => []);
    const put = (k: number, x: number, s: number, size: number, sink: number) => {
      const y = t.ground(x, s) - sink * size, big = k > 2;
      at[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, -s), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.4, big ? (x < t.centre(s) ? Math.PI / 2 : -Math.PI / 2) + (r() - 0.5) * 0.8 : r() * 6.28, (r() - 0.5) * 0.4)), new THREE.Vector3(size, size, size)));
      const rad = (big ? 3.2 : 0.62) * size; this.rocks.push({ x, z: -s, r: rad, y: y + (big ? 6 : 0.95) * size }); terrain.shade(x, s, (big ? 5 : 1) * size, rad, sun);
    };
    for (let s = 60; s < t.def.length + 60; s += 13) {
      if (r() > 0.42 * t.def.rocks) continue;
      const sd = r() < 0.5 ? -1 : 1, e = 2.5 + r() * r() * 34, x = t.centre(s) + sd * (t.half(s) + e); const k = Math.floor(r() * 3), size = 0.7 + r() * 1.3; put(k, x, s, size, 0.12);
      if (r() < 0.5) put(Math.floor(r() * 3), x + (r() - 0.5) * 4 + sd * 1.5, s + (r() - 0.5) * 4, size * 0.55, 0.1);
    }
    for (let s = 150; s < t.def.length - 40; s += 74) { if (r() > 0.5 * t.def.rocks) continue; const sd = t.def.sides[0] > t.def.sides[1] ? -1 : r() < 0.25 ? -1 : 1; put(3 + Math.floor(r() * 2), t.centre(s) + sd * (t.half(s) + 15 + r() * 16), s, 0.7 + r() * 0.8, 1.1); }
    names.forEach((n, i) => {
      const o = gltf.scene.getObjectByName(n)!; let src: THREE.Mesh | null = null; o.traverse((c) => { if (!src && (c as THREE.Mesh).isMesh) src = c as THREE.Mesh; });
      const base = (src as unknown as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const m = patch(new THREE.MeshStandardMaterial({ map: base.map, normalMap: base.normalMap, roughness: 0.92, color: 0xc9ccd2 }), {
        sun: 'cloudShade(vWPos)', vertHead: 'varying vec3 vWN;', vert: { '#include <begin_vertex>': `#include <begin_vertex>\n vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);` }, fragHead: 'varying vec3 vWN; float gS;',
        frag: { '#include <color_fragment>': `{ float n=vnoise(vWPos.xz*2.1+vWPos.y)*.6+vnoise(vWPos.xz*7.)*.4; gS=smoothstep(.42,.74,vWN.y+(n-.5)*.75); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.91,.95),gS); }`,
          '#include <normal_fragment_maps>': `#include <normal_fragment_maps>\n normal=normalize(mix(normal,normalize((viewMatrix*vec4(normalize(vWN+vec3(0.,.8,0.)),0.)).xyz),gS));` } });
      const im = new THREE.InstancedMesh((src as unknown as THREE.Mesh).geometry, m, Math.max(1, at[i].length)); im.count = at[i].length; at[i].forEach((q, j) => im.setMatrixAt(j, q)); im.computeBoundingSphere(); im.castShadow = im.receiveShadow = true; this.group.add(im);
    });
  }
  private lift(terrain: Terrain, sun: THREE.Vector3) {
    const t = this.track, sd = t.def.sides[0] < t.def.sides[1] ? -1 : 1, pts: THREE.Vector3[] = [], step = 92; let first = true;
    const X = (s: number) => t.centre(s) + sd * (t.half(s) + 15);
    for (let s = -30; s <= t.def.length + 70; s += step) {
      const x = X(s), y = t.ground(x, s), h = 11.5, g = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, h + 2, 16), this.steel); mast.position.y = h / 2 - 1;
      const arm = new THREE.Mesh(new RoundedBoxGeometry(5.6, 0.32, 0.4, 2, 0.06), this.steel); arm.position.y = h - 0.1; g.add(mast, arm);
      for (const q of [-1, 1]) { const w = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.3, 2.6, 2, 0.05), this.steel); w.position.set(q * 2.6, h + 0.2, 0); g.add(w); }
      g.position.set(x, y, -s); this.add(g); terrain.shade(x, s, h, 0.5, sun); this.rocks.push({ x, z: -s, r: 0.42, y: y + h });
      const top = new THREE.Vector3(x, y + h + 0.4, -s); if (!first) { const a = pts[pts.length - 1]; for (const k of [0.25, 0.5, 0.75]) { const m = a.clone().lerp(top, k); m.y -= 2.2 * 4 * k * (1 - k) * 0.6; pts.splice(pts.length, 0, m); } } pts.push(top); first = false;
    }
    this.chairPath = new THREE.CatmullRomCurve3(pts);
    const line = (off: number) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().add(new THREE.Vector3(off, 0, 0)))), pts.length * 6, 0.028, 5); const m = new THREE.Mesh(g, this.steel); m.castShadow = false; this.group.add(m); }; line(-2.6); line(2.6);
    const seat = patch(new THREE.MeshStandardMaterial({ color: '#f4553a', roughness: 0.6 })), G = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
    const frame = mergeGeometries([G(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 8).translate(0, -1.15, 0)), G(new THREE.CylinderGeometry(0.025, 0.025, 2.0, 8).rotateZ(Math.PI / 2).translate(0, -2.3, 0.3)), G(new THREE.CylinderGeometry(0.025, 0.025, 2.0, 8).rotateZ(Math.PI / 2).translate(0, -2.35, -0.55))])!, pad = mergeGeometries([G(new RoundedBoxGeometry(2, 0.1, 0.5, 2, 0.04).translate(0, -2.85, -0.1)), G(new RoundedBoxGeometry(2, 0.5, 0.08, 2, 0.04).rotateX(-0.15).translate(0, -2.5, 0.2))])!;
    const len = this.chairPath.getLength(), n = Math.floor(len / 24) * 2;
    for (let i = 0; i < n; i++) { const c = new THREE.Group(); c.add(new THREE.Mesh(frame, this.steel), new THREE.Mesh(pad, seat)); this.add(c); this.chairs.push({ m: c, t: i / n }); }
  }
  private cabin(w: number, d: number, h: number) {
    const g = new THREE.Group(), uvBox = (a: number, b: number, c: number) => { const q = new THREE.BoxGeometry(a, b, c), p = q.attributes.position, n = q.attributes.normal, u = q.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i)) * 0.45, p.getY(i) * 0.45); return q; };
    const box = (a: number, b: number, c: number, x: number, y: number, z: number, m: THREE.Material) => { const o = new THREE.Mesh(uvBox(a, b, c), m); o.position.set(x, y, z); g.add(o); return o; };
    box(w, h + 1.6, d, 0, h / 2 - 0.8, 0, this.wood);
    const gable = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, w * 0.32)]), ge = new THREE.ExtrudeGeometry(gable, { depth: d, bevelEnabled: false }); ge.translate(0, h, -d / 2); g.add(new THREE.Mesh(ge, this.wood));
    const ang = Math.atan(0.64), rl = (w / 2) / Math.cos(ang) + 0.7;
    for (const s of [-1, 1]) { // eaves, then half a metre of settled snow
      const roof = new THREE.Mesh(uvBox(rl, 0.12, d + 1.4), this.wood); roof.position.set(s * (w / 4 + 0.16), h + w * 0.16 - 0.05, 0); roof.rotation.z = -s * ang; g.add(roof);
      const sn = new THREE.Mesh(new RoundedBoxGeometry(rl + 0.12, 0.52, d + 1.5, 6, 0.24), this.white); sn.position.set(s * (w / 4 + 0.05), h + w * 0.16 + 0.28, 0); sn.rotation.z = -s * ang; g.add(sn);
    }
    const glow = patch(new THREE.MeshStandardMaterial({ color: '#3a2410', emissive: '#ffb04a', emissiveIntensity: 2.2, roughness: 0.2 })), trim = patch(new THREE.MeshStandardMaterial({ color: '#f3ead9', roughness: 0.7 }));
    for (const fz of [-1, 1]) for (const x of [-w * 0.28, w * 0.28]) { box(1.25, 1.15, 0.08, x, h * 0.55, fz * (d / 2 + 0.01), trim); box(0.48, 0.95, 0.1, x - 0.28, h * 0.55, fz * (d / 2 + 0.02), glow); box(0.48, 0.95, 0.1, x + 0.28, h * 0.55, fz * (d / 2 + 0.02), glow); }
    for (const fx of [-1, 1]) { box(0.08, 1.15, 1.3, fx * (w / 2 + 0.01), h * 0.55, 0, trim); box(0.1, 0.95, 1.05, fx * (w / 2 + 0.02), h * 0.55, 0, glow); }
    return g;
  }
  private lodge(terrain: Terrain, sun: THREE.Vector3) {
    const t = this.track, sd = t.def.sides[0] < t.def.sides[1] ? 1 : -1;
    const put = (g: THREE.Group, x: number, s: number, rot: number, h: number, r: number) => { g.position.set(x, t.ground(x, s) + 0.1, -s); g.rotation.y = rot; this.add(g); terrain.shade(x, s, h, r, sun); this.rocks.push({ x, z: -s, r, y: 1e5 }); };
    put(this.cabin(7, 6, 2.9), t.centre(-22) + sd * 25, -22, sd * -0.5, 5, 3.6);
    const e = t.def.length;
    put(this.cabin(12, 9, 4.6), t.centre(e + 62) + sd * 30, e + 62, sd * -0.75, 8, 6); put(this.cabin(6, 5, 2.7), t.centre(e + 84) - sd * 29, e + 84, sd * 0.6, 5, 3.4);
    // bunting between the start and finish cabins and the piste
    for (const s of [-6, e + 30]) { const c = t.centre(s), a = new THREE.Vector3(c - 17, t.ground(c - 17, s) + 5, -s), b = new THREE.Vector3(c + 17, t.ground(c + 17, s) + 5, -s); this.bunting(a, b); }
  }
  private bunting(a: THREE.Vector3, b: THREE.Vector3) {
    const cur = new THREE.QuadraticBezierCurve3(a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, -1.6, 0)), b), rope = new THREE.Mesh(new THREE.TubeGeometry(cur, 40, 0.012, 5), this.steel); this.add(rope);
    for (const p of [a, b]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6, 10), this.wood); m.position.copy(p).add(new THREE.Vector3(0, -2.8, 0)); this.add(m); }
    const cols = [...COL, '#fff4e0', '#ff8fa8'].map((c) => new THREE.Color(c)), tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.24, 0, 0, 0.24, 0, 0, 0, -0.55, 0], 3)); tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1], 2)); tri.setIndex([0, 2, 1]);
    const im = new THREE.InstancedMesh(tri, this.cloth, 45); for (let i = 0; i < 45; i++) { im.setMatrixAt(i, new THREE.Matrix4().setPosition(cur.getPoint((i + 1) / 46))); im.setColorAt(i, cols[i % cols.length]); } this.add(im);
  }
  private finish() { // inflated arch
    const t = this.track, s = t.def.length, c = t.centre(s), y = t.ground(c, s), w = 9.5, h = 6.2, P: THREE.Vector3[] = [];
    P.push(new THREE.Vector3(-w, -0.8, 0)); for (let i = 0; i <= 14; i++) { const a = Math.PI * (1 - i / 14); P.push(new THREE.Vector3(Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55) * w, 1.6 + Math.pow(Math.sin(a), 0.6) * (h - 1.6), 0)); } P.push(new THREE.Vector3(w, -0.8, 0));
    const cv = document.createElement('canvas'); cv.width = 4096; cv.height = 512; const x = cv.getContext('2d')!; x.fillStyle = '#f4553a'; x.fillRect(0, 0, 4096, 512); for (let i = 0; i < 8; i++) { x.fillStyle = ['#ffc22e', '#fff4e0'][i % 2]; x.fillRect(i < 4 ? 220 + i * 130 : 3360 + (i - 4) * 130, 0, 65, 512); }
    x.fillStyle = '#fff8ec'; x.font = '900 190px "Anybody Variable", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const v of [128, 384]) x.fillText('FINISH', 2048, v);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.wrapT = THREE.RepeatWrapping; map.offset.y = 0.0;
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 120, 0.85, 28), patch(new THREE.MeshPhysicalMaterial({ map, roughness: 0.42, clearcoat: 0.25 }), { vert: { '#include <begin_vertex>': '#include <begin_vertex>\n transformed+=normal*(.03*uBeat+.02*sin(uTime*2.+position.x));' } }));
    m.position.set(c, y, -s); this.add(m);
  }
  private fly() { // hot-air balloons, because it is that kind of day
    const pal = [['#f4553a', '#ffc22e', '#fff4e0'], ['#2f9fd6', '#fff4e0', '#ff8fa8'], ['#ffc22e', '#f4553a', '#16324f'], ['#ff8fa8', '#fff4e0', '#2aa889']], t = this.track, L = t.def.length, r = rng(t.def.seed + 3);
    const prof: THREE.Vector2[] = []; for (let i = 0; i <= 30; i++) { const a = i / 30, k = a * Math.PI; prof.push(new THREE.Vector2(i === 30 ? 0.01 : Math.max(1.1, 8.6 * Math.pow(Math.sin(k * 0.5 + 0.12 * Math.sin(k)), 1.35) * (a > 0.62 ? Math.sqrt(Math.max(0, 1 - Math.pow((a - 0.62) / 0.385, 2.2))) : 1)), 4 + a * 18)); }
    const env = new THREE.LatheGeometry(prof, 96), basket = new RoundedBoxGeometry(1.7, 1.2, 1.7, 3, 0.15);
    for (let i = 0; i < 6; i++) {
      const p = pal[i % 4], g = new THREE.Group(), m = patch(new THREE.MeshStandardMaterial({ roughness: 0.65, side: THREE.DoubleSide }), { uniforms: { a: { value: new THREE.Color(p[0]) }, b: { value: new THREE.Color(p[1]) }, c: { value: new THREE.Color(p[2]) } }, vertHead: 'varying vec2 vU;', vert: { '#include <begin_vertex>': `#include <begin_vertex>\n vU=uv; transformed.xz*=1.+.022*abs(sin(uv.x*75.4));` }, fragHead: 'varying vec2 vU; uniform vec3 a,b,c;',
        frag: { '#include <color_fragment>': `{ float k=floor(vU.x*24.); float z=vU.y*9.+${i % 2 ? '(mod(k,2.)<1.?1.:0.)' : 'abs(fract(vU.x*6.)-.5)*3.'}; vec3 q=mod(k,2.)<1.?a:b; if(abs(z-5.2)<.55) q=c; diffuseColor.rgb=q; }`, '#include <emissivemap_fragment>': `totalEmissiveRadiance+=diffuseColor.rgb*uSunCol*.045;` } });
      const e = new THREE.Mesh(env, m), k = new THREE.Mesh(basket, this.wood); g.add(e, k);
      for (const [q, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 4, 4), this.steel); w.position.set(q * 0.75, 2.4, z * 0.75); g.add(w); }
      const s = 260 + (i / 6) * (L + 200) + r() * 80, side = (i % 2 ? 1 : -1) * (45 + r() * 70), x = t.centre(Math.min(s, L)) + side; g.position.set(x, t.ground(t.centre(s), s) + 38 + r() * 34, -s); g.userData.y = g.position.y; g.scale.setScalar(1.05); this.group.add(g); this.balloons.push(g);
    }
    void smooth;
  }
  update(dt: number, cam: THREE.Vector3) {
    const p = new THREE.Vector3();
    for (const c of this.chairs) { c.t = (c.t + dt * 0.0011) % 1; const up = c.t < 0.5; this.chairPath.getPointAt(up ? 1 - c.t * 2 : c.t * 2 - 1, p); c.m.visible = Math.abs(p.z - cam.z) < 420; c.m.position.set(p.x + (up ? 2.6 : -2.6), p.y, p.z); c.m.rotation.set(Math.sin(U.uTime.value * 0.9 + c.t * 90) * 0.035, up ? 0 : Math.PI, 0); }
    this.balloons.forEach((b, i) => { b.position.y = b.userData.y + Math.sin(U.uTime.value * 0.22 + i * 2) * 3; b.rotation.y += dt * 0.03; });
    for (const f of this.flags) { f.hit = Math.max(0, f.hit - dt * 1.3); f.uni.value = f.hit; }
  }
  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as any).isInstancedMesh) m.geometry.dispose(); }); }
}

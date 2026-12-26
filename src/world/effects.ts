import * as THREE from 'three';
import { U, clamp, smooth } from '../gfx';

function puffTexture() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d')!, im = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1, r = Math.hypot(u, v), a = Math.atan2(v, u);
    const lump = 0.12 * Math.sin(a * 3 + 1) + 0.09 * Math.sin(a * 5 + 2.2) + 0.06 * Math.sin(a * 9 + r * 7);
    const d = Math.pow(clamp(1 - r - lump * r, 0, 1), 1.5), k = (j * n + i) * 4;
    im.data[k] = im.data[k + 1] = im.data[k + 2] = 255; im.data[k + 3] = 255 * d * (0.8 + 0.2 * Math.sin(u * 21) * Math.sin(v * 19));
  }
  x.putImageData(im, 0, 0); return new THREE.CanvasTexture(c);
}

/** Snow thrown by the skis: heavy grains that arc, and fine powder that hangs. */
export class Spray {
  points: THREE.Points; private n = 5200; private i = 0;
  private p = new Float32Array(this.n * 3); private v = new Float32Array(this.n * 3); private a = new Float32Array(this.n * 4);
  private life = new Float32Array(this.n); private max = new Float32Array(this.n); private kind = new Uint8Array(this.n); private size = new Float32Array(this.n);
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('a', new THREE.BufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, t: { value: puffTexture() }, uH: { value: 900 } },
      vertexShader: `attribute vec4 a; varying float vA; varying float vR; varying float vK; uniform float uH; varying vec3 vP;
        void main(){ vec4 m=viewMatrix*vec4(position,1.); vA=a.y*smoothstep(.25,1.4,-m.z); vR=a.z; vK=a.w; vP=position; gl_Position=projectionMatrix*m; gl_PointSize=clamp(a.x*uH*projectionMatrix[1][1]*.5/max(-m.z,.1),0.,420.); if(a.y<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform sampler2D t; uniform vec3 uSun,uSunCol,uSky; varying float vA,vR,vK; varying vec3 vP;
        void main(){ vec2 c=gl_PointCoord-.5; float s=sin(vR),k=cos(vR); vec2 r=vec2(c.x*k-c.y*s,c.x*s+c.y*k)+.5; float d=texture2D(t,r).a;
          if(vK>.5) d=smoothstep(.5,.2,length(c));
          vec3 V=normalize(vP-cameraPosition); float fwd=pow(max(dot(V,uSun),0.),5.);      // back-lit powder glows
          vec3 col=uSky*.62+uSunCol*(.17+.38*fwd)*(.75-.5*c.y);
          float al=d*vA; if(al<.004) discard; gl_FragColor=vec4(col,al); }`,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, kind: 0 | 1, size: number, life: number) {
    const i = this.i = (this.i + 1) % this.n;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.kind[i] = kind; this.size[i] = size; this.life[i] = 0; this.max[i] = life; this.a[i * 4 + 2] = Math.random() * 6.28; this.a[i * 4 + 3] = kind;
  }
  burst(at: THREE.Vector3, vel: THREE.Vector3, n: number, power: number) {
    const R = () => Math.random() - 0.5;
    for (let k = 0; k < n; k++) { const g = Math.random() < 0.5 ? 1 : 0;
      this.emit(at.x + R() * 0.9, at.y + 0.05, at.z + R() * 0.9, vel.x * 0.45 + R() * power * 1.7, Math.random() * power * (g ? 1 : 0.55), vel.z * 0.45 + R() * power * 1.7, g as 0 | 1, g ? 0.018 + Math.random() * 0.03 : 0.5 + Math.random() * 0.7, g ? 0.7 + Math.random() * 0.5 : 0.8 + Math.random() * 1.1); }
  }
  update(dt: number, ground: (x: number, s: number) => number) {
    for (let i = 0; i < this.n; i++) {
      if (this.max[i] <= 0) continue;
      const l = (this.life[i] += dt), u = l / this.max[i], j = i * 3;
      if (u >= 1) { this.max[i] = 0; this.a[i * 4 + 1] = 0; continue; }
      const k = this.kind[i], drag = Math.exp(-(k ? 0.7 : 2.6) * dt);
      this.v[j] *= drag; this.v[j + 2] *= drag; this.v[j + 1] = this.v[j + 1] * drag - (k ? 9.8 : 0.9) * dt;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (k && (i & 3) === 0) { const h = ground(this.p[j], -this.p[j + 2]); if (this.p[j + 1] < h) this.max[i] = 0.0001; }
      this.a[i * 4] = k ? this.size[i] : this.size[i] * (0.35 + 1.5 * Math.sqrt(u)); this.a[i * 4 + 1] = k ? 0.95 * (1 - u) : 0.27 * smooth(0, 0.08, u) * (1 - u) * (1 - u * 0.4);
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.a.needsUpdate = true;
  }
}

/** The two lines left behind. A ring of ribbon segments per ski, with a pressed groove and a raised lip. */
export class Trails {
  mesh: THREE.Mesh; private N = 1500; private k = [0, 0]; private last = [new THREE.Vector3(), new THREE.Vector3()]; private pen = [false, false];
  private pos: Float32Array; private dat: Float32Array; private d = [0, 0];
  constructor() {
    const N = this.N; this.pos = new Float32Array(N * 2 * 2 * 3); this.dat = new Float32Array(N * 2 * 2 * 4);
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    for (let t = 0; t < 2; t++) for (let i = 0; i < N; i++) { const a = (t * N + i) * 2, b = (t * N + ((i + 1) % N)) * 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('dat', new THREE.BufferAttribute(this.dat, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide, uniforms: { ...U },
      vertexShader: `attribute vec4 dat; varying vec4 vD; varying vec3 vW; void main(){ vD=dat; vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec4 vD; varying vec3 vW; uniform vec3 uSun,uSunCol,uSky; 
        void main(){ if(vD.w<.01) discard; float u=vD.x; vec2 dir=vec2(cos(vD.z),sin(vD.z));
          float jag=sin(vD.y*31.)*.05+sin(vD.y*83.)*.04; float e=abs(u+jag*step(0.,u));
          float prof=smoothstep(.62,.40,e); float lip=smoothstep(.55,.7,e)*smoothstep(1.,.78,e);
          float side=sign(u)*(smoothstep(.2,.5,e)*smoothstep(.66,.5,e)); float lit=dot(dir*side,normalize(uSun.xz+1e-4));
          vec3 shade=uSky*vec3(.50,.58,.72), bright=uSky*.7+uSunCol*.26;
          vec3 c=mix(shade,bright,clamp(.42+.8*lit+lip*.6,0.,1.)); float a=max(prof*.42,max(abs(side)*.62,lip*.4))*vD.w*(1.-smoothstep(45.,95.,distance(vW,cameraPosition)));
          gl_FragColor=vec4(c,a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
  lift(i: number) { this.pen[i] = false; }
  clear() { this.dat.fill(0); this.pen = [false, false]; this.mesh.geometry.attributes.dat.needsUpdate = true; }
  mark(i: number, p: THREE.Vector3, width: number, depth: number, h: (x: number, s: number) => number) {
    const L = this.last[i], dx = p.x - L.x, dz = p.z - L.z, len = Math.hypot(dx, dz);
    if (this.pen[i] && len < 0.28) return;
    const fresh = !this.pen[i] || len > 4;
    if (fresh) { L.copy(p); this.pen[i] = true; if (len > 4 || len < 0.01) { this.put(i, p, 1, 0, width, 0, h); return; } }
    this.d[i] += len; this.put(i, p, dx / len, dz / len, width, fresh ? 0 : depth, h); L.copy(p);
  }
  private put(i: number, p: THREE.Vector3, tx: number, tz: number, w: number, a: number, h: (x: number, s: number) => number) {
    const k = this.k[i], b = (i * this.N + k) * 2, nx = -tz, nz = tx, an = Math.atan2(nz, nx);
    for (const q of [0, 1]) { const u = q ? 1 : -1, x = p.x + nx * w * u, z = p.z + nz * w * u; this.pos.set([x, h(x, -z) + 0.012, z], (b + q) * 3); this.dat.set([u, this.d[i], an, a], (b + q) * 4); }
    const nxt = (i * this.N + ((k + 1) % this.N)) * 2; this.dat[nxt * 4 + 3] = this.dat[nxt * 4 + 7] = 0;
    this.k[i] = (k + 1) % this.N; this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.dat.needsUpdate = true;
  }
}

const PARTY = ['#ff5a3c', '#ffc93c', '#3fb8e8', '#ff8fa8', '#fff4e0', '#2aa889'].map((c) => new THREE.Color(c));
/** Paper confetti, tumbling, for gates, big landings and the finish. */
export class Confetti {
  mesh: THREE.InstancedMesh; private N = 900; private i = 0; private p: { x: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; t: number }[] = [];
  constructor() {
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.055, 0.085), m, this.N); this.mesh.frustumCulled = false;
    for (let i = 0; i < this.N; i++) { this.p.push({ x: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), t: 0 }); this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); this.mesh.setColorAt(i, PARTY[i % PARTY.length]); }
  }
  pop(at: THREE.Vector3, vel: THREE.Vector3, n: number, power = 5) {
    const R = () => Math.random() - 0.5;
    for (let k = 0; k < n; k++) { const q = this.p[(this.i = (this.i + 1) % this.N)]; q.x.copy(at).add(new THREE.Vector3(R() * 0.3, R() * 0.3, R() * 0.3)); q.v.copy(vel).multiplyScalar(0.82).add(new THREE.Vector3(R() * power * 1.5, Math.random() * power, R() * power * 1.5)); q.r.set(R() * 6, R() * 6, R() * 6); q.w.set(R() * 22, R() * 22, R() * 22); q.t = 2.4 + Math.random() * 1.6; }
  }
  private live = 0;
  update(dt: number) {
    const m = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(); let live = 0;
    this.p.forEach((q, i) => { if (q.t <= 0) return; live++; q.t -= dt; const d = Math.exp(-1.9 * dt); q.v.multiplyScalar(d); q.v.y -= 3.4 * dt; q.v.x += Math.sin(q.t * 7 + i) * 1.6 * dt; q.x.addScaledVector(q.v, dt); q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt; const s = clamp(q.t * 2, 0, 1); this.mesh.setMatrixAt(i, m.compose(q.x, Q.setFromEuler(q.r), S.set(s, s, s))); });
    if (live || this.live) this.mesh.instanceMatrix.needsUpdate = true; this.live = live;
  }
}

/** Ice crystals drifting in the air around the camera. */
export function diamondDust() {
  const n = 900, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) p[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U },
    vertexShader: `uniform float uTime; varying float vA; void main(){ vec3 S=vec3(26.,14.,26.); vec3 w=position*S+vec3(uTime*.5,-uTime*.55,uTime*.3)+sin(uTime*.7+position.yzx*40.)*.25;
      vec3 c=cameraPosition; vec3 q=mod(w-c,S)-S*.5+c; vec4 v=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*v; float tw=pow(.5+.5*sin(uTime*(3.+position.x*5.)+position.y*90.),10.); vA=tw*smoothstep(13.,5.,-v.z)*smoothstep(.6,2.,-v.z); gl_PointSize=clamp(30./max(-v.z,.1),1.5,7.); }`,
    fragmentShader: `uniform vec3 uSunCol; varying float vA; void main(){ float d=smoothstep(.5,.0,length(gl_PointCoord-.5)); gl_FragColor=vec4(uSunCol*d*vA*.55,1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6; return m;
}

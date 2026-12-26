import * as THREE from 'three';
import { U } from '../gfx';
import { clamp, smooth } from '../math';
import type { Ground } from './mountain';

/** A lumpy white cloud with soft edges. */
function puffTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 2 - 1;
      const v = (y / size) * 2 - 1;
      const r = Math.hypot(u, v);
      const angle = Math.atan2(v, u);
      const lumps =
        0.12 * Math.sin(angle * 3 + 1) +
        0.09 * Math.sin(angle * 5 + 2.2) +
        0.06 * Math.sin(angle * 9 + r * 7);
      const density = clamp(1 - r - lumps * r, 0, 1) ** 1.5;
      const wisps = 0.8 + 0.2 * Math.sin(u * 21) * Math.sin(v * 19);
      image.data.set([255, 255, 255, 255 * density * wisps], (y * size + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

export const POWDER = 0;
export const GRAIN = 1;
type Kind = typeof POWDER | typeof GRAIN;

const COUNT = 5200;
const jitter = () => Math.random() - 0.5;

/** Snow thrown by the skis: heavy grains that arc, and fine powder that hangs. */
export class Spray {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private next = 0;
  private pos = new Float32Array(COUNT * 3);
  private vel = new Float32Array(COUNT * 3);
  /** for the shader, four numbers per particle: size, opacity, rotation, kind */
  private look = new Float32Array(COUNT * 4);
  private age = new Float32Array(COUNT);
  /** seconds a particle lives; 0 when it is not in use */
  private lifetime = new Float32Array(COUNT);
  private kind = new Uint8Array(COUNT);
  private size = new Float32Array(COUNT);

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const changing = (array: Float32Array, size: number) =>
      new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', changing(this.pos, 3));
    geometry.setAttribute('a', changing(this.look, 4));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...U, t: { value: puffTexture() }, uH: { value: 900 } },
      vertexShader: `attribute vec4 a; varying float vA; varying float vR; varying float vK; uniform float uH; varying vec3 vP;
        void main(){ vec4 m=viewMatrix*vec4(position,1.); vA=a.y*smoothstep(.25,1.4,-m.z); vR=a.z; vK=a.w; vP=position; gl_Position=projectionMatrix*m; gl_PointSize=clamp(a.x*uH*projectionMatrix[1][1]*.5/max(-m.z,.1),0.,420.); if(a.y<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform sampler2D t; uniform vec3 uSun,uSunCol,uSky; varying float vA,vR,vK; varying vec3 vP;
        void main(){ vec2 c=gl_PointCoord-.5; float s=sin(vR),k=cos(vR); vec2 r=vec2(c.x*k-c.y*s,c.x*s+c.y*k)+.5; float d=texture2D(t,r).a;
          if(vK>.5) d=smoothstep(.5,.2,length(c));
          vec3 V=normalize(vP-cameraPosition); float fwd=pow(max(dot(V,uSun),0.),5.);      // back-lit powder glows
          vec3 col=uSky*.62+uSunCol*(.17+.38*fwd)*(.75-.5*c.y);
          float al=d*vA; if(al<.004) discard; gl_FragColor=vec4(col,al); }`,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Particles are drawn as squares of pixels, so they need to know how big the picture is. */
  setPictureHeight(pixels: number) {
    this.points.material.uniforms.uH.value = pixels;
  }

  /** Adds one particle. The oldest one is used again when they run out. */
  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    kind: Kind,
    size: number,
    lifetime: number,
  ) {
    this.next = (this.next + 1) % COUNT;
    const i = this.next;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.kind[i] = kind;
    this.size[i] = size;
    this.age[i] = 0;
    this.lifetime[i] = lifetime;
    this.look[i * 4 + 2] = Math.random() * 6.28;
    this.look[i * 4 + 3] = kind;
  }

  /** A puff in all directions, for landings and falls. */
  burst(at: THREE.Vector3, vel: THREE.Vector3, count: number, power: number) {
    for (let k = 0; k < count; k++) {
      const grain = Math.random() < 0.5;
      this.emit(
        at.x + jitter() * 0.9,
        at.y + 0.05,
        at.z + jitter() * 0.9,
        vel.x * 0.45 + jitter() * power * 1.7,
        Math.random() * power * (grain ? 1 : 0.55),
        vel.z * 0.45 + jitter() * power * 1.7,
        grain ? GRAIN : POWDER,
        grain ? 0.018 + Math.random() * 0.03 : 0.5 + Math.random() * 0.7,
        grain ? 0.7 + Math.random() * 0.5 : 0.8 + Math.random() * 1.1,
      );
    }
  }

  update(dt: number, ground: Ground) {
    for (let i = 0; i < COUNT; i++) {
      if (this.lifetime[i] > 0) {
        this.updateParticle(i, dt, ground);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.a.needsUpdate = true;
  }

  private updateParticle(i: number, dt: number, ground: Ground) {
    const { pos, vel, look } = this;
    const age = this.age[i] + dt;
    const life = age / this.lifetime[i]; // 0 to 1
    this.age[i] = age;
    if (life >= 1) {
      this.lifetime[i] = 0;
      look[i * 4 + 1] = 0;
      return;
    }
    const isGrain = this.kind[i] === GRAIN;
    const [x, y, z] = [i * 3, i * 3 + 1, i * 3 + 2];
    const drag = Math.exp(-(isGrain ? 0.7 : 2.6) * dt);
    vel[x] *= drag;
    vel[z] *= drag;
    vel[y] = vel[y] * drag - (isGrain ? 9.8 : 0.9) * dt;
    pos[x] += vel[x] * dt;
    pos[y] += vel[y] * dt;
    pos[z] += vel[z] * dt;
    // finding the ground costs time, so only every fourth grain lands; the rest just fade
    if (isGrain && i % 4 === 0 && pos[y] < ground(pos[x], -pos[z])) {
      this.lifetime[i] = 0.0001;
    }
    look[i * 4] = isGrain ? this.size[i] : this.size[i] * (0.35 + 1.5 * Math.sqrt(life));
    look[i * 4 + 1] = isGrain
      ? 0.95 * (1 - life)
      : 0.27 * smooth(0, 0.08, life) * (1 - life) * (1 - life * 0.4);
  }
}

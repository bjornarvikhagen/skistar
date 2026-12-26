import * as THREE from 'three';
import { U } from '../gfx';
import type { Ground } from './mountain';

/** marks per ski before the oldest is used again */
const MARKS = 1500;
/** metres between marks; a longer gap starts a new line */
const SPACING = 0.28;
const LONGEST_GAP = 4;

interface Line {
  /** the next mark to write, 0 to MARKS */
  next: number;
  /** whether the ski is on the snow */
  drawing: boolean;
  last: THREE.Vector3;
  length: number;
}

/** The two lines left behind: a ring of ribbon segments per ski, with a pressed groove and a raised lip. */
export class Trails {
  readonly mesh: THREE.Mesh;
  /** each mark has two points, left and right */
  private pos = new Float32Array(2 * MARKS * 2 * 3);
  /** for the shader, four numbers per point: side, distance along, angle, depth */
  private info = new Float32Array(2 * MARKS * 2 * 4);
  private lines: Line[] = [0, 1].map(() => ({
    next: 0,
    drawing: false,
    last: new THREE.Vector3(),
    length: 0,
  }));

  constructor() {
    const index: number[] = [];
    for (let line = 0; line < 2; line++) {
      for (let i = 0; i < MARKS; i++) {
        const a = (line * MARKS + i) * 2;
        const b = (line * MARKS + ((i + 1) % MARKS)) * 2;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    const changing = (array: Float32Array, size: number) =>
      new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(index);
    geometry.setAttribute('position', changing(this.pos, 3));
    geometry.setAttribute('dat', changing(this.info, 4));
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
        side: THREE.DoubleSide,
        uniforms: { ...U },
        vertexShader: `attribute vec4 dat; varying vec4 vD; varying vec3 vW; void main(){ vD=dat; vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec4 vD; varying vec3 vW; uniform vec3 uSun,uSunCol,uSky; 
        void main(){ if(vD.w<.01) discard; float u=vD.x; vec2 dir=vec2(cos(vD.z),sin(vD.z));
          float jag=sin(vD.y*31.)*.05+sin(vD.y*83.)*.04; float e=abs(u+jag*step(0.,u));
          float prof=smoothstep(.62,.40,e); float lip=smoothstep(.55,.7,e)*smoothstep(1.,.78,e);
          float side=sign(u)*(smoothstep(.2,.5,e)*smoothstep(.66,.5,e)); float lit=dot(dir*side,normalize(uSun.xz+1e-4));
          vec3 shade=uSky*vec3(.50,.58,.72), bright=uSky*.7+uSunCol*.26;
          vec3 c=mix(shade,bright,clamp(.42+.8*lit+lip*.6,0.,1.)); float a=max(prof*.42,max(abs(side)*.62,lip*.4))*vD.w*(1.-smoothstep(45.,95.,distance(vW,cameraPosition)));
          gl_FragColor=vec4(c,a); }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** The ski left the snow. */
  lift(ski: number) {
    this.lines[ski].drawing = false;
  }

  clear() {
    this.info.fill(0);
    for (const line of this.lines) {
      line.drawing = false;
    }
    this.mesh.geometry.attributes.dat.needsUpdate = true;
  }

  /** Continues a ski's line to `at`. `width` is half the groove, `depth` 0 to 1. */
  mark(ski: number, at: THREE.Vector3, width: number, depth: number, ground: Ground) {
    const line = this.lines[ski];
    const dx = at.x - line.last.x;
    const dz = at.z - line.last.z;
    const gap = Math.hypot(dx, dz);
    if (line.drawing && gap < SPACING) {
      return;
    }
    const isNew = !line.drawing || gap > LONGEST_GAP;
    if (isNew) {
      line.next = (line.next + 1) % MARKS; // leaves the invisible end of the line before this one
    }
    line.drawing = true;
    line.last.copy(at);
    if (isNew && (gap > LONGEST_GAP || gap < 0.01)) {
      this.write(ski, at, 1, 0, width, 0, ground); // no direction yet
      return;
    }
    line.length += gap;
    this.write(ski, at, dx / gap, dz / gap, width, isNew ? 0 : depth, ground);
  }

  /** `tx`, `tz` is the way the ski travels. */
  private write(
    ski: number,
    at: THREE.Vector3,
    tx: number,
    tz: number,
    width: number,
    depth: number,
    ground: Ground,
  ) {
    const line = this.lines[ski];
    const first = (ski * MARKS + line.next) * 2;
    const angle = Math.atan2(tx, -tz);
    line.next = (line.next + 1) % MARKS;
    // The ring joins the newest mark to the oldest ones. Two of those are hidden, since a piece shows if either end
    // does, and the first of them is moved here.
    const end = (ski * MARKS + line.next) * 2;
    const afterEnd = (ski * MARKS + ((line.next + 1) % MARKS)) * 2;
    [-1, 1].forEach((side, i) => {
      const x = at.x - tz * width * side;
      const z = at.z + tx * width * side;
      const place = [x, ground(x, -z) + 0.012, z];
      this.pos.set(place, (first + i) * 3);
      this.info.set([side, line.length, angle, depth], (first + i) * 4);
      this.pos.set(place, (end + i) * 3);
      this.info.set([side, line.length, angle, 0], (end + i) * 4);
      this.info[(afterEnd + i) * 4 + 3] = 0;
    });
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.dat.needsUpdate = true;
  }
}

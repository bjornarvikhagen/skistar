import * as THREE from 'three';
import { U } from '../../gfx';

const BILLOWS = 640;
/** seconds one lasts */
const LIFE = 4.2;

/** The cloud of an avalanche: big soft billows that are thrown up where the front is, swell, and drift off. */
export class PowderCloud {
  readonly mesh: THREE.Mesh;
  private from: THREE.InstancedBufferAttribute;
  private drift: THREE.InstancedBufferAttribute;
  private next = 0;
  private quietSince = 0;

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    const shape = new THREE.InstancedBufferGeometry();
    shape.index = quad.index;
    shape.attributes.position = quad.attributes.position;
    // where and when it began; which way it goes, and how big it gets
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(BILLOWS * 4).fill(-1e4), 4);
    this.drift = new THREE.InstancedBufferAttribute(new Float32Array(BILLOWS * 4), 4);
    shape.setAttribute('from', this.from);
    shape.setAttribute('drift', this.drift);
    shape.instanceCount = BILLOWS;
    this.mesh = new THREE.Mesh(
      shape,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...U },
        vertexShader: /* glsl */ `attribute vec4 from,drift; uniform float uTime; varying vec2 vP; varying float vA,vS,vUp;
        void main(){ float t=(uTime-from.w)/${LIFE.toFixed(1)}; vP=position.xy; vUp=position.y; vS=fract(from.x*.37+from.z*.61); vA=0.; gl_Position=vec4(2.,2.,2.,1.);
          if(t<0.||t>1.) return; float slow=1.-exp(-2.6*t); vec3 p=from.xyz+vec3(drift.x,0.,drift.z)*slow*1.6; float size=drift.w*(.35+.65*sqrt(t)); p.y+=size*.45+drift.y*slow;
          vec4 v=viewMatrix*vec4(p,1.); float turn=vS*6.28+t*(vS-.5)*1.5; vec2 q=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*position.xy; vP=q; v.xy+=position.xy*size;
          vA=smoothstep(0.,.05,t)*pow(1.-t,1.1)*.95*smoothstep(2.5,13.,-v.z); gl_Position=projectionMatrix*v; }`,
        fragmentShader: /* glsl */ `uniform vec3 uSky,uSunCol,uSun; varying vec2 vP; varying float vA,vS,vUp;
        float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ if(vA<.01) discard; float r=length(vP); vec2 w=vP*2.2+vS*40.; float lumps=n(w)*.55+n(w*2.3)*.3+n(w*4.9)*.15; float body=smoothstep(1.,.35,r+(lumps-.5)*.75);
          vec3 toSun=normalize((viewMatrix*vec4(uSun,0.)).xyz); vec3 normal=normalize(vec3(vP+(lumps-.5)*.7,sqrt(max(.05,1.-r*r)))); float lit=max(0.,dot(normal,toSun)*.75+.25)*(.55+.45*lumps); float under=smoothstep(-.9,.5,vUp);
          gl_FragColor=vec4(uSky*mix(.36,.6,under)+uSunCol*.24*lit,body*vA); }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** One more billow at a place, moving with `vx` and `vz`. */
  add(x: number, y: number, z: number, vx: number, vz: number, size: number) {
    const i = this.next;
    this.next = (i + 1) % BILLOWS;
    this.from.setXYZW(i, x, y, z, U.uTime.value);
    this.drift.setXYZW(i, vx, 1 + size * 0.25, vz, size);
    this.from.needsUpdate = this.drift.needsUpdate = true;
    this.mesh.visible = true;
    this.quietSince = U.uTime.value;
  }
  update() {
    if (this.mesh.visible && U.uTime.value - this.quietSince > LIFE) {
      this.mesh.visible = false;
    }
  }
}

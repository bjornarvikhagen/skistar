import * as THREE from 'three';
import { U } from '../gfx';
import { ROOMS } from '../indoors';

const FLAKES = 9000;

/** Falling snow around the camera. Every flake that leaves the box comes back on the other side. */
export class Snowfall {
  readonly points: THREE.Points;
  private size = { value: 700 };

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const places = Float32Array.from({ length: FLAKES * 3 }, () => Math.random());
    geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...U, uHeight: this.size },
        vertexShader: /* glsl */ `uniform float uTime,uHeight,uSnowing; uniform vec4 uRoom[${ROOMS}],uRoomShape[${ROOMS}]; uniform vec2 uRoomTurn[${ROOMS}]; varying float vA;
        void main(){ vec3 S=vec3(38.,22.,38.); float k=.7+.6*fract(position.x*91.7);
          vec3 w=position*S+vec3(uTime*1.9,-uTime*(1.5+k*.9),uTime*.8)+sin(uTime*(.6+k)+position.yzx*50.)*vec3(.5,.12,.5);
          vec3 q=mod(w-cameraPosition,S)-S*.5+cameraPosition; vec4 v=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*v;
          bool in_=false; // none in the lodge and the cabins
          for(int i=0;i<${ROOMS};i++){ vec3 r=q-uRoom[i].xyz; vec2 t=uRoomTurn[i]; vec4 S_=uRoomShape[i]; r=vec3(r.x*t.x-r.z*t.y,r.y,r.x*t.y+r.z*t.x);
            in_=in_||(uRoom[i].w>.5&&abs(r.x)<S_.x+.6&&r.z<S_.y+.6&&r.z>-S_.y-(i==0?2.6:1.2)&&r.y<S_.z+(S_.x-abs(r.x))*S_.w); }
          float away=length(q-cameraPosition); vA=in_?0.:smoothstep(19.,12.,away)*smoothstep(.5,1.6,away)*(.55+.45*k);
          gl_PointSize=vA>0.?clamp(uHeight*.016*k/max(-v.z,.1),1.6,uHeight*.02):0.; }`,
        fragmentShader: /* glsl */ `uniform vec3 uSky,uSunCol; uniform float uNight; varying float vA;
        void main(){ float d=smoothstep(.5,.12,length(gl_PointCoord-.5)); vec3 c=uSky*1.15+uSunCol*.12+vec3(.09,.09,.1)*uNight; gl_FragColor=vec4(c,d*vA*.85); }`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  setPictureHeight(pixels: number) {
    this.size.value = pixels;
  }

  update(howThick: number) {
    this.points.visible = howThick > 0.01;
    this.points.geometry.setDrawRange(0, Math.round(FLAKES * howThick));
  }
}

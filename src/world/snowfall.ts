import * as THREE from 'three';
import { U } from '../gfx';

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
        vertexShader: /* glsl */ `uniform float uTime,uHeight,uSnowing; uniform vec4 uRoom,uRoomShape; uniform vec2 uRoomTurn; varying float vA;
        void main(){ vec3 S=vec3(38.,22.,38.); float k=.7+.6*fract(position.x*91.7);
          vec3 w=position*S+vec3(uTime*1.9,-uTime*(1.5+k*.9),uTime*.8)+sin(uTime*(.6+k)+position.yzx*50.)*vec3(.5,.12,.5);
          vec3 q=mod(w-cameraPosition,S)-S*.5+cameraPosition; vec4 v=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*v;
          vec3 r=q-uRoom.xyz; r=vec3(r.x*uRoomTurn.x-r.z*uRoomTurn.y,r.y,r.x*uRoomTurn.y+r.z*uRoomTurn.x); // none in the lodge
          float roof=uRoomShape.z+(uRoomShape.x-abs(r.x))*uRoomShape.w; bool in_=abs(r.x)<uRoomShape.x+.6&&r.z<uRoomShape.y+.6&&r.z>-uRoomShape.y-2.6&&r.y<roof&&uRoom.w>.5;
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

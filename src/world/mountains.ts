import * as THREE from 'three';
import { tex } from '../gfx';
import { SKY_AT, type SkyUniforms } from './sky';
import type { TrackDef } from './track';

/** The size of the real map, and the height that white stands for, in metres. */
const SPAN = 47700;
const TOP = 2000;
/** Everything here is kilometres away, so it is squeezed into the very back of the depth buffer. */
const FAR_Z = `gl_Position.z=(.9992+.0007*clamp(length(wp.xyz-cameraPosition)/60000.,0.,1.))*gl_Position.w;`;

export interface Heights {
  /** height, slope to the east, slope to the south, and how much sky each place sees */
  texture: THREE.DataTexture;
  /** metres above the sea; x and y go from 0 to 1 */
  at(x: number, y: number): number;
}
let heights: Promise<Heights> | undefined;
/** The height map is the same for every track, so it is read only once. */
export function loadHeights() {
  heights ??= readHeights();
  return heights;
}

/** 16 bits of height over red and green, sky view in blue. */
async function readHeights(): Promise<Heights> {
  const image = new Image();
  image.src = `${import.meta.env.BASE_URL}assets/mountains.png`;
  await image.decode();
  const size = image.width;
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, size, size).data;
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    height[i] = ((pixels[i * 4] * 256 + pixels[i * 4 + 1]) / 65535) * TOP;
  }
  const cell = SPAN / size;
  const data = new Uint16Array(size * size * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < size; y++) {
    const north = Math.max(y - 1, 0);
    const south = Math.min(y + 1, size - 1);
    for (let x = 0; x < size; x++) {
      const west = Math.max(x - 1, 0);
      const east = Math.min(x + 1, size - 1);
      const i = y * size + x;
      const eastwards = height[y * size + east] - height[y * size + west];
      const southwards = height[south * size + x] - height[north * size + x];
      data[i * 4] = half(height[i]);
      data[i * 4 + 1] = half(eastwards / ((east - west) * cell));
      data[i * 4 + 2] = half(southwards / ((south - north) * cell));
      data[i * 4 + 3] = half(pixels[i * 4 + 2] / 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  const nearest = (v: number) => Math.round(v * (size - 1));
  return { texture, at: (x, y) => height[nearest(y) * size + nearest(x)] };
}

/** The Lyngen Alps and the fjord around the track, from real elevation data. */
export function makeMountains({ map }: TrackDef, { texture, at }: Heights, uniforms: SkyUniforms) {
  // the track may start higher than the real mountain, but never inside it
  const altitude = Math.max(map.altitude, at(map.x, map.y) * 1.05 + 90);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      tH: { value: texture },
      tCliff: { value: tex('cliff_col.jpg', { srgb: true }) },
      tDetail: { value: tex('snow_rough.jpg') },
      uAt: { value: new THREE.Vector3(map.x, map.y, map.heading) },
      uAlt: { value: altitude },
    },
    vertexShader: /* glsl */ `uniform sampler2D tH; uniform vec3 uAt; uniform float uAlt; varying vec2 vM; varying vec3 vW;
    void main(){ vec2 m=uv; m.y=1.-m.y; vM=m; float h=textureLod(tH,m,0.).r;
      vec2 k=(m-uAt.xy)*${SPAN.toFixed(1)}; float c=cos(uAt.z),s=sin(uAt.z);
      // map x is east and y is south; downhill (-z) looks along the heading
      vec2 g=vec2(k.x*c+k.y*s, -k.x*s+k.y*c);
      float r=length(g); float drop=r*r/12742000.;
      float hole=smoothstep(2600.,900.,r);
      vec4 wp=vec4(g.x, h*1.55-uAlt-drop-hole*(260.+h*.5), g.y, 1.); vW=wp.xyz;
      gl_Position=projectionMatrix*viewMatrix*wp; ${FAR_Z} }`,
    fragmentShader: /* glsl */ `${SKY_AT}
    uniform sampler2D tH,tCliff,tDetail; uniform vec3 uAt,uSun,uSunCol,uSky,uFog,uFogSun; uniform float uTime; varying vec2 vM; varying vec3 vW;
    void main(){
      vec4 t=texture2D(tH,vM); float c=cos(uAt.z),s=sin(uAt.z);
      vec3 det=texture2D(tDetail,vM*150.).xyz, det2=texture2D(tDetail,vM*37.).xyz;
      vec2 g=t.yz*1.5+(det.xy-.5)*.42+(det2.xy-.5)*.50;
      vec2 gr=vec2(g.x*c+g.y*s,-g.x*s+g.y*c); vec3 N=normalize(vec3(-gr.x,1.,-gr.y));
      vec3 V=normalize(vW-cameraPosition); float dist=length(vW-cameraPosition);
      float slope=length(t.yz); vec3 col;
      float vis=t.a, nl=max(dot(N,uSun),0.);
      float shore=smoothstep(2.,9.,t.r+(det.z-.5)*6.); vec3 sea=vec3(0.);
      if(shore<1.){
        vec2 w=vW.xz*.004; vec3 rn=normalize(vec3((texture2D(tDetail,w+uTime*.002).xy-.5)*.10,1.).xzy);
        vec3 R=reflect(V,rn); R.y=abs(R.y)+.02;
        float F=.03+.97*pow(1.-max(dot(-V,rn),0.),5.);
        sea=mix(vec3(.010,.045,.075)*uSky,skyAt(normalize(R)),F*.8);
        sea+=uSunCol*pow(max(dot(normalize(R),uSun),0.),420.)*1.2;
      }
      {
        vec3 rock=texture2D(tCliff,vM*210.).rgb*.55+texture2D(tCliff,vM*47.).rgb*.3; rock=mix(vec3(dot(rock,vec3(.33))),rock,.35)*vec3(.62,.68,.80);
        float hold=1.-smoothstep(.50,.86,slope*(.62+.76*det.z)+(det2.z-.5)*.62);
        vec3 a=mix(rock,vec3(.88,.91,.95),hold);
        float wood=(1.-smoothstep(170.,430.,t.r+(det2.z-.5)*330.))*smoothstep(3.,18.,t.r)*(1.-smoothstep(.8,1.3,slope));
        a=mix(a,vec3(.045,.062,.055)+vec3(.20)*smoothstep(.62,.9,det.z),wood*.86);
        col=a*(uSunCol*nl*.3183*smoothstep(.3,.85,vis)+uSky*(.25+.75*vis)*(.55+.35*N.y)); col=mix(sea,col,shore);
      }
      float f=1.-exp(-pow(dist/42000.,1.15)); f=max(f,smoothstep(20000.,34000.,dist)*.93);
      f=mix(f,1.,.26*exp(-max(t.r,0.)/160.)*smoothstep(2000.,16000.,dist));      // valley haze
      vec3 h=mix(uFog,uFogSun,pow(max(dot(V,uSun),0.),6.));
      gl_FragColor=vec4(mix(col,h,f),1.); }`,
  });
  const mountains = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 640, 640), material);
  mountains.frustumCulled = false;
  mountains.renderOrder = -9;
  return mountains;
}

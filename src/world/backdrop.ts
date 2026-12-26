import * as THREE from 'three';
import skies from '../../public/assets/skies.json';
import { U, tex } from '../gfx';
import type { TrackDef } from './track';

const SPAN = 47700, TOP = 2000;
/** Everything here is kilometres away, so it is squeezed into the very back of the depth buffer. */
const FAR_Z = `gl_Position.z=(.9992+.0007*clamp(length(wp.xyz-cameraPosition)/60000.,0.,1.))*gl_Position.w;`;
const SKY = /* glsl */ `
uniform sampler2D tSky; uniform float uTurn;
vec3 skyAt(vec3 d){ float u=atan(d.x,-d.z)/6.28318530718+uTurn; float v=1.-acos(clamp(d.y,0.,1.))/1.57079632679;
  return pow(textureLod(tSky,vec2(fract(u),clamp(v,.002,.998)),0.).rgb,vec3(2.4))*6.; }`;

export const LOOKS = {
  day: { sun: new THREE.Color(1, 0.955, 0.88).multiplyScalar(8.4), minEl: 0, exposure: 0.42, fog: 0.00052, fogMul: 0.92, sunFog: 1.25, env: 0.82, ground: 1.15 },
  golden: { sun: new THREE.Color(1, 0.74, 0.45).multiplyScalar(9.5), minEl: 0.27, exposure: 0.5, fog: 0.00075, fogMul: 0.95, sunFog: 1.9, env: 0.95, ground: 0.9 },
  dusk: { sun: new THREE.Color(1, 0.56, 0.46).multiplyScalar(6.4), minEl: 0.24, exposure: 0.62, fog: 0.00068, fogMul: 1.0, sunFog: 1.5, env: 1.0, ground: 0.8 },
};

let heights: Promise<{ tex: THREE.DataTexture; at: (x: number, y: number) => number }> | null = null;
function loadHeights() {
  return (heights ??= (async () => {
    const img = new Image();
    img.src = `${import.meta.env.BASE_URL}assets/mountains.png`;
    await img.decode();
    const n = img.width, cv = new OffscreenCanvas(n, n), cx = cv.getContext('2d', { willReadFrequently: true })!;
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, n, n).data, h = new Float32Array(n * n), out = new Uint16Array(n * n * 4);
    for (let i = 0; i < n * n; i++) h[i] = ((px[i * 4] * 256 + px[i * 4 + 1]) / 65535) * TOP;
    const cell = SPAN / n, f = THREE.DataUtils.toHalfFloat;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, xa = Math.max(x - 1, 0), xb = Math.min(x + 1, n - 1), ya = Math.max(y - 1, 0), yb = Math.min(y + 1, n - 1);
      out[i * 4] = f(h[i]);
      out[i * 4 + 1] = f((h[y * n + xb] - h[y * n + xa]) / ((xb - xa) * cell));
      out[i * 4 + 2] = f((h[yb * n + x] - h[ya * n + x]) / ((yb - ya) * cell));
      out[i * 4 + 3] = f(px[i * 4 + 2] / 255);
    }
    const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
    return { tex: t, at: (x: number, y: number) => h[Math.round(y * (n - 1)) * n + Math.round(x * (n - 1))] };
  })());
}

export class Backdrop {
  group = new THREE.Group();
  env!: THREE.Texture;
  sunDir = new THREE.Vector3();

  static async make(def: TrackDef, renderer: THREE.WebGLRenderer) {
    const b = new Backdrop(), info = skies[def.sky], look = LOOKS[def.sky];
    const [hm, sky] = await Promise.all([loadHeights(), new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}assets/sky_${def.sky}.jpg`)]);
    sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.wrapS = THREE.RepeatWrapping; sky.colorSpace = THREE.NoColorSpace;
    const el = Math.max(info.elevation, look.minEl);
    b.sunDir.set(Math.sin(def.sunAz) * Math.cos(el), Math.sin(el), -Math.cos(def.sunAz) * Math.cos(el));
    const disc = new THREE.Vector3(Math.sin(def.sunAz) * Math.cos(info.elevation), Math.sin(info.elevation), -Math.cos(def.sunAz) * Math.cos(info.elevation));
    const horizon = new THREE.Color(...(info.horizon as [number, number, number])), avg = new THREE.Color(...(info.average as [number, number, number]));
    U.uSun.value.copy(b.sunDir);
    U.uSunCol.value.copy(look.sun);
    U.uSky.value.copy(avg);
    U.uFog.value.copy(horizon).multiplyScalar(look.fogMul);
    U.uFogSun.value.copy(look.sun).multiplyScalar(look.sunFog / 6).lerp(horizon, 0.25);
    U.uFogDen.value = look.fog;
    const shared = { ...U, tSky: { value: sky }, uTurn: { value: info.azimuth / (Math.PI * 2) - def.sunAz / (Math.PI * 2) }, uDisc: { value: disc } };

    const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), new THREE.ShaderMaterial({
      uniforms: { ...shared, uGround: { value: new THREE.Color(0, 0, 0) }, uEnv: { value: 0 } }, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z=.99995*p.w; }`,
      fragmentShader: /* glsl */ `${SKY} uniform vec3 uFog,uFogSun,uSun,uSunCol,uDisc,uGround; uniform float uEnv; varying vec3 vD;
        void main(){ vec3 d=normalize(vD); vec3 c=skyAt(d);
          float s=max(dot(d,uDisc),0.);
          if(uEnv<.5){
            c+=uSunCol*(smoothstep(.99993,.99997,s)*14.+pow(s,1400.)*.7+pow(s,90.)*.07);
            c=mix(mix(uFog,uFogSun,pow(max(dot(d,uSun),0.),6.)),c,smoothstep(-.01,.10,d.y));
          } else c=mix(uGround,min(c,vec3(4.)),smoothstep(-.03,.03,d.y));
          gl_FragColor=vec4(c,1.); }`,
    }));
    dome.frustumCulled = false; dome.renderOrder = -10;

    // light probe: the same sky above, bright snow below
    const envMat = (dome.material as THREE.ShaderMaterial).clone();
    envMat.uniforms = { ...shared, uGround: { value: avg.clone().multiplyScalar(0.62).add(look.sun.clone().multiplyScalar(0.055)).multiplyScalar(look.ground) }, uEnv: { value: 1 } };
    const probe = new THREE.Scene(); probe.add(new THREE.Mesh(dome.geometry, envMat));
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(probe, 0.01, 1, 2000);
    b.env = rt.texture; pm.dispose();

    const n = 640, geo = new THREE.PlaneGeometry(1, 1, n, n);
    const land = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: {
        ...shared, tH: { value: hm.tex }, tCliff: { value: tex('cliff_col.jpg', { srgb: true }) }, tDetail: { value: tex('snow_rough.jpg') },
        uAt: { value: new THREE.Vector3(def.map.x, def.map.y, def.map.heading) },
        uAlt: { value: Math.max(def.map.altitude, hm.at(def.map.x, def.map.y) * 1.05 + 90) },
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
      fragmentShader: /* glsl */ `${SKY}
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
    }));
    land.frustumCulled = false; land.renderOrder = -9;
    b.group.add(dome, land);
    return b;
  }
  dispose() { this.env.dispose(); this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); }); }
}

import * as THREE from 'three';
import { tex } from '../gfx';
import { SKY_AT, type SkyUniforms } from './sky';

/** The size of the real map, and the height that white stands for, in metres. */
const SPAN = 47700;
const TOP = 2000;
/** Where on that map we are (0 to 1), which way is downhill (radians from north), and the height of the summit. */
const HERE = { x: 0.735, y: 0.66, heading: -1.75, altitude: 1060 };
/** Everything here is kilometres away, so it is squeezed into the very back of the depth buffer. */
const FAR_Z = `gl_Position.z=(.9992+.0007*clamp(length(wp.xyz-cameraPosition)/60000.,0.,1.))*gl_Position.w;`;

export interface Heights {
  /** height, slope to the east, slope to the south, and how much sky each place sees */
  texture: THREE.DataTexture;
  /** metres above the sea; x and y go from 0 to 1 */
  at(x: number, y: number): number;
}
let heights: Promise<Heights> | undefined;
/** The height map is read only once. */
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

/** The Lyngen Alps and the fjord around our mountain, from real elevation data. */
export function makePeaks({ texture, at }: Heights, uniforms: SkyUniforms) {
  // our mountain may be higher than the real mountain, but never inside it
  const altitude = Math.max(HERE.altitude, at(HERE.x, HERE.y) * 1.05 + 90);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      tH: { value: texture },
      tCliff: { value: tex('cliff_col.jpg', { srgb: true }) },
      tDetail: { value: tex('snow_rough.jpg') },
      uAt: { value: new THREE.Vector3(HERE.x, HERE.y, HERE.heading) },
      uAlt: { value: altitude },
    },
    vertexShader: /* glsl */ `uniform sampler2D tH; uniform vec3 uAt; uniform float uAlt; varying vec2 vM; varying vec3 vW;
    void main(){ vec2 m=position.xy; vM=m; float h=textureLod(tH,m,0.).r;
      vec2 k=(m-uAt.xy)*${SPAN.toFixed(1)}; float c=cos(uAt.z),s=sin(uAt.z);
      // map x is east and y is south; downhill (-z) looks along the heading
      vec2 g=vec2(k.x*c+k.y*s, -k.x*s+k.y*c);
      float r=length(g); float drop=r*r/12742000.;
      float hole=smoothstep(2600.,900.,r);
      vec4 wp=vec4(g.x, h*1.55-uAlt-drop-hole*(260.+h*.5), g.y, 1.); vW=wp.xyz;
      gl_Position=projectionMatrix*viewMatrix*wp; ${FAR_Z} }`,
    fragmentShader: /* glsl */ `${SKY_AT}
    uniform sampler2D tH,tCliff,tDetail; uniform vec3 uAt,uSun,uSunCol,uSky,uFog,uFogSun; uniform float uTime,uSnowing; varying vec2 vM; varying vec3 vW;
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
      f=mix(f,1.,max(uCloud*.45,uSnowing*.985)); // hidden by falling snow
      vec3 h=mix(uFog,uFogSun,pow(max(dot(V,uSun),0.),6.));
      gl_FragColor=vec4(mix(col,h,f),1.); }`,
  });
  return new Peaks(altitude, material);
}

/** Squares of land along each side of the map, and steps along each side of a square. */
const TILES = 10;
const STEPS = 64;

/** The land in squares, so that only those in front of the camera have to be drawn. */
export class Peaks {
  readonly group = new THREE.Group();
  private tiles: { mesh: THREE.Mesh; bounds: THREE.Sphere }[] = [];

  constructor(altitude: number, material: THREE.Material) {
    const { x, y, heading } = HERE;
    const index = tileIndex();
    const size = SPAN / TILES;
    const radius = size * Math.SQRT1_2 + TOP;
    for (let row = 0; row < TILES; row++) {
      for (let column = 0; column < TILES; column++) {
        const mesh = new THREE.Mesh(tileGeometry(row, column, index), material);
        mesh.frustumCulled = false; // only the shader knows where the land is; `update` does this instead
        mesh.renderOrder = 9; // after the snow and the trees, which hide most of it
        this.group.add(mesh);
        // the same turn as in the shader
        const east = ((column + 0.5) / TILES - x) * SPAN;
        const south = ((row + 0.5) / TILES - y) * SPAN;
        const cos = Math.cos(heading);
        const sin = Math.sin(heading);
        const centre = new THREE.Vector3(
          east * cos + south * sin,
          TOP / 2 - altitude,
          south * cos - east * sin,
        );
        this.tiles.push({ mesh, bounds: new THREE.Sphere(centre, radius) });
      }
    }
  }

  update({ planes }: THREE.Frustum) {
    const sides = planes.slice(0, 4); // not the far one: the mountains are behind it
    for (const { mesh, bounds } of this.tiles) {
      mesh.visible = sides.every((plane) => plane.distanceToPoint(bounds.center) > -bounds.radius);
    }
  }
}

/** Points on the map from 0 to 1, x to the east and y to the south. */
function tileGeometry(row: number, column: number, index: THREE.BufferAttribute) {
  const points = new Float32Array((STEPS + 1) ** 2 * 2);
  for (let i = 0; i < points.length / 2; i++) {
    points[i * 2] = (column + (i % (STEPS + 1)) / STEPS) / TILES;
    points[i * 2 + 1] = (row + Math.floor(i / (STEPS + 1)) / STEPS) / TILES;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 2));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(); // three.js would look for one in the flat points
  return geometry;
}

function tileIndex() {
  const index: number[] = [];
  for (let row = 0; row < STEPS; row++) {
    for (let column = 0; column < STEPS; column++) {
      const a = row * (STEPS + 1) + column;
      const b = a + STEPS + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return new THREE.BufferAttribute(new Uint16Array(index), 1);
}

import * as THREE from 'three';
import { patch, tex } from '../../gfx';
import { floorShade, ROOM_SHAPE } from './plan';

/** What the rest of the mountain is built from; the lodge shares it. */
export interface SharedMaterials {
  wood: THREE.Material;
  steel: THREE.Material;
  settledSnow: THREE.Material;
}

/** Metres that one copy of each texture covers. Shapes are given texture coordinates in these. */
export const TILE = {
  planks: 2.1,
  cladding: 1.3,
  floor: 2,
  stone: 2,
  beam: 1.3,
  pine: 1.4,
  leather: 0.7,
  fur: 0.42,
  wood: 2.2,
};

const picture = (name: string, srgb = false, flip = true) =>
  tex(`lodge/${name}.webp`, { srgb, flip, repeat: flip });

/** Tilt sits in red and green of the normal map; blue holds the roughness. */
const PACKED = {
  '#include <roughnessmap_fragment>':
    'float roughnessFactor=clamp(roughness*texture2D(normalMap,vNormalMapUv).b,.05,1.);',
  '#include <normal_fragment_maps>': /* glsl */ `{ vec2 q=(texture2D(normalMap,vNormalMapUv).xy*2.-1.);
    normal=normalize(tbn*vec3(q*normalScale,sqrt(max(0.,1.-dot(q,q))))); }`,
};

/** Specks of light from the mirror ball at \`uBall\`, wandering over floor, walls and roof. */
const SPECKS = /* glsl */ `
  if(uRoom[0].w>.5){ vec3 r=toRoom(vWPos-uRoom[0].xyz,0)-uBall; float far=length(r); vec3 d=r/far;
    vec2 a=vec2((atan(d.x,d.z)+uTime*.22)*7.,asin(clamp(d.y,-1.,1.))*9.); vec2 c=floor(a); vec2 f=fract(a)-.5+(hash3(c).xy-.5)*.5;
    float on=step(.45,hash1(c+7.)); vec3 tone=mix(vec3(1.,.42,.25),mix(vec3(1.,.8,.35),vec3(.35,.7,1.),step(.6,hash1(c+3.))),.75);
    totalEmissiveRadiance+=diffuseColor.rgb*tone*on*smoothstep(.17,.09,length(f*vec2(1.,1.)))*(.55+1.6*uBeat)*exp(-far*.22)*uSpecks; }`;

/** How many people can throw a soft shadow on the floor. */
export const FEET = 24;
export const feet = { value: Array.from({ length: FEET }, () => new THREE.Vector3(0, -1e4, 0)) };

const SHADE_HEAD = `uniform sampler2D tShade; uniform vec3 uFeet[${FEET}]; float shade_;`;
/** Worked out before the room is lit, used on all of its light. */
const SHADE = /* glsl */ `{ vec3 r=toRoom(vWPos-uRoom[0].xyz,0); shade_=roomHere()==0?texture2D(tShade,r.xz/(uRoomShape[0].xy*2.)+.5).r:1.;
  for(int i=0;i<${FEET};i++){ vec3 d=vWPos-uFeet[i]; shade_*=1.-.6*exp(-dot(d.xz,d.xz)*9.)*step(abs(d.y),.8); } }
  material.diffuseContribution*=shade_; material.specularColorBlended*=shade_;`;

interface SurfaceOptions extends THREE.MeshStandardMaterialParameters {
  tilt?: number;
  /** catches the specks of the mirror ball at this strength */
  specks?: number;
  /** soft shadows of furniture and feet */
  shade?: THREE.Texture;
}
const BALL = { value: new THREE.Vector3() };

function surface(name: string, { tilt = 1, specks = 0, shade, ...more }: SurfaceOptions = {}) {
  return patch(
    new THREE.MeshStandardMaterial({
      map: picture(`${name}_col`, true),
      normalMap: picture(`${name}_nrm`),
      normalScale: new THREE.Vector2(tilt, tilt),
      vertexColors: true,
      ...more,
    }),
    {
      uniforms: { uBall: BALL, uSpecks: { value: specks }, tShade: { value: shade }, uFeet: feet },
      fragHead: `${specks ? 'uniform vec3 uBall; uniform float uSpecks;' : ''}${shade ? SHADE_HEAD : ''}`,
      frag: {
        ...PACKED,
        ...(specks && { '#include <emissivemap_fragment>': SPECKS }),
        ...(shade && { '#include <aomap_fragment>': SHADE }),
      },
    },
  );
}

/** Floorboards that are darker under the furniture and around feet, as no lamp here casts real shadows. */
function floor() {
  const [columns, rows] = [270, 180];
  const { x: halfX, z: halfZ } = ROOM_SHAPE;
  const shades = new Uint8Array(columns * rows);
  for (let i = 0; i < shades.length; i++) {
    const x = ((((i % columns) + 0.5) / columns) * 2 - 1) * halfX;
    const z = (((Math.floor(i / columns) + 0.5) / rows) * 2 - 1) * halfZ;
    shades[i] = 255 * floorShade(x, z);
  }
  const shade = new THREE.DataTexture(shades, columns, rows, THREE.RedFormat);
  shade.magFilter = shade.minFilter = THREE.LinearFilter;
  shade.needsUpdate = true;
  return surface('floor', { roughness: 0.62, specks: 1.6, shade });
}

/** The models from `things.glb`, all on one picture. */
function things() {
  return patch(
    new THREE.MeshStandardMaterial({
      map: picture('things_col', true, false),
      normalMap: picture('things_nrm', false, false),
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    {
      frag: {
        ...PACKED,
        // below half is roughness, above half is roughness of bare metal
        '#include <roughnessmap_fragment>':
          'float packed_=texture2D(normalMap,vNormalMapUv).b, bare=step(.5,packed_), roughnessFactor=clamp(packed_*2.-bare,.12,1.);',
        '#include <metalnessmap_fragment>': 'float metalnessFactor=bare;',
      },
    },
  );
}

/** Window glass: a faint mirror from close by. From far away it hides the room and just glows. */
function glass() {
  return patch(
    new THREE.MeshStandardMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      premultipliedAlpha: true,
    }),
    {
      frag: {
        '#include <opaque_fragment>': /* glsl */ `
        float far=distance(vWPos,cameraPosition), glow=smoothstep(55.,130.,far);
        float face=min(1.,abs(dot(normal,normalize(vViewPosition)))), mirror=.03+.6*pow(1.-face,5.);
        vec3 inside=vec3(1.,.58,.27)*(1.15+.35*vnoise(vWPos.xy*1.3+vWPos.z));
        float cover=mix(mirror,1.,glow);
        gl_FragColor=vec4(mix(totalSpecular,inside,glow)/cover,cover); // three.js multiplies by the cover`,
      },
    },
  );
}

/** Bulbs, embers and everything else that shines by itself, in the colour of its points. */
function glow() {
  return patch(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.4, vertexColors: true }), {
    frag: {
      '#include <color_fragment>': 'vec3 shine_=vColor.rgb;',
      '#include <emissivemap_fragment>': 'totalEmissiveRadiance+=shine_*(1.+.35*uBeat);',
    },
  });
}

function ice() {
  return patch(
    new THREE.MeshStandardMaterial({ color: 0xcfe4f2, roughness: 0.12, transparent: true, opacity: 0.72 }),
  );
}

/** Everything the lodge is made of. A name here is one draw call inside, one outside, or both. */
export function lodgeMaterials(shared: SharedMaterials, ball: THREE.Vector3) {
  BALL.value.copy(ball);
  return {
    ...shared,
    planks: surface('planks', { tilt: 0.8, specks: 1 }),
    cladding: surface('cladding', { side: THREE.DoubleSide }),
    floor: floor(),
    stone: surface('stone', { color: 0xf2ece6, tilt: 1.3 }),
    beam: surface('beam'),
    pine: surface('pine', { roughness: 0.8 }),
    leather: surface('leather', { side: THREE.DoubleSide }),
    fur: surface('fur', { tilt: 1.6, side: THREE.DoubleSide }),
    things: things(),
    /** plain things in the colour of their points: mugs, skis, jackets, loudspeakers */
    paint: patch(
      new THREE.MeshStandardMaterial({ roughness: 0.42, vertexColors: true, side: THREE.DoubleSide }),
    ),
    cloth: patch(
      new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }),
    ),
    glass: glass(),
    /** the paint of cars */
    lacquer: patch(
      new THREE.MeshPhysicalMaterial({
        roughness: 0.38,
        metalness: 0.25,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        vertexColors: true,
      }),
    ),
    /** windows that are too dark to look through */
    pane: patch(new THREE.MeshStandardMaterial({ color: 0x0b0e11, roughness: 0.07 })),
    rooms: rooms(),
    glow: glow(),
    ice: ice(),
  };
}

/**
 * Windows of houses nobody can enter. Behind the glass every pane shows a room that isn't there: the shader follows the
 * line of sight to its walls, floor and lamp. The texture coordinates are metres across the wall.
 */
function rooms() {
  return patch(new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.06 }), {
    vertHead: 'varying vec2 vPane;',
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vPane=uv;' },
    fragHead: 'varying vec2 vPane;',
    frag: {
      '#include <emissivemap_fragment>': /* glsl */ `{
        vec3 out_=normalize(inverseTransformDirection(normal,viewMatrix)), across=normalize(cross(vec3(0.,1.,0.),out_));
        vec3 way=normalize(vWPos-cameraPosition); vec3 ray=vec3(dot(way,across),way.y,max(-dot(way,out_),.05));
        const vec3 size=vec3(3.4,2.5,3.2); vec2 room=floor(vPane/size.xy); vec2 at=vPane-room*size.xy; float who=hash1(room+floor(vWPos.xz*.07)*3.1);
        vec3 far=vec3(((ray.x>0.?size.x:0.)-at.x)/(abs(ray.x)<1e-3?1e-3:ray.x),((ray.y>0.?size.y:0.)-at.y)/(abs(ray.y)<1e-3?1e-3:ray.y),size.z/ray.z);
        float t=min(far.x,min(far.y,far.z)); vec3 p=vec3(at,0.)+ray*t;
        vec3 wall=mix(vec3(.62,.36,.18),vec3(.70,.52,.34),step(.5,who)); float board=.86+.14*step(.08,fract(p.y*5.));
        vec3 c=far.y<=t+1e-3?(ray.y>0.?vec3(.42,.27,.15):vec3(.30,.17,.09)):wall*board;
        if(far.z<=t+1e-3){ // on the back wall: a picture, and a shelf
          vec2 q=p.xy-vec2(1.+who*1.4,1.45); if(abs(q.x)<.36&&abs(q.y)<.27) c=mix(vec3(.12,.24,.33),vec3(.75,.42,.22),smoothstep(-.1,.15,q.y+sin(q.x*9.+who*6.)*.07))*.8;
          if(abs(p.y-.85)<.04) c*=.45; }
        vec3 lamp=vec3(size.x*(.3+.4*who),1.95,1.5); float gap=length(p-lamp); c*=.25+1.5/(1.+gap*gap*1.1);
        float bulb=length(cross(ray,lamp-vec3(at,0.))); c+=vec3(1.,.72,.4)*smoothstep(.17,.13,bulb)*step(0.,t-1.2)*1.6;
        c*=mix(.35,1.,smoothstep(.0,.35,at.x)*smoothstep(size.x,size.x-.35,at.x)); // curtains
        float isHome=step(.22,hash1(room*1.7+floor(vWPos.xz*.07)+9.));
        c*=vec3(1.,.8,.55)*mix(.5,1.15,uNight)*mix(mix(.35,.05,uNight),1.,isHome);
        // from far away the little rooms would flicker
        totalEmissiveRadiance+=mix(c,vec3(.62,.36,.16)*mix(.55,1.3,uNight)*isHome,smoothstep(45.,110.,distance(vWPos,cameraPosition))); }`,
    },
  });
}

export type LodgeMaterials = ReturnType<typeof lodgeMaterials>;

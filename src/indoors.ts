import * as THREE from 'three';

/** How many lamps can light a room, the fire included. */
export const LAMPS = 8;
/** The lodge, and whichever cabin is closest. */
export const ROOMS = 2;
/** Exposure for a camera that stands in the room. Outside, each time of day has its own. */
export const INDOOR_EXPOSURE = 0.66;

const many = <T>(count: number, make: () => T) => Array.from({ length: count }, make);

/**
 * The rooms in the world: rectangles under a gabled roof, the first with a porch in front. Every material knows about
 * them through `patch`, so whatever is carried inside gets the light of the room. `w` of `uRoom` is 0 without a room.
 */
export const ROOM = {
  /** the middle of the floor */
  uRoom: { value: many(ROOMS, () => new THREE.Vector4(0, -1e4, 0, 0)) },
  /** cosine and sine of its turn */
  uRoomTurn: { value: many(ROOMS, () => new THREE.Vector2(1, 0)) },
  /** half the width, half the depth, height of the walls, steepness of the roof */
  uRoomShape: { value: many(ROOMS, () => new THREE.Vector4(1, 1, 1, 1)) },
  /** `LAMPS` for each room, in its own directions; `w` is 1 for a lamp with a shade, which lights downwards */
  uLampAt: { value: many(ROOMS * LAMPS, () => new THREE.Vector4()) },
  uLampCol: { value: many(ROOMS * LAMPS, () => new THREE.Color(0, 0, 0)) },
};

/** Goes after the functions of three.js, because it fills in their `ReflectedLight`. */
export const INDOORS = /* glsl */ `
uniform vec4 uRoom[${ROOMS}], uRoomShape[${ROOMS}], uLampAt[${ROOMS * LAMPS}]; uniform vec2 uRoomTurn[${ROOMS}]; uniform vec3 uLampCol[${ROOMS * LAMPS}];
vec3 toRoom(vec3 v, int room){ vec2 t=uRoomTurn[room]; return vec3(v.x*t.x-v.z*t.y, v.y, v.x*t.y+v.z*t.x); }
int roomHere(){ vec2 d=vWPos.xz-uRoom[1].xz; return uRoom[1].w>.5&&dot(d,d)<60.?1:0; }
// Replaces most of the sky's light by that of the lamps. n and v point away from the surface, in the world.
// Returns how much of the sky is left.
float lightRoom(vec3 n, vec3 v, vec3 colour, vec3 shine, float rough, inout ReflectedLight light){
  int room=roomHere(); vec4 shape=uRoomShape[room]; vec3 d=vWPos-uRoom[room].xyz;
  if(dot(d.xz,d.xz)>300.||abs(d.y-4.)>5.) return 1.;
  vec3 p=toRoom(d,room); float front=p.z+shape.y; // metres behind the front wall
  float under=shape.z+(shape.x-abs(p.x))*shape.w-p.y;
  if(under<-.06||abs(p.x)>shape.x+.06||p.z>shape.y+.06||front<(room==0?-3.2:-.12)) return 1.; // cabins have no porch
  n=toRoom(n,room); v=toRoom(v,room);
  bool porch=front<-.16;
  // daylight comes in through the glass in front, and only a little of it gets far
  float sky=porch?mix(.55,.95,smoothstep(-1.,-3.2,front)):.05+.26*exp(-front*.55)*(.55-.45*n.z);
  light.indirectDiffuse*=sky; light.indirectSpecular*=porch?sky:sky*.35;
  float far=length(vWPos-cameraPosition);
  if(!porch){ float in_=1.-smoothstep(38.,55.,far); light.directDiffuse*=in_; light.directSpecular*=in_*.35; } // no sharp shadows there
  vec3 sum=porch?vec3(0.):vec3(1.,.76,.54)*(.50+.16*n.y)*(.6+.4*smoothstep(5.,0.,p.y)), gleam=vec3(0.);
  float a=max(rough*rough,.03); a*=a;
  for(int i=0;i<${LAMPS};i++){
    vec4 lamp=uLampAt[room*${LAMPS}+i]; vec3 l=lamp.xyz-p; float r2=dot(l,l); l*=inversesqrt(r2);
    bool outside=lamp.z<-shape.y;
    float reach=outside==porch?1.:porch?.22:0.;
    float shade=mix(1.,.16+.84*smoothstep(-.25,.35,l.y),lamp.w);
    vec3 e=uLampCol[room*${LAMPS}+i]*(reach*shade/(r2+.6)); float nl=dot(n,l);
    sum+=e*max((nl+.22)/1.22,0.);
    float nh=max(dot(n,normalize(l+v)),0.), k=nh*nh*(a-1.)+1.;
    gleam+=e*max(nl,0.)*min(a/(12.57*k*k),14.);
  }
  if(!porch){ // the windows, mirrored in polished wood
    vec3 r=reflect(-v,n);
    if(r.z<-.02){ vec2 at=(p+r*(front/-r.z)).xy; float soft=.15+rough*2.5;
      float glass=smoothstep(-soft,soft,at.y-.75)*smoothstep(-soft,soft,shape.z+(shape.x-abs(at.x))*shape.w-.5-at.y)*smoothstep(-soft,soft,shape.x-.7-abs(at.x));
      gleam+=uSky*glass*.55*(1.-rough)*exp(-front*.12); }
    gleam+=vec3(1.,.6,.32)*.10*(1.-rough);
  }
  light.directDiffuse+=colour*sum*.3183;
  light.directSpecular+=gleam*(shine+(1.-shine)*pow(1.-clamp(dot(n,v),0.,1.),5.)*(1.-rough)*.7);
  return porch?sky:sky*.35;
}`;

/** Runs once all other light is known. `uRoom[0].w` is the same for the whole picture, so without a room this is free. */
export const LIGHT_ROOM = /* glsl */ `
if(uRoom[0].w>.5){ float sky=lightRoom(inverseTransformDirection(normal,viewMatrix), inverseTransformDirection(normalize(vViewPosition),viewMatrix),
  material.diffuseContribution, material.specularColorBlended, material.roughness, reflectedLight);
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect*=sky;
  #endif
}
vec3 totalDiffuse =`;

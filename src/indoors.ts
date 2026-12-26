import * as THREE from 'three';

/** How many lamps can light a room, the fire included. */
export const LAMPS = 8;
/** Exposure for a camera that stands in the room. Outside, each time of day has its own. */
export const INDOOR_EXPOSURE = 0.66;

const many = <T>(make: () => T) => Array.from({ length: LAMPS }, make);

/**
 * The one room in the world, a rectangle under a gabled roof with a porch in front. Every material knows about it
 * through `patch`, so whatever is carried inside gets the light of the room. `w` of `uRoom` is 0 without a room.
 */
export const ROOM = {
  /** the middle of the floor */
  uRoom: { value: new THREE.Vector4(0, -1e4, 0, 0) },
  /** cosine and sine of its turn */
  uRoomTurn: { value: new THREE.Vector2(1, 0) },
  /** half the width, half the depth, height of the walls, steepness of the roof */
  uRoomShape: { value: new THREE.Vector4(1, 1, 1, 1) },
  /** in the room's own directions; `w` is 1 for a lamp with a shade, which lights downwards */
  uLampAt: { value: many(() => new THREE.Vector4()) },
  uLampCol: { value: many(() => new THREE.Color(0, 0, 0)) },
};

/** Goes after the functions of three.js, because it fills in their `ReflectedLight`. */
export const INDOORS = /* glsl */ `
uniform vec4 uRoom, uRoomShape, uLampAt[${LAMPS}]; uniform vec2 uRoomTurn; uniform vec3 uLampCol[${LAMPS}];
vec3 toRoom(vec3 v){ return vec3(v.x*uRoomTurn.x-v.z*uRoomTurn.y, v.y, v.x*uRoomTurn.y+v.z*uRoomTurn.x); }
// Replaces most of the sky's light by that of the lamps. n and v point away from the surface, in the world.
// Returns how much of the sky is left.
float lightRoom(vec3 n, vec3 v, vec3 colour, vec3 shine, float rough, inout ReflectedLight light){
  vec3 d=vWPos-uRoom.xyz;
  if(dot(d.xz,d.xz)>300.||abs(d.y-4.)>5.) return 1.;
  vec3 p=toRoom(d); float front=p.z+uRoomShape.y; // metres behind the front wall
  float under=uRoomShape.z+(uRoomShape.x-abs(p.x))*uRoomShape.w-p.y;
  if(under<-.06||abs(p.x)>uRoomShape.x+.06||p.z>uRoomShape.y+.06||front<-3.2) return 1.;
  n=toRoom(n); v=toRoom(v);
  bool porch=front<-.16;
  // daylight comes in through the glass in front, and only a little of it gets far
  float sky=porch?mix(.55,.95,smoothstep(-1.,-3.2,front)):.05+.26*exp(-front*.55)*(.55-.45*n.z);
  light.indirectDiffuse*=sky; light.indirectSpecular*=porch?sky:sky*.35;
  float far=length(vWPos-cameraPosition);
  if(!porch){ float in_=1.-smoothstep(38.,55.,far); light.directDiffuse*=in_; light.directSpecular*=in_*.35; } // no sharp shadows there
  vec3 sum=porch?vec3(0.):vec3(1.,.76,.54)*(.50+.16*n.y)*(.6+.4*smoothstep(5.,0.,p.y)), gleam=vec3(0.);
  float a=max(rough*rough,.03); a*=a;
  for(int i=0;i<${LAMPS};i++){
    vec3 l=uLampAt[i].xyz-p; float r2=dot(l,l); l*=inversesqrt(r2);
    bool outside=uLampAt[i].z<-uRoomShape.y;
    float reach=outside==porch?1.:porch?.22:0.;
    float shade=mix(1.,.16+.84*smoothstep(-.25,.35,l.y),uLampAt[i].w);
    vec3 e=uLampCol[i]*(reach*shade/(r2+.6)); float nl=dot(n,l);
    sum+=e*max((nl+.22)/1.22,0.);
    float nh=max(dot(n,normalize(l+v)),0.), k=nh*nh*(a-1.)+1.;
    gleam+=e*max(nl,0.)*min(a/(12.57*k*k),14.);
  }
  if(!porch){ // the windows, mirrored in polished wood
    vec3 r=reflect(-v,n);
    if(r.z<-.02){ vec2 at=(p+r*(front/-r.z)).xy; float soft=.15+rough*2.5;
      float glass=smoothstep(-soft,soft,at.y-.75)*smoothstep(-soft,soft,uRoomShape.z+(uRoomShape.x-abs(at.x))*uRoomShape.w-.5-at.y)*smoothstep(-soft,soft,8.3-abs(at.x));
      gleam+=uSky*glass*.55*(1.-rough)*exp(-front*.12); }
    gleam+=vec3(1.,.6,.32)*.10*(1.-rough);
  }
  light.directDiffuse+=colour*sum*.3183;
  light.directSpecular+=gleam*(shine+(1.-shine)*pow(1.-clamp(dot(n,v),0.,1.),5.)*(1.-rough)*.7);
  return porch?sky:sky*.35;
}`;

/** Runs once all other light is known. `uRoom.w` is the same for the whole picture, so without a room this is free. */
export const LIGHT_ROOM = /* glsl */ `
if(uRoom.w>.5){ float sky=lightRoom(inverseTransformDirection(normal,viewMatrix), inverseTransformDirection(normalize(vViewPosition),viewMatrix),
  material.diffuseContribution, material.specularColorBlended, material.roughness, reflectedLight);
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect*=sky;
  #endif
}
vec3 totalDiffuse =`;

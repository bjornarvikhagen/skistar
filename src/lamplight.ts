import * as THREE from 'three';

/** The brightest a lamp on the map can be. */
export const LAMP_RANGE = 8;

/**
 * Lamps outside. There are far too many for real lights, so the ground is painted once with how much lamplight reaches
 * every place (see `src/world/lamps.ts`), and everything that stands there gets the same. The headlamp of the player and
 * the lights of the party move, so they are worked out for every point.
 */
export const NIGHT_LIGHTS = {
  tLamps: { value: null as THREE.Texture | null },
  /** left and top edge in metres, and one over the size */
  uLampArea: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** where the headlamp is, how strong it is, and which way it shines */
  uTorch: { value: new THREE.Vector4(0, -1e4, 0, 0) },
  uTorchWay: { value: new THREE.Vector3(0, 0, -1) },
  /** the middle of the dance floor and how far its lights reach, and their colour now */
  uParty: { value: new THREE.Vector4(0, -1e4, 0, 1) },
  uPartyCol: { value: new THREE.Color(0, 0, 0) },
};

export const LAMPLIGHT = /* glsl */ `
uniform sampler2D tLamps; uniform vec4 uLampArea, uTorch, uParty; uniform vec3 uTorchWay, uPartyCol; uniform float uNight;
vec3 lampsAt(vec3 n){
  vec3 lamp=texture2D(tLamps,(vec2(vWPos.x,-vWPos.z)-uLampArea.xy)*uLampArea.zw).rgb; lamp*=lamp*${LAMP_RANGE.toFixed(1)};
  vec3 sum=lamp*(.55+.45*n.y);
  if(uTorch.w>0.){ vec3 d=vWPos-uTorch.xyz; float r=length(d); d/=max(r,.01); float c=dot(d,uTorchWay);
    sum+=vec3(1.,.95,.86)*uTorch.w*(smoothstep(.80,.985,c)+.12*smoothstep(.2,.8,c))*(.4+.6*max(dot(n,-d),0.))*smoothstep(.8,2.6,r)/(1.+r*r*.0035); }
  vec3 p=vWPos-uParty.xyz; float near=max(0.,1.-length(p)/uParty.w);
  if(near>0.){ float a=atan(p.x,p.z+1e-4); float beam=.35+1.1*pow(max(0.,.5+.5*sin(a*5.+uTime*.9)),4.)+.8*pow(max(0.,.5+.5*sin(a*3.-uTime*.6+length(p)*.35)),6.);
    sum+=mix(uPartyCol,uPartyCol.brg,.5+.5*sin(a*2.+uTime*.7))*beam*near*near*(.5+.5*n.y); }
  return sum*uNight; }`;

/** Goes before the light of the room is worked out. By day it costs nothing. */
export const LAMPS_ON = /* glsl */ `
if(uNight>.01) reflectedLight.directDiffuse+=material.diffuseContribution*.3183*lampsAt(inverseTransformDirection(normal,viewMatrix));`;

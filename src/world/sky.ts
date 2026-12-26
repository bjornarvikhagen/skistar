import * as THREE from 'three';
import type { Look } from './looks';

/** Uniforms every sky shader needs: the shared ones, plus the photo, how far it is turned, and where the sun's disc is. */
export type SkyUniforms = Record<string, THREE.IUniform>;

/** Shader function: the colour of the sky in a direction. The photo covers the upper half of a sphere. */
export const SKY_AT = /* glsl */ `
uniform sampler2D tSky; uniform float uTurn;
vec3 skyAt(vec3 d){ float u=atan(d.x,-d.z)/6.28318530718+uTurn; float v=1.-acos(clamp(d.y,0.,1.))/1.57079632679;
  return pow(textureLod(tSky,vec2(fract(u),clamp(v,.002,.998)),0.).rgb,vec3(2.4))*6.; }`;

/** The sky itself, far behind everything. */
export function makeDome(uniforms: SkyUniforms) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), domeMaterial(uniforms));
  dome.frustumCulled = false;
  dome.renderOrder = 10; // after everything solid, so that only what is still empty gets filled in
  return dome;
}

/** The light that comes from all around: the same sky above, bright snow below. */
export function makeSkyLight(
  renderer: THREE.WebGLRenderer,
  dome: THREE.Mesh,
  uniforms: SkyUniforms,
  average: THREE.Color,
  look: Look,
) {
  const snow = average
    .clone()
    .multiplyScalar(0.62)
    .add(look.sun.clone().multiplyScalar(0.055))
    .multiplyScalar(look.ground);
  const material = domeMaterial(uniforms, snow);
  const scene = new THREE.Scene().add(new THREE.Mesh(dome.geometry, material));
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(scene, 0.01, 1, 2000);
  generator.dispose();
  material.dispose();
  return texture;
}

/** With `ground` it draws the version for `makeSkyLight`: no sun disc, and that colour below the horizon. */
function domeMaterial(uniforms: SkyUniforms, ground?: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uGround: { value: ground ?? new THREE.Color(0) },
      uEnv: { value: ground ? 1 : 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z=.99995*p.w; }`,
    fragmentShader: /* glsl */ `${SKY_AT} uniform vec3 uFog,uFogSun,uSun,uSunCol,uDisc,uGround; uniform float uEnv; varying vec3 vD;
    void main(){ vec3 d=normalize(vD); vec3 c=skyAt(d);
      float s=max(dot(d,uDisc),0.);
      if(uEnv<.5){
        c+=uSunCol*(smoothstep(.99993,.99997,s)*14.+pow(s,1400.)*.7+pow(s,90.)*.07);
        c=mix(mix(uFog,uFogSun,pow(max(dot(d,uSun),0.),6.)),c,smoothstep(-.01,.10,d.y));
      } else c=mix(uGround,min(c,vec3(4.)),smoothstep(-.03,.03,d.y));
      gl_FragColor=vec4(c,1.); }`,
  });
}

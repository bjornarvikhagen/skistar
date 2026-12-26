import * as THREE from 'three';
import { U } from '../gfx';

/** Ice crystals drifting in the air around the camera. */
export function diamondDust() {
  const geometry = new THREE.BufferGeometry();
  const places = Float32Array.from({ length: 900 * 3 }, () => Math.random());
  geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...U },
      vertexShader: `uniform float uTime; varying float vA; void main(){ vec3 S=vec3(26.,14.,26.); vec3 w=position*S+vec3(uTime*.5,-uTime*.55,uTime*.3)+sin(uTime*.7+position.yzx*40.)*.25;
      vec3 c=cameraPosition; vec3 q=mod(w-c,S)-S*.5+c; vec4 v=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*v; float tw=pow(max(0.,.5+.5*sin(uTime*(3.+position.x*5.)+position.y*90.)),10.); vA=tw*smoothstep(13.,5.,-v.z)*smoothstep(.6,2.,-v.z); gl_PointSize=clamp(30./max(-v.z,.1),1.5,7.); }`,
      fragmentShader: `uniform vec3 uSunCol; uniform float uCloud; varying float vA; void main(){ float d=smoothstep(.5,.0,length(gl_PointCoord-.5)); gl_FragColor=vec4(uSunCol*d*vA*.55*(1.-uCloud),1.); }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

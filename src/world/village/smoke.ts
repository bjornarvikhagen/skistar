import * as THREE from 'three';
import { U } from '../../gfx';
import { flameMaterial } from '../lodge/fire';

const PUFFS = 16;

/** Smoke from chimneys and fires: soft puffs that rise, grow and lean with the wind. */
export function makeSmoke(sources: THREE.Vector3[]) {
  const position: number[] = [];
  const puff: number[] = [];
  sources.forEach(({ x, y, z }, i) => {
    for (let k = 0; k < PUFFS; k++) {
      position.push(x, y, z);
      puff.push((k + ((i * 0.37) % 1)) / PUFFS, ((i * 13 + k * 7) % 17) / 17);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('puff', new THREE.Float32BufferAttribute(puff, 2));
  const smoke = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...U },
      vertexShader: /* glsl */ `attribute vec2 puff; uniform float uTime,uSnowing; varying float vA,vS;
      void main(){ float t=fract(puff.x+uTime*.045), s=puff.y; vec3 p=position; float up=t*7.5;
        p.y+=up*(1.-.35*t); p.x+=up*(.28+.5*uSnowing)*t+sin(uTime*.5+s*20.+t*5.)*.35*t; p.z+=sin(uTime*.37+s*31.+t*4.)*.4*t;
        vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; float size=.35+2.3*t; vS=s;
        gl_PointSize=clamp(size*projectionMatrix[1][1]*560./max(-v.z,.1),0.,420.);
        vA=smoothstep(0.,.08,t)*pow(1.-t,1.6)*.34*smoothstep(1.,4.,-v.z); }`,
      fragmentShader: /* glsl */ `uniform vec3 uSky,uSunCol; varying float vA,vS;
      void main(){ vec2 p=gl_PointCoord-.5; float r=length(p); float soft=smoothstep(.5,.06,r)*(.8+.2*sin(atan(p.y,p.x+1e-4)*3.+vS*20.)); gl_FragColor=vec4(uSky*.62+uSunCol*.05,soft*vA); }`,
    }),
  );
  smoke.frustumCulled = false;
  smoke.renderOrder = 5;
  return smoke;
}

/** Open fires: sheets of flames that cross each other, so that they look the same from every side. */
export function makeFlames(places: THREE.Vector3[]) {
  const position: number[] = [];
  const uv: number[] = [];
  const layer: number[] = [];
  places.forEach(({ x, y, z }, i) => {
    for (let sheet = 0; sheet < 3; sheet++) {
      const angle = (sheet / 3) * Math.PI + i;
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        position.push(
          x + Math.cos(angle) * (u - 0.5) * 1.05,
          y + 0.08 + v * 1.15,
          z + Math.sin(angle) * (u - 0.5) * 1.05,
        );
        uv.push(u, v);
        layer.push(sheet + i * 0.61);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1));
  const flames = new THREE.Mesh(geometry, flameMaterial());
  flames.frustumCulled = false;
  flames.renderOrder = 4;
  return flames;
}

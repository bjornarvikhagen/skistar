import * as THREE from 'three';
import { U } from '../../gfx';
import { clamp } from '../../math';
import type { LodgeMaterials } from '../lodge/materials';
import { Parts, rod } from '../lodge/parts';
import { LENGTH } from '../pistes';
import type { Obstacle, Site } from '../props/site';

const RED = '#d8402a';
const DARK = '#22252a';
/** metres per second, and the part of the run it grooms */
const SPEED = 4.2;
const TOP = 160;
const BOTTOM = LENGTH - 60;
/** where it stands by day */
const PARKED = { x: -72, s: LENGTH + 44, yaw: 2.2 };

/** The machine that grooms the runs. It sleeps by the village by day, and drives up and down Sunny Side after dark. */
export class Groomer {
  private machine: THREE.Group;
  private beams: THREE.Mesh;
  private body: Obstacle[];
  private up = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private right = new THREE.Vector3();
  private matrix = new THREE.Matrix4();
  /** metres driven since it got dark */
  private driven = 0;
  private isOut = false;

  constructor(
    private site: Site,
    materials: LodgeMaterials,
  ) {
    const parts = new Parts();
    build(parts);
    this.machine = parts.build(materials);
    this.beams = lightBeams();
    this.machine.add(this.beams);
    site.group.add(this.machine);
    this.body = [-1.5, 1.4].map(() => ({ x: 0, z: 0, r: 1.9, top: 0, hitBy: 'That machine is wide' }));
    site.obstacles.push(...this.body);
    this.stand(PARKED.x, PARKED.s, PARKED.yaw);
  }

  update(dt: number, cam: THREE.Vector3) {
    const night = U.uNight.value;
    this.beams.visible = this.isOut;
    const isDark = night > 0.45;
    // it leaves and comes home while nobody is looking
    if (isDark !== this.isOut && this.machine.position.distanceTo(cam) > 130) {
      this.isOut = isDark;
      this.driven = 0;
      this.stand(PARKED.x, PARKED.s, PARKED.yaw);
    }
    if (!this.isOut) {
      return;
    }
    this.driven += dt * SPEED;
    const run = this.site.mountain.pistes[0];
    const lap = BOTTOM - TOP;
    const at = this.driven % (2 * lap);
    const climbs = at < lap;
    const s = climbs ? BOTTOM - at : TOP + at - lap;
    // up along one edge, down along the other
    const side = climbs ? -1 : 1;
    const x = (at: number) => run.centre(at) + side * (run.half(at) - 3.4);
    const yaw = Math.atan2(x(s + 1) - x(s - 1), 2) + (climbs ? Math.PI : 0);
    this.stand(x(s), s, climbs ? Math.atan2(x(s - 1) - x(s + 1), -2) : yaw);
  }

  private stand(x: number, s: number, yaw: number) {
    const { machine, up, ahead, right, matrix } = this;
    const { mountain } = this.site;
    mountain.normal(x, s, up);
    ahead.set(Math.sin(yaw), 0, -Math.cos(yaw));
    right.crossVectors(ahead, up).normalize();
    ahead.crossVectors(up, right);
    const y = mountain.ground(x, s);
    this.body.forEach((part, i) => {
      const along = i ? 1.4 : -1.5;
      part.x = x + ahead.x * along;
      part.z = -s + ahead.z * along;
      part.top = y + 2.9;
    });
    machine.quaternion.setFromRotationMatrix(matrix.makeBasis(right, up, ahead.negate()));
    machine.position.set(x, y, -s);
    const wobble = this.isOut ? Math.sin(U.uTime.value * 23) * 0.006 : 0;
    machine.position.y += clamp(wobble, -0.01, 0.01);
  }
}

/** It drives towards -z. */
function build(parts: Parts) {
  for (const side of [-1, 1]) {
    // a belt around its wheels, with cleats
    const belt = new THREE.Shape();
    belt.moveTo(-1.7, 0.02);
    belt.lineTo(1.6, 0.02);
    belt.quadraticCurveTo(2.25, 0.1, 2.2, 0.6);
    belt.quadraticCurveTo(2.1, 0.98, 1.6, 0.98);
    belt.lineTo(-1.6, 0.98);
    belt.quadraticCurveTo(-2.2, 0.95, -2.25, 0.6);
    belt.quadraticCurveTo(-2.25, 0.1, -1.7, 0.02);
    const shape = new THREE.ExtrudeGeometry(belt, { depth: 1.25, bevelSize: 0.03, bevelThickness: 0.03 });
    parts.add('paint', shape.rotateY(Math.PI / 2), { at: [side * 1.35 - 0.62, 0, 0], tint: DARK });
    for (let i = 0; i < 13; i++) {
      for (const y of [0.0, 1.0]) {
        const cleat = new THREE.BoxGeometry(1.3, 0.07, 0.06);
        parts.add('steel', cleat, { at: [side * 1.35, y, -1.7 + i * 0.28] });
      }
    }
    for (let i = 0; i < 4; i++) {
      const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.06, 20).rotateZ(Math.PI / 2);
      parts.add('paint', wheel, { at: [side * 2.02, 0.5, -1.45 + i * 0.97], tint: '#6b7178' });
    }
    // headlights
    for (const [x, y, z] of [
      [side * 0.7, 2.86, -1.2],
      [side * 1.05, 1.42, -1.66],
    ]) {
      parts.add('paint', new THREE.CylinderGeometry(0.13, 0.1, 0.14, 14).rotateX(Math.PI / 2), {
        at: [x, y, z],
        tint: DARK,
      });
      parts.add('glow', new THREE.CircleGeometry(0.1, 14).rotateY(Math.PI), {
        at: [x, y, z - 0.075],
        tint: '#fff1d0',
        strength: 3,
      });
    }
    // arms that carry the blade
    parts.add(
      'paint',
      rod(new THREE.Vector3(side * 0.7, 0.75, -1.6), new THREE.Vector3(side * 0.7, 0.5, -2.6), 0.08, 10),
      { tint: DARK },
    );
    parts.add('glow', new THREE.BoxGeometry(0.12, 0.08, 0.03), {
      at: [side * 0.95, 1.5, 2.02],
      tint: '#ff3020',
      strength: 1.6,
    });
  }
  // body, cab with a slanted front, and engine
  const cab = new THREE.Shape();
  for (const [z, y] of [
    [-1.6, 0.95],
    [-1.62, 1.5],
    [-1.2, 2.75],
    [0.3, 2.8],
    [0.42, 1.7],
    [1.95, 1.62],
    [2, 0.95],
  ]) {
    cab[cab.currentPoint.x || cab.currentPoint.y ? 'lineTo' : 'moveTo'](-z, y);
  }
  const hull = new THREE.ExtrudeGeometry(cab, {
    depth: 2,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 2,
  });
  parts.add('paint', hull.rotateY(Math.PI / 2), { at: [-1, 0, 0], tint: RED });
  const windscreen = new THREE.PlaneGeometry(1.86, 1.12);
  parts.add('paint', windscreen.rotateY(Math.PI), {
    at: [0, 2.12, -1.49],
    turn: [-0.325, 0, 0],
    tint: '#0f1a24',
  });
  for (const side of [-1, 1]) {
    const pane = new THREE.PlaneGeometry(1.25, 0.82).rotateY((side * Math.PI) / 2);
    parts.add('paint', pane, { at: [side * 1.075, 2.2, -0.42], tint: '#0f1a24' });
    parts.add('paint', new THREE.BoxGeometry(0.03, 0.12, 1.3), {
      at: [side * 1.07, 1.36, 1.1],
      tint: '#fff4e0',
    });
  }
  parts.add('paint', new THREE.BoxGeometry(2.1, 0.08, 1.6), { at: [0, 2.9, -0.45], tint: '#fff4e0' });
  parts.add('paint', new THREE.CylinderGeometry(0.06, 0.06, 0.9, 10), { at: [0.7, 2, 0.9], tint: DARK });
  parts.add('glow', new THREE.CylinderGeometry(0.09, 0.1, 0.16, 12), {
    at: [0, 3.02, -0.2],
    tint: '#ff9a1e',
    strength: 2.2,
  });
  // a curved blade in front, a tiller that leaves corduroy behind
  const blade = new THREE.CylinderGeometry(0.75, 0.75, 4.9, 14, 1, true, -0.75, 1.5).rotateZ(Math.PI / 2);
  parts.add('paint', blade, { at: [0, 0.62, -3.25], turn: [0.1, 0, 0], tint: '#e8b02a' });
  parts.add('paint', new THREE.BoxGeometry(4.9, 0.1, 0.16), { at: [0, 0.1, -2.76], tint: DARK });
  parts.add('paint', new THREE.CylinderGeometry(0.26, 0.26, 4.8, 16).rotateZ(Math.PI / 2), {
    at: [0, 0.34, 2.85],
    tint: DARK,
  });
  parts.add('paint', new THREE.BoxGeometry(4.9, 0.06, 0.9), {
    at: [0, 0.5, 3.1],
    turn: [0.35, 0, 0],
    tint: RED,
  });
  parts.add('paint', new THREE.BoxGeometry(0.3, 0.2, 1), { at: [0, 0.7, 2.3], tint: DARK });
}

/** Cones of light in front of the headlamps. */
function lightBeams() {
  const cone = new THREE.CylinderGeometry(0.12, 2.6, 13, 24, 1, true)
    .translate(0, -6.5, 0)
    .rotateX(Math.PI / 2 - 0.13);
  const mesh = new THREE.Mesh(
    cone.translate(0, 2.6, -1.4),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying float vFar; varying vec3 vN,vV; void main(){ vFar=1.-uv.y; vec4 v=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-v.xyz; gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying float vFar; varying vec3 vN,vV; void main(){ float soft=pow(abs(dot(normalize(vN),normalize(vV))),1.6); gl_FragColor=vec4(vec3(1.,.9,.7)*soft*pow(max(0.,1.-vFar),1.7)*.3,1.); }`,
    }),
  );
  mesh.renderOrder = 6;
  return mesh;
}

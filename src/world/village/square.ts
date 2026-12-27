import * as THREE from 'three';
import { about, rod, timber, turned, wrap } from '../lodge/parts';
import { LENGTH } from '../pistes';
import type { Builder } from './builder';
import { FROM_TREE, LANTERNS, TREE_SQUARE } from './streets';

/** The big spruce with lights. */
export const TREE = { x: TREE_SQUARE.x, s: LENGTH + TREE_SQUARE.m, height: 14.5 };

/** Lights wound round the big spruce, and a star. The tree itself is one of the forest. */
export function addTree(build: Builder) {
  const { parts, site, lamps } = build;
  const { x, s, height } = TREE;
  build.moveTo(x, s, 0);
  const lights = 230;
  for (let i = 0; i < lights; i++) {
    const up = i / lights;
    const reach = 2.7 * (1 - up) ** 0.9 + 0.2;
    const angle = up * Math.PI * 22;
    parts.add('glow', new THREE.IcosahedronGeometry(0.055, 0), {
      at: [Math.sin(angle) * reach, 1.5 + up * (height - 2.2) + about(0, 0.1), Math.cos(angle) * reach],
      tint: ['#ffc067', '#ff7a4a', '#ffd98a', '#ff9f5a'][i % 4],
      strength: 3,
    });
  }
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.2 : 0.48;
    const angle = (i / 10) * Math.PI * 2;
    star[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * r, Math.cos(angle) * r);
  }
  const shape = new THREE.ExtrudeGeometry(star, { depth: 0.1, bevelSize: 0.03, bevelThickness: 0.05 });
  parts.add('glow', shape, { at: [0, height - 0.35, -0.05], tint: '#ffcf6a', strength: 2.6 });
  site.obstacles.push({
    x,
    z: -s,
    r: 1.9,
    top: site.mountain.ground(x, s) + height,
    hitBy: 'Hugged the big tree',
  });
  site.shade(x, s, height, 3);
  lamps.add(x, s, 13, '#ffb765', 2.6);
  build.clearings.push({ x, s, radius: 9 });
  for (const i of FROM_TREE) {
    const end = LANTERNS[i];
    build.bulbs(site.spot(x, s, 8.6), site.spot(end.x, end.s, 4.45), 1.5);
  }
}

export function addSnowman(build: Builder, x: number, s: number) {
  const { parts, site } = build;
  build.moveTo(x, s, Math.PI + 0.9);
  const ball = (r: number, y: number) =>
    parts.add('settledSnow', new THREE.SphereGeometry(r, 22, 16), { at: [0, y, 0], scale: [1, 0.92, 1] });
  ball(0.56, 0.4);
  ball(0.4, 1.13);
  ball(0.27, 1.65);
  parts.add('paint', new THREE.ConeGeometry(0.04, 0.27, 8).rotateX(-Math.PI / 2), {
    at: [0, 1.65, -0.37],
    tint: '#e8782a',
  });
  for (const [cx, cy, cz] of [
    [-0.09, 1.73, -0.235],
    [0.09, 1.73, -0.235],
    [0, 1.3, -0.35],
    [0, 1.12, -0.385],
    [0, 0.94, -0.36],
  ]) {
    parts.add('paint', new THREE.SphereGeometry(0.03, 8, 6), { at: [cx, cy, cz], tint: '#17181b' });
  }
  for (const side of [-1, 1]) {
    const twig = rod(
      new THREE.Vector3(side * 0.34, 1.2, 0),
      new THREE.Vector3(side * 0.95, 1.55, -0.1),
      0.018,
    );
    parts.add('beam', twig);
  }
  parts.add('cloth', new THREE.TorusGeometry(0.25, 0.06, 8, 20).rotateX(Math.PI / 2), {
    at: [0, 1.43, 0],
    tint: '#c8452f',
  });
  parts.add(
    'cloth',
    turned(
      [
        [0, 0.28],
        [0.14, 0.24],
        [0.25, 0.05],
        [0.27, 0],
      ],
      16,
    ),
    { at: [0, 1.76, 0], tint: '#2f5d74' },
  );
  parts.add('cloth', new THREE.SphereGeometry(0.07, 10, 8), { at: [0, 2.08, 0], tint: '#f4ecdc' });
  site.obstacles.push({ x, z: -s, r: 0.6, top: Infinity, hitBy: 'Sorry, snowman' });
}

/** Logs burning in a ring of stones, with benches around. */
export function addFire(build: Builder, x: number, s: number) {
  const { parts, site, lamps } = build;
  build.moveTo(x, s, 0);
  for (let i = 0; i < 11; i++) {
    const angle = (i / 11) * Math.PI * 2;
    const stone = wrap(new THREE.DodecahedronGeometry(about(0.2, 0.04)), 2, 'x');
    parts.add('stone', stone, {
      at: [Math.sin(angle) * 0.72, 0.06, Math.cos(angle) * 0.72],
      turn: [i, i * 2, 0],
    });
  }
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const log = rod(
      new THREE.Vector3(Math.sin(angle) * 0.5, 0.05, Math.cos(angle) * 0.5),
      new THREE.Vector3(-Math.sin(angle) * 0.06, 0.55, -Math.cos(angle) * 0.06),
      0.065,
      8,
    );
    parts.add('beam', log, { tint: '#5a4636' });
  }
  parts.add('glow', new THREE.SphereGeometry(0.34, 12, 6), {
    at: [0, 0.05, 0],
    scale: [1, 0.35, 1],
    tint: '#ff5a1e',
    strength: 2.2,
  });
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + 0.4;
    const [bx, bz] = [Math.sin(angle) * 2.3, Math.cos(angle) * 2.3];
    const turn: [number, number, number] = [0, angle, 0];
    parts.add('wood', timber('wood', 1.7, 0.09, 0.4), { at: [bx, 0.46, bz], turn });
    for (const side of [-1, 1]) {
      const [cos, sin] = [Math.cos(angle) * 0.6 * side, -Math.sin(angle) * 0.6 * side];
      parts.add('beam', new THREE.CylinderGeometry(0.15, 0.16, 0.6, 10), {
        at: [bx + cos, 0.15, bz + sin],
      });
    }
  }
  const at = site.spot(x, s);
  build.burn(at);
  site.obstacles.push({ x, z: -s, r: 0.95, top: at.y + 0.6, hitBy: 'That is a fire' });
  lamps.add(x, s, 11, '#ff8a3c', 5);
}

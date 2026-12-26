import * as THREE from 'three';
import { patch } from '../../gfx';
import { LINKS, PISTES } from '../pistes';
import { merge } from './merge';
import type { Site } from './site';

/** A board on two posts, with a picture on it. */
function makeSign(site: Site, width: number, height: number, picture: THREE.Texture) {
  const sign = new THREE.Group();
  const [low, thick] = [1.15, 0.07];
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, low + height + 0.9, 0.11), site.wood);
    post.position.set(side * (width / 2 - 0.16), (low + height) / 2 - 0.35, 0.08);
    sign.add(post);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(width, height, thick), site.wood);
  board.position.y = low + height / 2;
  sign.add(board);
  const snow = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, width - 0.1, 4, 10), site.settledSnow);
  snow.rotation.z = Math.PI / 2;
  snow.scale.z = 1.5;
  snow.position.y = low + height + 0.02;
  sign.add(snow);

  const merged = merge(sign);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.08, height - 0.08),
    patch(new THREE.MeshStandardMaterial({ map: picture, roughness: 0.6, transparent: true })),
  );
  face.position.set(0, low + height / 2, -thick / 2 - 0.006);
  face.rotation.y = Math.PI; // towards -z
  merged.add(face);
  return merged;
}

/** A painted board: the first line is large. */
function lettering(width: number, height: number, [title, ...rest]: string[], colour: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  const pen = canvas.getContext('2d')!;
  const { height: h } = canvas;
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 1024, h);
  pen.fillStyle = pen.strokeStyle = colour === '#f4553a' ? '#fff8ec' : '#12304a';
  pen.lineWidth = 10;
  pen.strokeRect(22, 22, 980, h - 44);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  const big = Math.min(190, h * 0.42);
  pen.font = `900 ${big}px "Anybody Variable", sans-serif`;
  pen.fillText(title, 512, rest.length ? h * 0.4 : h * 0.53, 920);
  pen.font = `650 ${big * 0.4}px "Instrument Sans Variable", sans-serif`;
  rest.forEach((line, i) => {
    pen.fillText(line, 512, h * 0.75 + i * big * 0.5, 920);
  });
  return textureOf(canvas);
}

/** The controls, painted straight on the wood. Each row: the keys, and what they do. */
function instructions(rows: [keys: string, text: string][]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 110 * rows.length + 60;
  const pen = canvas.getContext('2d')!;
  pen.textBaseline = 'middle';
  rows.forEach(([keys, text], i) => {
    const y = 85 + i * 110;
    pen.font = '900 62px "Anybody Variable", sans-serif';
    pen.textAlign = 'right';
    pen.fillStyle = '#ffd04a';
    pen.fillText(keys, 330, y);
    pen.font = '700 58px "Instrument Sans Variable", sans-serif';
    pen.textAlign = 'left';
    pen.fillStyle = '#fff8ec';
    pen.fillText(text, 375, y, 620);
  });
  return textureOf(canvas);
}

function textureOf(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const ON_SKIS: [string, string][] = [
  ['← →', 'carve, spin in the air'],
  ['↑', 'tuck, front flip'],
  ['↓', 'brake, back flip'],
  ['Space', 'hold, let go to jump'],
  ['Shift', 'grab in the air'],
];
const ON_FOOT: [string, string][] = [
  ['W A S D', 'run, with Shift walk'],
  ['F', 'skis on and off'],
  ['E', 'lift, talk, map, gear'],
];

/** A board with the controls. Its text is on the side of its own -z. */
export const makeInstructions = (site: Site, onSkis: boolean) => {
  const rows = onSkis ? ON_SKIS : ON_FOOT;
  return makeSign(site, 3.3, (3.3 * (110 * rows.length + 60)) / 1024, instructions(rows));
};

/** A painted sign for people who come from above; `yaw` turns it towards the middle of the run. */
export function putSign(site: Site, lines: string[], colour: string, x: number, s: number, yaw: number) {
  const height = lines.length > 1 ? 1.35 : 1;
  const sign = makeSign(site, 3.6, height, lettering(3.6, height, lines, colour));
  sign.position.copy(site.spot(x, s));
  sign.rotation.y = Math.PI - yaw;
  site.add(sign);
  const top = sign.position.y + 2.3;
  site.obstacles.push({ x, z: -s, r: 1.5, top, hitBy: 'Read the sign up close' });
}

/** The name of every run at its start, and where the trails between them lead. */
export function addSigns(site: Site) {
  const { pistes, links } = site.mountain;
  const put = (sign: THREE.Object3D, x: number, s: number, yaw: number, r: number) => {
    sign.position.copy(site.spot(x, s));
    // the text is on the side of its own -z, and people come from above
    sign.rotation.y = Math.PI - yaw;
    site.add(sign);
    site.obstacles.push({ x, z: -s, r, top: sign.position.y + 2.3, hitBy: 'Read the sign up close' });
  };
  for (const { def, centre, half } of pistes.map((piste) => ({
    def: piste.def,
    centre: piste.centre(16),
    half: piste.half(16),
  }))) {
    const sign = makeSign(site, 3.6, 1.35, lettering(3.6, 1.35, [def.name, def.level], def.colour));
    put(sign, centre + Math.min(half - 2, 11), 16, 0.35, 1.5);
    put(makeInstructions(site, true), centre - 5.2, 11, -0.3, 1.4);
  }
  links.forEach((link, i) => {
    const [from, to] = LINKS[i].between;
    const side = Math.sign(pistes[to].centre(link.def.to) - pistes[from].centre(link.def.from));
    const { name, colour } = PISTES[to];
    const s = link.def.from + 26;
    const arrow = side > 0 ? ['', ' →'] : ['← ', ''];
    const sign = makeSign(site, 3.6, 1, lettering(3.6, 1, [`${arrow[0]}${name}${arrow[1]}`], colour));
    put(sign, pistes[from].centre(s) + side * (pistes[from].half(s) + 1), s, side * -0.25, 1.5);
  });
}

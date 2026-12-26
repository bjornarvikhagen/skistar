import * as THREE from 'three';
import { patch } from '../../gfx';
import { roofSnow, snowBank } from '../lodge/building';
import { skiRack } from '../lodge/furniture';
import { type Parts, rod, wrap } from '../lodge/parts';
import { BALCONY, DECK, ENTRANCE, WINGS } from './plan';

const IRON = '#222831';
const CEDAR = '#ad7450';
const LIGHT = '#ffb35c';
type Point = [number, number, number];

/** The summit restaurant. A low stone storey, a gallery over the stage and glass on all four sides. */
export function addChalet(parts: Parts, group: THREE.Group) {
  const box = (width: number, height: number, depth: number) => new THREE.BoxGeometry(width, height, depth);
  const beam = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    parts.add('beam', wrap(box(w, h, d), 1.3, 'y', true), { at: [x, y, z], tint: CEDAR });
  const strip = (x: number, y: number, z: number, w: number, d: number) =>
    parts.add('glow', box(w, 0.045, d), { at: [x, y, z], tint: LIGHT, strength: 2.6 });

  // Long bands of windows with deep reveals and fine mullions between the heavier timber posts.
  function windows(at: Point, width: number, yaw: number) {
    const before = parts.origin.clone();
    parts.origin.multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(...at));
    const panes = new THREE.PlaneGeometry(width, 2.34);
    const { uv } = panes.attributes;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * width, uv.getY(i) * 2.34 + 0.08);
    }
    parts.add('rooms', panes);
    const n = Math.round(width / 1.4);
    for (let i = 0; i <= n; i++) {
      const x = width * (i / n - 0.5);
      if (i % 3 === 0 || i === n) {
        beam(x, 0, 0.09, 0.22, 3.15, 0.3);
      } else {
        parts.add('paint', box(0.07, 2.4, 0.13), { at: [x, 0, 0.05], tint: IRON });
      }
    }
    for (const y of [-1.18, 0.69, 1.18]) {
      parts.add('paint', box(width, 0.085, 0.18), { at: [0, y, 0.06], tint: IRON });
    }
    strip(0, 1.29, 0.22, width, 0.08);
    parts.origin.copy(before);
  }

  parts.add('stone', wrap(box(36, 4.7, 12), 2, 'x'), { at: [-3, 1.92, 7.6], tint: '#938d88' });
  parts.add('cladding', wrap(box(33, 3.5, 9), 1.3, 'x'), { at: [-3, 6.35, 9], tint: '#875d49' });
  windows([-3, 6.32, 4.48], 32.6, Math.PI);
  windows([-3, 6.32, 13.52], 32.6, 0);
  windows([-3, 1.85, 13.62], 35.6, 0);
  for (const side of [-1, 1]) {
    windows([side * 8, 1.83, 1.58], 6.2, Math.PI);
    windows([-3 + side * 16.52, 6.32, 9], 8.8, (side * Math.PI) / 2);
    windows([-3 + side * 18.02, 1.85, 7.6], 11.6, (side * Math.PI) / 2);
  }
  // The billboard is also the edge beam of the cantilevered first floor.
  parts.add('paint', box(37, 0.48, 15), { at: [-3, BALCONY - 0.27, 6.9], tint: IRON });
  parts.add('planks', wrap(box(36.9, 0.08, 14.9), 2.1, 'x'), { at: [-3, BALCONY - 0.04, 6.9] });
  parts.add('paint', box(37.1, 1.44, 0.35), { at: [-3, BALCONY - 0.76, -0.52], tint: '#161f28' });
  strip(-3, BALCONY - 1.44, -0.7, 37.1, 0.04);
  for (let i = -5; i <= 3; i++) {
    if (i === 0) {
      continue; // the span over the decks is open
    }
    const x = i * 4;
    beam(x, 1.62, -0.22, 0.32, 3.35, 0.34);
    for (const side of [-1, 1]) {
      parts.add('beam', wrap(box(0.15, 1.38, 0.21), 1.3, 'y', true), {
        at: [x + side * 0.57, 2.76, -0.22],
        turn: [0, 0, -side * 0.85],
        tint: CEDAR,
      });
    }
  }
  rail(parts, [-21.4, BALCONY, -0.48], [15.4, BALCONY, -0.48]);
  for (const x of [-21.4, 15.4]) {
    rail(parts, [x, BALCONY, -0.48], [x, BALCONY, 14.26]);
  }
  rail(parts, [-21.4, BALCONY, 14.26], [15.4, BALCONY, 14.26]);

  // A deep eave and a continuous soft lip of snow over the dining room.
  parts.add('paint', box(35.6, 0.55, 12), { at: [-3, 8.15, 8.6], tint: IRON });
  parts.add(
    'settledSnow',
    roofSnow({ reach: 17.92, front: 2.48, back: 14.72, top: () => 8.42, thick: 0.65 }),
    {
      at: [-3, 0, 0],
    },
  );
  for (const z of [2.56, 14.64]) {
    strip(-3, 7.98, z, 35.6, 0.09);
    parts.add('settledSnow', snowBank(35.8, 0.42, 0.37), { at: [-3, 8.39, z] });
  }
  for (let x = -20; x <= 14; x += 1) {
    beam(x, 7.85, 3.65, 0.17, 0.25, 2.2);
  }
  canopy(parts);
  wordmark(group, parts.origin);
  sunrise(group, parts.origin);

  // The central deck is inset into the snow so you can glide right up to the music.
  parts.add('planks', wrap(box(25.1, 0.18, 15.6), 2.1, 'x'), { at: [-1.05, -0.065, -6.2], tint: '#c19c81' });
  // Ski parking frames the opening, with warm inset lights along the edge of the deck.
  for (const { x0, x1, z } of ENTRANCE) {
    const mid = (x0 + x1) / 2;
    const width = x1 - x0;
    parts.add('cladding', wrap(box(width, 0.8, 0.32), 1.3, 'x'), { at: [mid, 0.38, z], tint: '#614337' });
    parts.add('paint', box(width + 0.1, 0.09, 0.44), { at: [mid, 0.82, z], tint: IRON });
    parts.add('settledSnow', snowBank(width, 0.2, 0.14), { at: [mid, 0.86, z] });
    parts.add('settledSnow', snowBank(width + 1.5, 0.83, 0.46), { at: [mid, 0.01, z - 0.69] });
    strip(mid, 0.72, z - 0.18, width, 0.05);
    for (const x of [x0 + 0.26, x1 - 0.26]) {
      beam(x, 0.56, z, 0.26, 1.12, 0.45);
      parts.add('glow', box(0.21, 0.34, 0.24), { at: [x, 1.27, z], tint: LIGHT, strength: 3.4 });
      parts.add('paint', box(0.32, 0.08, 0.36), { at: [x, 1.48, z], tint: IRON });
    }
    for (const x of [mid - 2.38, mid + 0.04]) {
      skiRack(parts, { x0: x, x1: x + 2.34, z: z - 0.27 });
    }
  }
  for (let i = -8; i <= 8; i++) {
    strip(i * 0.6, 0.013, -13.8, 0.19, 0.08);
  }
  for (const { left, right, front } of WINGS) {
    const x = (left + right) / 2;
    const z = (front + 1.6) / 2;
    const w = right - left;
    const depth = 1.6 - front;
    parts.add('stone', wrap(box(w, 1.3, depth), 2, 'x'), { at: [x, 0.2, z], tint: '#857977' });
    parts.add('planks', wrap(box(w + 0.15, 0.14, depth + 0.15), 2.1, 'x'), { at: [x, DECK - 0.07, z] });
    rail(parts, [left, DECK, front], [right, DECK, front]);
    strip(x, DECK - 0.2, front - 0.03, w, 0.06);
    parts.add('settledSnow', snowBank(w + 0.9, 0.8, 0.52), { at: [x, 0, front - 0.14] });
    for (const end of [left, right]) {
      rail(parts, [end, DECK, front], [end, DECK, 1.6]);
      strip(end, DECK - 0.2, z, 0.08, depth);
    }
  }
}

/** Steel balustrades with a timber handrail and thin horizontal cables. */
function rail(parts: Parts, from: Point, to: Point) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const count = Math.ceil(a.distanceTo(b) / 1.65);
  for (let i = 0; i <= count; i++) {
    const { x, y, z } = a.clone().lerp(b, i / count);
    parts.add('paint', new THREE.BoxGeometry(0.08, 1.04, 0.08), { at: [x, y + 0.52, z], tint: IRON });
  }
  for (const height of [0.2, 0.42, 0.64, 0.86, 1.05]) {
    const top = height > 1;
    parts.add('paint', rod(a, b, top ? 0.059 : 0.019), { at: [0, height, 0], tint: top ? '#75452b' : IRON });
  }
}

/** The sail is three tensioned panels suspended from a single off-centre mast. */
function canopy(parts: Parts) {
  const peak = new THREE.Vector3(-9, 18.7, 9.6);
  const corners = [
    new THREE.Vector3(11.8, 9.3, 3.8),
    new THREE.Vector3(-18, 9.3, 3.8),
    new THREE.Vector3(-4, 9.3, 14),
  ];
  const pole = (a: THREE.Vector3, b: THREE.Vector3, r: number) =>
    parts.add('paint', rod(a, b, r, 8), { tint: IRON });
  pole(peak.clone().setY(8.4), peak.clone().setY(19.35), 0.19);
  for (const [i, a] of corners.entries()) {
    const b = corners[(i + 1) % corners.length];
    pole(a.clone().setY(8.4), a, 0.14);
    pole(a, peak, 0.11);
    // Pull the hems in and let the cloth belly below the radial spars.
    const panel = new THREE.PlaneGeometry(1, 1, 96, 20);
    const colour = new THREE.BufferAttribute(new Float32Array(panel.attributes.position.count * 3), 3);
    const hem: THREE.Vector3[] = [];
    const { position } = panel.attributes;
    for (let k = 0; k < position.count; k++) {
      const u = position.getX(k) + 0.5;
      const v = position.getY(k) + 0.5;
      const p = a.clone().lerp(b, u).lerp(peak, v);
      const curve = Math.sin(Math.PI * u);
      p.y += curve * (0.85 * (1 - v) - 2.2 * Math.sin(Math.PI * v));
      // Eight sewn bays, with a reinforced perimeter and narrow seams up to the mast.
      const seam = Math.cos(u * Math.PI * 16);
      p.y -= (1 - seam) * 0.05 * (1 - v);
      const shade = (v < 0.01 ? 0.42 : seam > 0.99 ? 0.67 : 0.97 - 0.03 * seam) * (1 - v * 0.2);
      colour.setXYZ(k, shade, shade, shade);
      if (v === 0 && k % 4 === 0) {
        hem.push(p);
      }
      position.setXYZ(k, p.x, p.y, p.z);
    }
    panel.setAttribute('color', colour);
    panel.computeVertexNormals();
    for (let j = 1; j < hem.length; j++) {
      pole(hem[j - 1], hem[j], 0.045);
    }
    parts.add('cloth', panel, { tint: i === 0 ? '#fff3d9' : '#d6e0e7' });
    const line = a.clone().add(new THREE.Vector3(0, 0.1, 0));
    const tip = peak.clone().add(new THREE.Vector3(0, 0.1, 0));
    parts.add('glow', rod(line, tip, 0.037), { tint: '#ffb465', strength: 2.2 });
  }
  for (const x of [-20, 14]) {
    const foot = new THREE.Vector3(x, 8.5, 3);
    pole(peak.clone().setY(19.25), foot, 0.037);
    pole(foot, foot.clone().setY(9.68), 0.14);
    pole(peak.clone().setY(19.25), new THREE.Vector3(x, 8.5, 14), 0.045);
  }
}

/** One illuminated fascia, painted in the game's display face. */
function wordmark(group: THREE.Group, origin: THREE.Matrix4) {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 160;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff5da';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (const [label, x, size] of [
    ['RESTAURANT', 540, 68],
    ['AFTERSKI', 2380, 129],
    ['BAR', 3650, 71],
  ] as const) {
    pen.font = `900 ${size}px "Anybody Variable", sans-serif`;
    pen.letterSpacing = '10px';
    pen.fillText(label, x, 88);
  }
  for (const x of [1780, 2980]) {
    pen.save();
    pen.translate(x, 80);
    pen.fillStyle = '#ff792b';
    for (let i = 0; i < 12; i++) {
      pen.rotate(Math.PI / 6);
      pen.fillRect(-5, 12, 10, 42);
    }
    pen.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const shape = new THREE.PlaneGeometry(36.86, 1.44).rotateY(Math.PI).translate(-3, BALCONY - 0.76, -0.706);
  const lettering = new THREE.Mesh(
    shape.applyMatrix4(origin),
    patch(new THREE.MeshStandardMaterial({ map, alphaTest: 0.39, emissiveMap: map, emissive: 0xffedd6 })),
  );
  group.add(lettering);
}

/** A sun over moving silhouettes of the peaks on the LED wall behind the DJs. */
function sunrise(group: THREE.Group, origin: THREE.Matrix4) {
  const screen = new THREE.PlaneGeometry(6.44, 2.78).rotateY(Math.PI).translate(0, 1.84, 1.49);
  const material = patch(new THREE.MeshStandardMaterial({ color: 0x080e16, roughness: 0.5 }), {
    vertHead: 'varying vec2 vScreen;',
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\nvScreen=uv;' },
    fragHead: 'varying vec2 vScreen;',
    frag: {
      '#include <emissivemap_fragment>': /* glsl */ `{
        vec2 p=(vScreen-.5)*vec2(2.32,1.);
        float sun=1.-smoothstep(.31,.32,length(p-vec2(0.,.04)));
        vec3 sky=mix(vec3(2.2,.18,.05),vec3(.13,.016,.12),smoothstep(0.,.6,p.y));
        sky+=sun*vec3(2.8,1.6,.45)*(1.+uBeat);
        for(int i=0;i<3;i++){
          float j=float(i), a=p.x+(j-1.)*uTime*.055;
          float edge=.22*abs(a)+.1*sin(a*7.+j)+.05*sin(a*17.+j)-.13-j*.12;
          sky=mix(sky,vec3(.46,.065,.1)*pow(.35,j),smoothstep(edge+.012,edge,p.y));
        }
        vec2 cell=fract(vScreen*vec2(184.,80.))-.5;
        float led=mix(1.-smoothstep(.31,.52,length(cell)),.7,smoothstep(2.,12.,distance(cameraPosition,vWPos)));
        totalEmissiveRadiance+=sky*led;
      }`,
    },
  });
  group.add(new THREE.Mesh(screen.applyMatrix4(origin), material));
}

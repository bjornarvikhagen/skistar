import * as THREE from 'three';
import { snowBank } from '../lodge/building';
import { about, type Parts, pickFrom, timber, turned } from '../lodge/parts';
import type { Things } from '../lodge/things';
import type { StallDef, Trade } from './streets';

const DARK = '#c9b29c';
/** how high the counter is, and how wide and deep a stall */
export const STALL = { width: 2.6, depth: 1.7, counter: 1.005 };

/** A market stall: a counter with things for sale, under a striped roof with snow on it. */
export function addStall(parts: Parts, things: Things, { sells, colour }: StallDef) {
  const { width: w, depth: d } = STALL;
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      parts.add('beam', timber('beam', 0.1, 2.9, 0.1), { at: [(x * w) / 2, 1.1, (z * d) / 2], tint: DARK });
    }
  }
  parts.add('planks', timber('planks', w, 0.98, 0.08), { at: [0, 0.45, -d / 2], tint: '#c89a72' });
  parts.add('wood', timber('wood', w + 0.24, 0.07, 0.62), { at: [0, 0.97, -d / 2 + 0.05] });
  parts.add('planks', timber('planks', w, 2.2, 0.06), { at: [0, 1.1, d / 2], tint: '#b98f6a' });
  for (const x of [-1, 1]) {
    parts.add('planks', timber('planks', 0.06, 1.1, d), { at: [(x * w) / 2, 0.5, 0], tint: '#b98f6a' });
  }
  const strips = 8;
  for (let i = 0; i < strips; i++) {
    const width = (w + 0.6) / strips;
    const tint = i % 2 ? '#f6ecdc' : colour;
    const x = -(w + 0.6) / 2 + (i + 0.5) * width;
    for (const side of [-1, 1]) {
      const strip = new THREE.PlaneGeometry(width, 1.35).rotateX(-Math.PI / 2);
      parts.add('cloth', strip, { at: [x, 2.75, side * 0.58], turn: [side * 0.46, 0, 0], tint });
    }
    const hem = new THREE.CircleGeometry(width / 2, 10, Math.PI, Math.PI);
    parts.add('cloth', hem, { at: [x, 2.46, -1.18], tint });
  }
  parts.add('settledSnow', snowBank(w + 0.5, 0.62, 0.2), { at: [0, 2.98, 0] });
  addGoods(parts, things, sells);
  for (let i = 0; i < 9; i++) {
    parts.add('glow', new THREE.SphereGeometry(0.04, 8, 6), {
      at: [-w / 2 + (i * w) / 8, 2.38 - 0.1 * Math.sin((i / 8) * Math.PI), -d / 2 - 0.16],
      tint: '#ffbe6a',
      strength: 3,
    });
  }
  parts.add('glow', new THREE.SphereGeometry(0.09, 10, 8), {
    at: [0, 2.2, 0.1],
    tint: '#ffb45e',
    strength: 2.6,
  });
}

const WOOL = ['#c8452f', '#e9b44c', '#2f5d74', '#f0e2c8', '#3f7f6a', '#8c3f52', '#1f2125'];

/** What lies on the counter and hangs on the back wall. */
function addGoods(parts: Parts, things: Things, sells: Trade) {
  const { width: w, depth: d, counter: y } = STALL;
  const front = -d / 2 + 0.05;
  const row = (count: number, put: (x: number, i: number) => void) => {
    for (let i = 0; i < count; i++) {
      put(-w / 2 + 0.3 + (i * (w - 0.6)) / (count - 1), i);
    }
  };
  if (sells === 'waffles') {
    for (const x of [-0.85, -0.35]) {
      parts.add('paint', new THREE.CylinderGeometry(0.17, 0.19, 0.09, 24), {
        at: [x, y + 0.045, front],
        tint: '#1b1c1f',
      });
      parts.add('paint', new THREE.CylinderGeometry(0.17, 0.17, 0.04, 24), {
        at: [x, y + 0.2, front + 0.16],
        turn: [-1.1, 0, 0],
        tint: '#26282c',
      });
      parts.add('cloth', heartWaffle(0.15), { at: [x, y + 0.095, front], tint: '#d59a45' });
    }
    for (let i = 0; i < 9; i++) {
      parts.add('cloth', heartWaffle(0.14), {
        at: [0.35 + about(0, 0.015), y + 0.02 + i * 0.022, front],
        turn: [0, about(0, 0.25), 0],
        tint: pickFrom(['#d59a45', '#c98a38', '#dfa957']),
      });
    }
    things.put('jug_01', { at: [0.85, y, front] });
  } else if (sells === 'cocoa') {
    things.put('pot_enamel_01', { at: [-0.75, y, front], scale: 1.25 });
    things.put('metal_jug', { at: [-0.2, y, front + 0.05] });
    row(8, (x, i) => {
      if (x > 0.1) {
        things.mug(x, y, front + (i % 2) * 0.16 - 0.08);
      }
    });
  } else if (sells === 'head') {
    const hat = (at: [number, number, number], tint: string) => {
      const knit: [number, number][] = [
        [0.001, 0.2],
        [0.05, 0.19],
        [0.09, 0.15],
        [0.108, 0.08],
        [0.116, 0.06],
        [0.116, 0],
      ];
      parts.add('cloth', turned(knit, 16), { at, tint });
      parts.add('cloth', new THREE.SphereGeometry(0.038, 10, 7), {
        at: [at[0], at[1] + 0.215, at[2]],
        tint: '#f4ecdc',
      });
    };
    row(7, (x, i) => hat([x, y, front - 0.04 + (i % 2) * 0.12], WOOL[i % WOOL.length]));
    row(6, (x, i) => hat([x, 1.5 + (i % 2) * 0.32, d / 2 - 0.16], WOOL[(i * 3 + 1) % WOOL.length]));
  } else if (sells === 'mask') {
    row(7, (x, i) => {
      const tint = WOOL[(i * 2) % WOOL.length];
      parts.add('cloth', timber('leather', 0.17, 0.78, 0.035, 0.015), { at: [x, 1.6, d / 2 - 0.09], tint });
      parts.add('cloth', new THREE.TorusGeometry(0.085, 0.042, 8, 18).rotateX(Math.PI / 2), {
        at: [x, y + 0.04, front],
        tint: WOOL[(i * 2 + 1) % WOOL.length],
      });
    });
  } else if (sells === 'lens') {
    row(6, (x, i) => {
      const at: [number, number, number] = [x, y + 0.09, front];
      const lens = new THREE.SphereGeometry(0.13, 18, 10, -0.75, 1.5, 1.1, 0.95);
      const tint = ['#ff8a3a', '#2b5cd8', '#d9861f', '#15171b', '#e0366a', '#4cc4f0'][i];
      parts.add('pane', new THREE.SphereGeometry(0.127, 18, 10, -0.8, 1.6, 1.05, 1.05), {
        at,
        turn: [0, Math.PI / 2, 0],
      });
      parts.add('lacquer', lens, { at, turn: [0, Math.PI / 2, 0], tint });
      parts.add('cloth', timber('leather', 0.05, 0.62, 0.02, 0.008), {
        at: [x, 1.65, d / 2 - 0.08],
        tint: WOOL[(i * 2) % 7],
      });
    });
  } else {
    row(6, (x, i) => {
      const tint = pickFrom(['#b98a52', '#8a6236', '#26272a', '#cbbfa6']);
      for (const side of [-1, 1]) {
        const at: [number, number, number] = [x + side * 0.075, y + 0.03, front + (i % 2) * 0.1];
        parts.add('cloth', new THREE.SphereGeometry(0.06, 12, 8), { at, scale: [0.95, 0.5, 1.45], tint });
        parts.add('cloth', new THREE.SphereGeometry(0.026, 8, 6), {
          at: [at[0] + side * 0.055, at[1], at[2] + 0.02],
          scale: [1, 0.9, 1.7],
          tint,
        });
        parts.add('cloth', new THREE.CylinderGeometry(0.047, 0.05, 0.07, 12).rotateX(Math.PI / 2), {
          at: [at[0], at[1], at[2] + 0.1],
          scale: [1, 0.55, 1],
          tint: '#f0e2c8',
        });
      }
    });
  }
}

let waffle: THREE.BufferGeometry | undefined;
/** Five hearts in a ring, the way they come off the iron. */
export function heartWaffle(size: number) {
  if (!waffle) {
    const outline = new THREE.Shape();
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const lobe = Math.abs(Math.cos((angle * 5) / 2));
      const r = 0.74 + 0.26 * lobe ** 0.6 - 0.09 * Math.exp(-(((lobe - 1) * 14) ** 2));
      outline[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * r, Math.cos(angle) * r);
    }
    waffle = new THREE.ExtrudeGeometry(outline, {
      depth: 0.09,
      bevelSize: 0.03,
      bevelThickness: 0.03,
      bevelSegments: 2,
    });
    waffle.rotateX(-Math.PI / 2);
  }
  return waffle.clone().scale(size, size, size);
}

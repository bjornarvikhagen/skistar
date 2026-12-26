import * as THREE from 'three';
import { makeNoise, rng } from '../noise';

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return { element, pen: element.getContext('2d')! };
}

export function pictureOf(element: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A run on the map: its colour, and points from 0 to 1, right and down from the summit to the village. */
export interface MapLine {
  colour: string;
  width: number;
  points: [number, number][];
}

/** A painted map of the mountain, seen from the valley. */
export function paintMap(lines: MapLine[]) {
  const [w, h] = [1080, 720];
  const { element, pen } = canvas(w, h);
  const noise = makeNoise(12);
  const random = rng(12);
  const sky = pen.createLinearGradient(0, 0, 0, h * 0.5);
  sky.addColorStop(0, '#3f8fd0');
  sky.addColorStop(1, '#d9edf5');
  pen.fillStyle = sky;
  pen.fillRect(0, 0, w, h);
  const ridge = (x: number, layer: number) => {
    const top = [0.42, 0.13][layer];
    const peak = Math.abs(x / w - [0.2, 0.5][layer]) * [0.35, 0.75][layer];
    return h * (top + peak + 0.05 * noise(x / 90, layer * 9) + 0.02 * noise(x / 24, layer * 5 + 2));
  };
  for (const [layer, tone] of ['#b9d3e6', '#f7fafc'].entries()) {
    pen.fillStyle = tone;
    pen.beginPath();
    pen.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) {
      pen.lineTo(x, ridge(x, layer));
    }
    pen.lineTo(w, h);
    pen.fill();
  }
  // brush strokes of shade down the slopes
  pen.lineWidth = 3;
  for (let i = 0; i < 900; i++) {
    const x = random() * w;
    const y = ridge(x, 1) + random() * h * 0.75;
    const lean = Math.sign(x - w / 2) * 16;
    pen.strokeStyle = noise(x / 60, y / 60) > 0.05 ? 'rgba(126,164,199,0.22)' : 'rgba(255,255,255,0.5)';
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(x + lean, y + 26);
    pen.stroke();
  }
  // forest
  for (let i = 0; i < 1500; i++) {
    const x = random() * w;
    const y = h * (0.42 + (0.58 * i) / 1500); // the nearest last, in front
    if (y < ridge(x, 1) + 110 || noise(x / 110, y / 120) < -0.05) {
      continue;
    }
    pen.fillStyle = i % 3 ? '#2f5b4b' : '#46765c';
    pen.beginPath();
    pen.moveTo(x, y - 13);
    pen.lineTo(x + 5, y);
    pen.lineTo(x - 5, y);
    pen.fill();
  }
  for (const [halo, extra] of [
    [true, 16],
    [false, 0],
  ] as const) {
    for (const { colour, width, points } of lines) {
      pen.strokeStyle = halo ? '#ffffff' : colour;
      pen.lineWidth = width + extra;
      pen.lineCap = pen.lineJoin = 'round';
      pen.beginPath();
      for (const [x, y] of points) {
        // wider at the bottom, like a mountain seen from below
        pen.lineTo(w * (0.5 + (x - 0.5) * (0.34 + 0.5 * y)), h * (0.19 + 0.74 * y));
      }
      pen.stroke();
    }
  }
  return element;
}

/** Hand lettering for the sign outside. The ground is see-through. */
export function chalkText() {
  const { element, pen } = canvas(512, 768);
  pen.textAlign = 'center';
  pen.fillStyle = '#fff4dc';
  const line = (text: string, y: number, size: number, colour = '#fff4dc') => {
    pen.font = `900 ${size}px "Anybody Variable", sans-serif`;
    pen.fillStyle = colour;
    pen.fillText(text, 256, y);
  };
  line('COME IN', 170, 92);
  line('hot cocoa', 290, 62, '#ffc22e');
  line('waffles', 380, 62, '#ff9d85');
  line('loud music', 470, 62, '#9fdcf0');
  pen.strokeStyle = '#fff4dc';
  pen.lineWidth = 9;
  pen.lineCap = 'round';
  // a steaming mug
  pen.strokeRect(186, 580, 110, 96);
  pen.beginPath();
  pen.arc(298, 626, 28, -1.4, 1.4);
  pen.stroke();
  for (const x of [212, 242, 272]) {
    pen.beginPath();
    pen.moveTo(x, 560);
    pen.bezierCurveTo(x - 16, 544, x + 16, 530, x, 512);
    pen.stroke();
  }
  // chalk is never even
  pen.globalCompositeOperation = 'destination-out';
  const noise = makeNoise(5);
  for (let i = 0; i < 5000; i++) {
    const [x, y] = [((i * 0.618034) % 1) * 512, ((i * 0.754878) % 1) * 768];
    pen.fillStyle = `rgba(0,0,0,${0.35 + 0.3 * noise(x / 9, y / 9)})`;
    pen.fillRect(x, y, 3, 3);
  }
  return element;
}

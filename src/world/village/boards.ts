import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../../gfx';

const [WIDE, HIGH] = [512, 96];

/** Painted words on boards. All of them share one picture, so together they are drawn at once. */
export class Boards {
  private words: string[] = [];
  private shapes: THREE.BufferGeometry[] = [];

  /** A board `width` metres wide in the plane z = 0 of `at`, read from its -z side. An arrow can point left or right. */
  add(text: string, at: THREE.Matrix4, width: number) {
    if (!this.words.includes(text)) {
      this.words.push(text);
    }
    const shape = new THREE.PlaneGeometry(width, (width * HIGH) / WIDE).rotateY(Math.PI).applyMatrix4(at);
    shape.userData.row = this.words.indexOf(text);
    this.shapes.push(shape);
  }

  build() {
    const { words, shapes } = this;
    const canvas = document.createElement('canvas');
    canvas.width = WIDE;
    canvas.height = HIGH * words.length;
    const pen = canvas.getContext('2d')!;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    words.forEach((word, i) => {
      const isBlue = word === 'P';
      pen.fillStyle = isBlue ? '#1c5fae' : '#2b211b';
      pen.fillRect(0, i * HIGH, WIDE, HIGH);
      pen.strokeStyle = pen.fillStyle = '#f6ead2';
      pen.lineWidth = 4;
      pen.strokeRect(7, i * HIGH + 7, WIDE - 14, HIGH - 14);
      pen.font = '800 54px "Anybody Variable", sans-serif';
      pen.fillText(word, WIDE / 2, (i + 0.53) * HIGH, WIDE - 50);
    });
    const picture = new THREE.CanvasTexture(canvas);
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 8;
    for (const shape of shapes) {
      const { uv } = shape.attributes;
      for (let i = 0; i < uv.count; i++) {
        uv.setY(i, 1 - (shape.userData.row + 1 - uv.getY(i)) / words.length);
      }
    }
    const material = patch(new THREE.MeshStandardMaterial({ map: picture, roughness: 0.7 }));
    const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
    mesh.receiveShadow = true;
    return mesh;
  }
}

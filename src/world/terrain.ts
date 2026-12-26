import * as THREE from 'three';
import { smooth } from '../math';
import { snowMaterial } from './snow-material';
import type { Track } from './track';

/** rows (metres of track) in one mesh; meshes off screen are skipped */
const CHUNK = 48;
/** The columns of the grid, in metres from the middle of the piste: close together there, further apart on the hillsides. */
const COLUMNS = columns();
const C = COLUMNS.length;

function columns() {
  const right: number[] = [];
  for (let x = 0; x < 150; x += x < 22 ? 0.85 : Math.min(0.85 + (x - 22) * 0.075, 6.5)) {
    right.push(x);
  }
  const left = right.slice(1).map((x) => -x);
  return [...left.reverse(), ...right];
}

/** Triangles for a whole chunk. */
function gridIndex() {
  const index: number[] = [];
  for (let row = 0; row < CHUNK; row++) {
    for (let column = 0; column < C - 1; column++) {
      const a = row * C + column;
      index.push(a, a + 1, a + C, a + 1, a + C + 1, a + C);
    }
  }
  return index;
}

/** The snow as a mesh that follows the piste, one row per metre. */
export class Terrain {
  readonly group = new THREE.Group();
  private material = snowMaterial();
  private rows: number;
  /** x of every grid point, and its height */
  private x: Float32Array;
  private height: Float32Array;
  /** for the material, three numbers per grid point: how groomed it is, how much sun reaches it, and a spare */
  private info: Float32Array;
  private chunks: { firstRow: number; info: THREE.BufferAttribute }[] = [];

  constructor(readonly track: Track) {
    this.rows = track.to - track.from + 1;
    this.x = new Float32Array(this.rows * C);
    this.height = new Float32Array(this.rows * C);
    this.info = new Float32Array(this.rows * C * 3);
    this.measure();
    const index = gridIndex();
    for (let row = 0; row < this.rows - 1; row += CHUNK) {
      this.addChunk(row, Math.min(CHUNK, this.rows - 1 - row) + 1, index);
    }
  }

  private measure() {
    const { track } = this;
    for (let row = 0; row < this.rows; row++) {
      const s = track.from + row;
      const centre = track.centre(s);
      const half = track.half(s);
      for (let column = 0; column < C; column++) {
        const i = row * C + column;
        this.x[i] = centre + COLUMNS[column];
        this.height[i] = track.ground(this.x[i], s);
        this.info[i * 3] = 1 - smooth(half - 1.2, half + 0.8, Math.abs(COLUMNS[column]));
        this.info[i * 3 + 1] = 1;
      }
    }
  }

  private addChunk(firstRow: number, rows: number, index: number[]) {
    const { track, x, height } = this;
    const position = new Float32Array(rows * C * 3);
    const normal = new Float32Array(rows * C * 3);
    const across = new Float32Array(rows * C);
    for (let i = 0; i < rows * C; i++) {
      const row = firstRow + Math.floor(i / C);
      const column = i % C;
      const at = row * C + column;
      position.set([x[at], height[at], -(track.from + row)], i * 3);
      normal.set(this.normal(row, column), i * 3);
      across[i] = COLUMNS[column];
    }
    const info = new THREE.BufferAttribute(new Float32Array(rows * C * 3), 3);
    this.chunks.push({ firstRow, info });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geometry.setAttribute('info', info);
    geometry.setIndex(index.slice(0, (rows - 1) * (C - 1) * 6));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private normal(row: number, column: number) {
    const { x, height } = this;
    const left = Math.max(column - 1, 0);
    const right = Math.min(column + 1, C - 1);
    const above = Math.max(row - 1, 0) * C + column;
    const below = Math.min(row + 1, this.rows - 1) * C + column;
    const metres = (below - above) / C;
    const dx = (height[row * C + right] - height[row * C + left]) / (COLUMNS[right] - COLUMNS[left]);
    // columns follow the piste, so remove its sideways drift from the downhill slope
    const drift = (x[below] - x[above]) / metres;
    const ds = (height[below] - height[above]) / metres - dx * drift;
    const l = 1 / Math.hypot(dx, 1, ds);
    return [-dx * l, l, ds * l];
  }

  /** Paints the soft long-range shadow of something standing at x, s. Call `commit` when all are done. */
  shade(x: number, s: number, height: number, radius: number, toSun: THREE.Vector3) {
    const flat = Math.hypot(toSun.x, toSun.z);
    const length = Math.min((height * flat) / Math.max(toSun.y, 0.12), 34);
    // the way the shadow falls, in (x, s)
    const towardsX = -toSun.x / (flat || 1);
    const towardsS = toSun.z / (flat || 1);
    const tip = s + towardsS * length;
    const first = Math.max(Math.floor(Math.min(s, tip) - radius), this.track.from);
    const last = Math.min(Math.ceil(Math.max(s, tip) + radius), this.track.to);
    for (let at = first; at <= last; at++) {
      const centre = this.track.centre(at);
      const row = at - this.track.from;
      for (let column = 0; column < C; column++) {
        const dx = centre + COLUMNS[column] - x;
        const ds = at - s;
        const along = dx * towardsX + ds * towardsS;
        const off = Math.abs(dx * towardsS - ds * towardsX);
        if (along < -radius || along > length) {
          continue;
        }
        const width = radius * (1 - Math.max(along, 0) / length) + 0.5;
        const dark = smooth(width + 0.8, width * 0.3, off) * smooth(length, length * 0.6, along);
        this.info[(row * C + column) * 3 + 1] *= 1 - 0.8 * dark;
      }
    }
  }

  /** Sends the painted shadows to the meshes. */
  commit() {
    for (const { firstRow, info } of this.chunks) {
      const start = firstRow * C * 3;
      info.copyArray(this.info.subarray(start, start + info.array.length));
      info.needsUpdate = true;
    }
  }

  dispose() {
    this.group.traverse((object) => (object as THREE.Mesh).geometry?.dispose());
    this.material.dispose();
  }
}

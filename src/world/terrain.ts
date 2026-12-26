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

/** Far away, rows are skipped: from this many metres, only every so many rows are used. Largest first. */
const DETAIL = [
  { from: 260, step: 4 },
  { from: 110, step: 2 },
  { from: 0, step: 1 },
];

/**
 * Triangles for `rows` rows of the grid. Chunks with a different `step` still meet without gaps, because the first and
 * the last row are always there.
 */
function gridIndex(rows: number, step: number) {
  const index: number[] = [];
  for (let row = 0; row < rows; row += step) {
    const down = Math.min(step, rows - row) * C;
    for (let column = 0; column < C - 1; column++) {
      const a = row * C + column;
      index.push(a, a + 1, a + down, a + 1, a + down + 1, a + down);
    }
  }
  return new THREE.BufferAttribute(new Uint16Array(index), 1);
}

/** One stretch of snow, with its triangles for each level of `DETAIL`. */
interface Chunk {
  firstRow: number;
  /** metres of track */
  from: number;
  to: number;
  geometry: THREE.BufferGeometry;
  info: THREE.BufferAttribute;
  levels: THREE.BufferAttribute[];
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
  private chunks: Chunk[] = [];

  constructor(readonly track: Track) {
    this.rows = track.to - track.from + 1;
    this.x = new Float32Array(this.rows * C);
    this.height = new Float32Array(this.rows * C);
    this.info = new Float32Array(this.rows * C * 3);
    this.measure();
    const makeLevels = (rows: number) => DETAIL.map(({ step }) => gridIndex(rows, step));
    const whole = makeLevels(CHUNK);
    for (let row = 0; row < this.rows - 1; row += CHUNK) {
      const rows = Math.min(CHUNK, this.rows - 1 - row);
      this.addChunk(row, rows + 1, rows === CHUNK ? whole : makeLevels(rows));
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

  private addChunk(firstRow: number, rows: number, levels: THREE.BufferAttribute[]) {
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
    const geometry = new THREE.BufferGeometry();
    const from = track.from + firstRow;
    this.chunks.push({ firstRow, from, to: from + rows - 1, geometry, info, levels });
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geometry.setAttribute('info', info);
    geometry.setIndex(levels[DETAIL.length - 1]);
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

  /** Uses fewer triangles for the snow that is far from the camera. */
  update(cam: THREE.Vector3) {
    const s = -cam.z;
    for (const { from, to, geometry, levels } of this.chunks) {
      const distance = Math.max(from - s, s - to, 0);
      const level = levels[DETAIL.findIndex((detail) => distance >= detail.from)];
      if (geometry.index !== level) {
        geometry.setIndex(level);
      }
    }
  }

  dispose() {
    this.group.traverse((object) => (object as THREE.Mesh).geometry?.dispose());
    this.material.dispose();
  }
}

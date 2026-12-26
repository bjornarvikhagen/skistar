import * as THREE from 'three';
import { smooth } from '../math';
import { BOUNDS, type Mountain } from './mountain';
import { snowMaterial } from './snow-material';

/** The snow is made of square tiles, this many metres wide, with a point every metre on and near the runs. */
const TILE = 64;
/** How far apart the points used are, from how many metres away. Largest first. */
const DETAIL = [
  { from: 560, step: 8 },
  { from: 260, step: 4 },
  { from: 120, step: 2 },
  { from: 0, step: 1 },
];
/** Tiles hang down a little at their edges, which hides the cracks between neighbours with a different `step`. */
const SKIRT = 2.5;
/** The painted shadows are renewed when the sun has moved this far, in radians, this many trees in a frame. */
const SUN_MOVED = 0.05;
const A_FEW = 120;

const WIDTH = BOUNDS.right - BOUNDS.left;
const LENGTH = BOUNDS.bottom - BOUNDS.top;

/** Something that keeps the sun off the snow. */
interface Caster {
  x: number;
  s: number;
  height: number;
  radius: number;
}

interface Tile {
  mesh: THREE.Mesh;
  /** middle of the tile, and metres between its points */
  x: number;
  s: number;
  spacing: number;
}

/** The snow as a mesh. */
export class Terrain {
  readonly group = new THREE.Group();
  private tiles: Tile[] = [];
  private casters: Caster[] = [];
  /** how much sun reaches every square metre, 0 to 255 */
  private light = new Uint8Array(WIDTH * LENGTH).fill(255);
  private shade = new THREE.DataTexture(this.light, WIDTH, LENGTH, THREE.RedFormat);
  /** the next version, on the way */
  private canvas = new Uint8Array(WIDTH * LENGTH);
  private painting: { toSun: THREE.Vector3; next: number } | null = null;
  private paintedFor = new THREE.Vector3(0, -1, 0);
  private material: THREE.Material;
  private indices = new Map<string, THREE.BufferAttribute>();

  constructor(private mountain: Mountain) {
    this.shade.minFilter = this.shade.magFilter = THREE.LinearFilter;
    this.shade.unpackAlignment = 1;
    this.material = snowMaterial(
      this.shade,
      new THREE.Vector4(BOUNDS.left, BOUNDS.top, 1 / WIDTH, 1 / LENGTH),
    );
  }

  /** Makes the tiles of one row across the mountain. Returns false when there are no more. */
  addRow(row: number) {
    const top = BOUNDS.top + row * TILE;
    if (top >= BOUNDS.bottom) {
      return false;
    }
    for (let left = BOUNDS.left; left < BOUNDS.right; left += TILE) {
      const far = this.mountain.edgeAt(left + TILE / 2, top + TILE / 2) > TILE * 1.2;
      this.addTile(left, top, far ? 4 : this.touchesRun(left, top) ? 1 : 2);
    }
    return true;
  }
  static get rows() {
    return LENGTH / TILE;
  }

  private touchesRun(left: number, top: number) {
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        if (this.mountain.edgeAt(left + (i * TILE) / 4, top + (j * TILE) / 4) < 3) {
          return true;
        }
      }
    }
    return false;
  }

  private addTile(left: number, top: number, spacing: number) {
    const { mountain } = this;
    const n = TILE / spacing;
    // one more point on every side, for the slope at the edges
    const wide = n + 3;
    const heights = new Float32Array(wide * wide);
    for (let j = 0; j < wide; j++) {
      for (let i = 0; i < wide; i++) {
        heights[j * wide + i] = mountain.ground(left + (i - 1) * spacing, top + (j - 1) * spacing);
      }
    }
    const count = (n + 1) ** 2 + 4 * (n + 1);
    const position = new Float32Array(count * 3);
    const normal = new Int16Array(count * 4);
    const groom = new Uint8Array(count * 4);
    const across = new Float32Array(count);
    const put = (at: number, i: number, j: number, sink: number) => {
      const x = left + i * spacing;
      const s = top + j * spacing;
      const h = (j + 1) * wide + i + 1;
      position.set([x, heights[h] - sink, -s], at * 3);
      const dx = (heights[h + 1] - heights[h - 1]) / (2 * spacing);
      const ds = (heights[h + wide] - heights[h - wide]) / (2 * spacing);
      const l = 32767 / Math.hypot(dx, 1, ds);
      normal.set([-dx * l, l, ds * l], at * 4);
      groom[at * 4] = 255 * (1 - smooth(-1.2, 0.8, mountain.edgeAt(x, s)));
      across[at] = x - mountain.middle(x, s);
    };
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        put(j * (n + 1) + i, i, j, 0);
      }
    }
    for (let k = 0; k <= n; k++) {
      const first = (n + 1) ** 2;
      put(first + k, k, 0, SKIRT);
      put(first + (n + 1) + k, k, n, SKIRT);
      put(first + 2 * (n + 1) + k, 0, k, SKIRT);
      put(first + 3 * (n + 1) + k, n, k, SKIRT);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    geometry.setAttribute('groom', new THREE.BufferAttribute(groom, 4, true));
    geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geometry.setIndex(this.index(n, 1));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.tiles.push({ mesh, x: left + TILE / 2, s: top + TILE / 2, spacing });
  }

  /** Triangles for a tile of `n` by `n` squares that uses every `step`th point. */
  private index(n: number, step: number) {
    const key = `${n} ${step}`;
    const known = this.indices.get(key);
    if (known) {
      return known;
    }
    const index: number[] = [];
    const row = n + 1;
    for (let j = 0; j < n; j += step) {
      for (let i = 0; i < n; i += step) {
        const a = j * row + i;
        const b = a + step * row;
        index.push(a, a + step, b, a + step, b + step, b);
      }
    }
    const skirt = (edge: (k: number) => number, first: number, flip: boolean) => {
      for (let k = 0; k < n; k += step) {
        const [a, b] = [edge(k), edge(k + step)];
        const [c, d] = [first + k, first + k + step];
        index.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
      }
    };
    const first = row * row;
    skirt((k) => k, first, true);
    skirt((k) => n * row + k, first + row, false);
    skirt((k) => k * row, first + 2 * row, false);
    skirt((k) => k * row + n, first + 3 * row, true);
    const made = new THREE.BufferAttribute(new Uint16Array(index), 1);
    this.indices.set(key, made);
    return made;
  }

  /** Remembers something that casts a soft shadow, seen from far away. `paint` draws them all. */
  addShade(x: number, s: number, height: number, radius: number) {
    this.casters.push({ x, s, height, radius });
  }

  /**
   * Draws the long-range shadows for a sun in this direction. That is much work, so while the sun moves it happens a
   * little in every frame; `now` does it all at once.
   */
  followSun(toSun: THREE.Vector3, now = false) {
    if ((!this.painting || now) && toSun.angleTo(this.paintedFor) > (now ? 0 : SUN_MOVED)) {
      this.painting = { toSun: toSun.clone(), next: 0 };
      this.canvas.fill(255);
    }
    const { painting, casters } = this;
    if (!painting) {
      return;
    }
    const end = now ? casters.length : Math.min(casters.length, painting.next + A_FEW);
    this.paint(casters.slice(painting.next, end), painting.toSun);
    painting.next = end;
    if (end === casters.length) {
      this.light.set(this.canvas);
      this.shade.needsUpdate = true;
      this.paintedFor.copy(painting.toSun);
      this.painting = null;
    }
  }

  private paint(casters: Caster[], toSun: THREE.Vector3) {
    const flat = Math.hypot(toSun.x, toSun.z) || 1;
    // the way shadows fall, in (x, s)
    const alongX = -toSun.x / flat;
    const alongS = toSun.z / flat;
    for (const { x, s, height, radius } of casters) {
      const length = Math.min((height * flat) / Math.max(toSun.y, 0.12), 34);
      const tipX = x + alongX * length;
      const tipS = s + alongS * length;
      const left = Math.max(Math.floor(Math.min(x, tipX) - radius), BOUNDS.left);
      const right = Math.min(Math.ceil(Math.max(x, tipX) + radius), BOUNDS.right - 1);
      const top = Math.max(Math.floor(Math.min(s, tipS) - radius), BOUNDS.top);
      const bottom = Math.min(Math.ceil(Math.max(s, tipS) + radius), BOUNDS.bottom - 1);
      for (let atS = top; atS <= bottom; atS++) {
        for (let atX = left; atX <= right; atX++) {
          const dx = atX - x;
          const ds = atS - s;
          const along = dx * alongX + ds * alongS;
          if (along < -radius || along > length) {
            continue;
          }
          const off = Math.abs(dx * alongS - ds * alongX);
          const width = radius * (1 - Math.max(along, 0) / length) + 0.5;
          const dark = smooth(width + 0.8, width * 0.3, off) * smooth(length, length * 0.6, along);
          this.canvas[(atS - BOUNDS.top) * WIDTH + atX - BOUNDS.left] *= 1 - 0.8 * dark;
        }
      }
    }
  }

  /** Uses fewer triangles for the snow that is far from the camera. */
  update(cam: THREE.Vector3) {
    for (const { mesh, x, s, spacing } of this.tiles) {
      const away = Math.max(Math.abs(cam.x - x), Math.abs(-cam.z - s)) - TILE / 2;
      const { step } = DETAIL.find((detail) => away >= detail.from) ?? DETAIL[DETAIL.length - 1];
      const index = this.index(TILE / spacing, Math.max(1, step / spacing));
      if (mesh.geometry.index !== index) {
        mesh.geometry.setIndex(index);
      }
    }
  }
}

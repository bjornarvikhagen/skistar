import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../noise';
import { type LodgeMaterials, TILE } from './materials';

type Name = keyof LodgeMaterials;
type Point = [x: number, y: number, z: number];
export interface Placing {
  at?: Point;
  /** radians about x, y and z */
  turn?: Point;
  scale?: number | Point;
  /** multiplies the material's colour */
  tint?: THREE.ColorRepresentation;
  /** how much brighter than 1 the tint is, for things that shine */
  strength?: number;
}

/** The same every time the lodge is built. */
export const random = rng(4711);
export const pickFrom = <T>(list: T[]) => list[Math.floor(random() * list.length)];
/** A number around `middle`, at most `spread` away. */
export const about = (middle: number, spread: number) => middle + (random() * 2 - 1) * spread;

/** Collects shapes, and joins all that share a material into one mesh. */
export class Parts {
  private shapes = new Map<Name, THREE.BufferGeometry[]>();
  /** where the next shapes go: their places are measured from here */
  readonly origin = new THREE.Matrix4();

  add(
    name: Name,
    shape: THREE.BufferGeometry,
    { at, turn, scale = 1, tint = '#fff', strength = 1 }: Placing = {},
  ) {
    const size = typeof scale === 'number' ? [scale, scale, scale] : scale;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(turn ?? [0, 0, 0]), 'YXZ')),
      new THREE.Vector3(...size),
    );
    const placed = tidy(shape).applyMatrix4(matrix.premultiply(this.origin));
    const colour = new THREE.Color(tint).multiplyScalar(strength);
    const { color } = placed.attributes;
    for (let i = 0; i < color.count; i++) {
      color.setXYZ(i, color.getX(i) * colour.r, color.getY(i) * colour.g, color.getZ(i) * colour.b);
    }
    const list = this.shapes.get(name) ?? [];
    list.push(placed);
    this.shapes.set(name, list);
  }

  /** `tiny` things throw no shadow, because nobody would miss it. */
  build(materials: LodgeMaterials, tiny: Name[] = []) {
    const group = new THREE.Group();
    for (const [name, shapes] of this.shapes) {
      const mesh = new THREE.Mesh(mergeGeometries(shapes), materials[name]);
      const seeThrough = name === 'glass' || name === 'glow' || name === 'ice';
      mesh.name = name;
      mesh.castShadow = !seeThrough && !tiny.includes(name);
      mesh.receiveShadow = !seeThrough;
      mesh.renderOrder = name === 'glass' ? 2 : 0;
      group.add(mesh);
    }
    return group;
  }
}

/** A copy with exactly the attributes that every shape here has, so that they can be joined. */
function tidy(shape: THREE.BufferGeometry) {
  const copy = new THREE.BufferGeometry();
  const { position, normal, uv, color } = shape.attributes;
  const count = position.count;
  copy.setAttribute('position', plain(position, 3));
  copy.setAttribute('normal', plain(normal, 3));
  copy.setAttribute('uv', uv ? plain(uv, 2) : new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  copy.setAttribute(
    'color',
    color ? plain(color, 3) : new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3),
  );
  // a point where nothing meets has no normal, and that would leave black holes in the picture
  const normals = copy.attributes.normal;
  for (let i = 0; i < count; i++) {
    if (Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) < 1e-4) {
      normals.setXYZ(i, 0, 1, 0);
    }
  }
  const index = shape.index ? Array.from(shape.index.array) : Array.from({ length: count }, (_, i) => i);
  copy.setIndex(index);
  return copy;
}
function plain(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number) {
  const out = new Float32Array(attribute.count * size);
  for (let i = 0; i < attribute.count; i++) {
    for (let k = 0; k < size; k++) {
      out[i * size + k] = attribute.getComponent(i, k);
    }
  }
  return new THREE.BufferAttribute(out, size);
}

/** Lays a texture on a shape by its flat sides, in metres. With `upright` the pattern runs along the other way. */
export function wrap(shape: THREE.BufferGeometry, tile: number, along: 'x' | 'y' | 'z', upright = false) {
  const { position, normal } = shape.attributes;
  const uv = new Float32Array(position.count * 2);
  const [shiftU, shiftV] = [random(), random()];
  for (let i = 0; i < position.count; i++) {
    const p = { x: position.getX(i), y: position.getY(i), z: position.getZ(i) };
    const n = { x: Math.abs(normal.getX(i)), y: Math.abs(normal.getY(i)), z: Math.abs(normal.getZ(i)) };
    const facing = n.x > n.y && n.x > n.z ? 'x' : n.y > n.z ? 'y' : 'z';
    const others = (['x', 'y', 'z'] as const).filter((axis) => axis !== facing);
    const grain = others.includes(along) ? along : others.find((axis) => axis !== 'y')!;
    const across = others.find((axis) => axis !== grain)!;
    const [a, b] = [p[grain] / tile + shiftU, p[across] / tile + shiftV];
    uv.set(upright ? [b, a] : [a, b], i * 2);
  }
  shape.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return shape;
}

/** Materials whose picture shows the grain going up instead of sideways. */
const UPRIGHT: Partial<Record<Name, boolean>> = { beam: true, wood: false };

/** A piece of timber with softened edges, the grain along its longest side. */
export function timber(name: keyof typeof TILE, width: number, height: number, depth: number, soft = 0.012) {
  const longest = Math.max(width, height, depth);
  const along = longest === width ? 'x' : longest === height ? 'y' : 'z';
  const least = Math.min(width, height, depth);
  const shape = new RoundedBoxGeometry(width, height, depth, 1, Math.min(soft, least * 0.4));
  return wrap(shape, TILE[name], along, UPRIGHT[name]);
}

/** A flat piece in the plane z = 0 from its corners, with holes. The texture lies in metres. */
export function sheet(
  name: keyof typeof TILE,
  corners: [number, number][],
  holes: [number, number][][] = [],
) {
  const points = (list: [number, number][]) => list.map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(points(corners));
  shape.holes = holes.map((hole) => new THREE.Path(points(hole)));
  const flat = new THREE.ShapeGeometry(shape);
  const { uv } = flat.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / TILE[name], uv.getY(i) / TILE[name]);
  }
  return flat;
}

/** Something turned on a lathe, from [radius, height] points. */
export const turned = (profile: [number, number][], sides = 18) =>
  new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    sides,
  );

/** A bar from one point to another. */
export function rod(from: THREE.Vector3, to: THREE.Vector3, radius: number, sides = 6) {
  const along = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    along.clone().normalize(),
  );
  const middle = from.clone().lerp(to, 0.5);
  return new THREE.CylinderGeometry(radius, radius, along.length(), sides)
    .applyQuaternion(turn)
    .translate(middle.x, middle.y, middle.z);
}

/** Moves every point along its normal by `amount`, the same for points in the same place. */
export function roughen(shape: THREE.BufferGeometry, amount: (x: number, y: number, z: number) => number) {
  const { position, normal } = shape.attributes;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const out = amount(x, y, z);
    position.setXYZ(i, x + normal.getX(i) * out, y + normal.getY(i) * out, z + normal.getZ(i) * out);
  }
  shape.computeVertexNormals();
  return shape;
}

import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../../gfx';
import { addBuilding } from './building';
import { makeFire } from './fire';
import { BALL, Furniture } from './furniture';
import { RoomLight } from './light';
import { FEET, feet, lodgeMaterials, type SharedMaterials } from './materials';
import { Parts, rod, timber } from './parts';
import { chalkText, type MapLine, paintMap, pictureOf } from './pictures';
import type { Spot } from './plan';
import * as plan from './plan';

export { FLOOR_ABOVE_SNOW } from './plan';

/** Metres from where only the glowing windows are left of the room. */
const FAR = 150;

export interface LodgeSpot {
  kind: Spot['kind'];
  /** on the floor, in the world */
  at: THREE.Vector3;
  yaw: number;
  /** height of the seat above the floor */
  seat?: number;
  /** there is something in front to put a mug on */
  table?: boolean;
}

/** Fetches the small models that fill the lodge. */
export const loadLodge = (): Promise<GLTF> =>
  new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}assets/lodge/things.glb`);

/** A timber lodge with an open fire. `at` is the middle of its floor; the door is on the side of its own -z.
 * `map` is what to draw on the map inside. */
export class Lodge {
  readonly group = new THREE.Group();
  readonly spots: LodgeSpot[];
  readonly things: { kind: 'map' | 'gear'; at: THREE.Vector3; yaw: number }[];
  /** just outside, below the steps */
  readonly door: { at: THREE.Vector3; yaw: number };
  /** in the middle of the door */
  readonly doorway: THREE.Vector3;
  /** trees stay outside this distance from the middle */
  readonly radius = 15;
  /** what it is built from; the village uses the same */
  readonly materials: ReturnType<typeof lodgeMaterials>;
  /** opens the door; set it before `update` */
  someoneAtDoor = false;

  private inside: THREE.Group;
  private leaves: THREE.Object3D[];
  private light: RoomLight;
  private map: THREE.MeshStandardMaterial;
  private open = 0;
  private toWorld = new THREE.Matrix4();
  private toLocal = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(shared: SharedMaterials, things: GLTF, map: MapLine[], at: THREE.Vector3, turn: number) {
    this.group.position.copy(at);
    this.group.rotation.y = turn;
    this.group.updateMatrixWorld();
    this.toWorld.copy(this.group.matrixWorld);
    this.toLocal.copy(this.toWorld).invert();

    const place = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z).applyMatrix4(this.toWorld);
    this.spots = plan.SPOTS.map(({ x, z, yaw, ...rest }) => ({ ...rest, at: place(x, z), yaw: yaw - turn }));
    this.things = plan.THINGS.map(({ kind, x, z, yaw }) => ({ kind, at: place(x, z), yaw: yaw - turn }));
    const outside = plan.PORCH_EDGE - plan.STEPS.deep * plan.STEPS.count - 0.4;
    this.door = { at: place(0, outside, -plan.FLOOR_ABOVE_SNOW), yaw: Math.PI - turn };

    this.doorway = place(0, plan.FRONT);

    const materials = lodgeMaterials(shared, BALL);
    this.materials = materials;
    const shell = new Parts();
    const room = new Parts();
    addBuilding(shell, room);
    new Furniture(shell, room, things);
    this.inside = room.build(materials, ['paint', 'cloth', 'steel']);
    this.leaves = [-1, 1].map((side) => makeLeaf(side, materials.beam));
    this.map = patch(new THREE.MeshStandardMaterial({ map: pictureOf(paintMap(map)), roughness: 0.7 }));
    this.inside.add(makeFire(), this.makeMapPicture());
    this.group.add(shell.build(materials), this.inside, ...this.leaves, makeChalk());
    this.light = new RoomLight(at, turn);
  }

  /** Height of the floor, porch or step under a place in the world, or null beside the lodge. */
  floorAt(x: number, z: number): number | null {
    const { x: localX, z: localZ } = this.a.set(x, 0, z).applyMatrix4(this.toLocal);
    const floor = plan.floorAt(localX, localZ);
    return floor === null ? null : floor + this.group.position.y;
  }

  /** Moves a walker out of walls and furniture. */
  push(p: THREE.Vector3, radius: number) {
    p.applyMatrix4(this.toLocal);
    plan.push(p, radius);
    p.applyMatrix4(this.toWorld);
  }

  /** Keeps skis, and people who fall, out of the house, the porch and the steps. Returns false if `p` was outside. */
  keepOut(p: THREE.Vector3, radius: number) {
    const { x, z } = this.group.position;
    if (Math.abs(p.x - x) > this.radius || Math.abs(p.z - z) > this.radius) {
      return false;
    }
    p.applyMatrix4(this.toLocal);
    const wasIn = plan.keepOut(p, radius);
    p.applyMatrix4(this.toWorld);
    return wasIn;
  }

  isInside(p: THREE.Vector3) {
    return plan.isInside(this.a.copy(p).applyMatrix4(this.toLocal));
  }

  /** 0 outside, 1 well inside, smooth through the door. Good for exposure and sound. */
  howFarIn(p: THREE.Vector3) {
    return plan.howFarIn(this.a.copy(p).applyMatrix4(this.toLocal));
  }

  /** How much of the way from one point to another a camera can go before a wall or the roof, 0 to 1. */
  sightLine(from: THREE.Vector3, to: THREE.Vector3) {
    return plan.sightLine(
      this.a.copy(from).applyMatrix4(this.toLocal),
      this.b.copy(to).applyMatrix4(this.toLocal),
    );
  }

  /** Soft shadows on the floor under these people, who are in the world. */
  shadePeople(people: readonly THREE.Vector3[]) {
    for (let i = 0; i < FEET; i++) {
      if (i < people.length) {
        feet.value[i].copy(people[i]);
      } else {
        feet.value[i].set(0, -1e4, 0);
      }
    }
  }

  update(dt: number, beat: number, camera: THREE.Vector3) {
    this.light.update(dt, beat);
    this.inside.visible = camera.distanceTo(this.group.position) < FAR;
    this.open += ((this.someoneAtDoor ? 1 : 0) - this.open) * (1 - Math.exp(-dt * 4.5));
    this.leaves.forEach((leaf, i) => {
      leaf.rotation.y = (i ? 1 : -1) * this.open * 1.85;
    });
  }

  dispose() {
    this.light.dispose();
    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    });
  }

  private makeMapPicture() {
    const { width, height, y, z } = plan.MAP;
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.map);
    picture.position.set(-plan.ROOM_SHAPE.x + 0.03, y, z);
    picture.rotation.y = Math.PI / 2;
    picture.name = 'map';
    picture.receiveShadow = true;
    return picture;
  }
}

/** One half of the door, turning around its outer edge. */
function makeLeaf(side: number, material: THREE.Material) {
  const width = plan.DOOR.half - 0.1;
  const height = plan.DOOR.height - 0.1;
  const parts = new Parts();
  const inwards = -side;
  for (let i = 0; i < 5; i++) {
    const plank = timber('beam', width / 5 - 0.004, height, 0.05);
    parts.add('beam', plank, { at: [(inwards * width * (i + 0.5)) / 5, height / 2, 0], tint: '#b4532f' });
  }
  for (const face of [-1, 1]) {
    for (const y of [0.25, height / 2, height - 0.25]) {
      parts.add('beam', timber('beam', width - 0.04, 0.13, 0.03), {
        at: [(inwards * width) / 2, y, face * 0.035],
        tint: '#94401f',
      });
    }
    for (const y of [0.25, height - 0.25]) {
      parts.add('beam', timber('beam', width * 0.7, 0.045, 0.012), {
        at: [inwards * width * 0.36, y, face * 0.054],
        tint: '#1a1614',
      });
    }
    const x = inwards * (width - 0.09);
    const grip = rod(
      new THREE.Vector3(x, 0.92, face * 0.085),
      new THREE.Vector3(x, 1.28, face * 0.085),
      0.013,
      8,
    );
    parts.add('beam', grip, { tint: '#1a1614' });
  }
  const leaf = parts.build({ beam: material } as never).children[0];
  leaf.position.set(side * (plan.DOOR.half - 0.09), 0.02, plan.FRONT + plan.ROOM_SHAPE.wall / 2);
  return leaf;
}

/** The writing on the sign outside. */
function makeChalk() {
  const material = patch(
    new THREE.MeshStandardMaterial({
      map: pictureOf(chalkText()),
      transparent: true,
      roughness: 1,
      depthWrite: false,
    }),
  );
  // the boards lean towards each other
  const front = new THREE.PlaneGeometry(0.6, 0.9).rotateX(-0.21).translate(0.013, 0.877, 0.186);
  const chalk = new THREE.Mesh(mergeGeometries([front, front.clone().rotateY(Math.PI)]), material);
  chalk.name = 'chalk';
  chalk.position.set(plan.SIGN.x, 0, plan.SIGN.z);
  chalk.rotation.y = plan.SIGN.turn;
  chalk.scale.setScalar(plan.SIGN.scale);
  return chalk;
}

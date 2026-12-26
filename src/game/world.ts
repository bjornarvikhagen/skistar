import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { Backdrop } from '../world/backdrop';
import { Forest } from '../world/forest/forest';
import { Props } from '../world/props/props';
import { Terrain } from '../world/terrain';
import { Track, type TrackDef } from '../world/track';

export interface Models {
  trees: GLTF;
  rocks: GLTF;
  skier: GLTF;
}
const pause = () => new Promise((r) => setTimeout(r));

export class World {
  group = new THREE.Group();
  track!: Track;
  terrain!: Terrain;
  forest!: Forest;
  props!: Props;
  back!: Backdrop;
  private view = new THREE.Frustum();
  private projection = new THREE.Matrix4();

  static async make(def: TrackDef, r: THREE.WebGLRenderer, m: Models, step: (p: number) => void) {
    const w = new World();
    w.back = await Backdrop.make(def, r);
    step(0.3);
    await pause();
    w.track = new Track(def);
    w.terrain = new Terrain(w.track);
    step(0.6);
    await pause();
    w.forest = new Forest(w.track, w.terrain, m.trees, w.back.sunDir);
    step(0.8);
    await pause();
    w.props = new Props(w.track, w.terrain, m.rocks, w.back.sunDir);
    w.terrain.commit();
    w.group.add(w.back.group, w.terrain.group, w.forest.group, w.props.group);
    step(0.92);
    return w;
  }
  /** Everything solid near `z`, as upright cylinders. */
  obstacles(z: number, visit: (x: number, z: number, radius: number, top: number) => void) {
    this.forest.around(z, (tree, radius) => visit(tree.x, tree.z, radius, tree.y + tree.height * 0.8));
    for (const thing of this.props.obstacles) {
      if (Math.abs(thing.z - z) < 9) {
        visit(thing.x, thing.z, thing.r * 0.86, thing.top);
      }
    }
  }
  /** Leaves out what the camera can't see, and simplifies what is far away. Call after moving the camera. */
  show(cam: THREE.PerspectiveCamera) {
    cam.updateMatrixWorld();
    this.view.setFromProjectionMatrix(
      this.projection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    this.back.update(this.view);
    this.terrain.update(cam.position);
    this.forest.update(cam.position);
    this.props.rocks.show(this.view, cam.position);
  }

  dispose() {
    this.back.dispose();
    this.terrain.dispose();
    this.forest.dispose();
    this.props.dispose();
    this.group.removeFromParent();
  }
}

import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Terrain } from '../terrain';
import type { Track } from '../track';
import { Balloons } from './balloons';
import { addCabins } from './cabins';
import { addFinishArch } from './finish';
import { Gates } from './flags';
import { addKickers } from './kickers';
import { Lift } from './lift';
import { Rocks } from './rocks';
import { type Obstacle, Site } from './site';

/** Everything on the mountain that isn't snow or trees. To add something, write a builder that takes the `Site`. */
export class Props {
  readonly group: THREE.Group;
  readonly obstacles: Obstacle[];
  readonly gates: Gates;
  readonly rocks: Rocks;
  private lift: Lift;
  private balloons: Balloons;

  constructor(track: Track, terrain: Terrain, rocks: GLTF, toSun: THREE.Vector3) {
    const site = new Site(track, terrain, toSun);
    this.group = site.group;
    this.obstacles = site.obstacles;
    addKickers(site);
    this.gates = new Gates(site);
    this.rocks = new Rocks(site, rocks);
    this.lift = new Lift(site);
    addCabins(site);
    addFinishArch(site);
    this.balloons = new Balloons(site);
  }

  update(dt: number, cam: THREE.Vector3) {
    this.lift.update(dt, cam);
    this.balloons.update(dt);
    this.gates.update(dt);
  }

  dispose() {
    this.group.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (mesh.isMesh && !mesh.isInstancedMesh) {
        mesh.geometry.dispose(); // instanced ones share theirs with the loaded models
      }
    });
  }
}

import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Clearing } from '../forest/forest';
import type { Mountain } from '../mountain';
import { LIFT_BOTTOM, LIFT_TOP, LIFT_X } from '../pistes';
import type { Terrain } from '../terrain';
import { Balloons } from './balloons';
import { addStartsAndFinishes } from './bunting';
import { addFinishArches } from './finish';
import { Gates } from './flags';
import { addKickers } from './kickers';
import { Lift } from './lift';
import { Rocks } from './rocks';
import { addSigns } from './signs';
import { type Obstacle, Site } from './site';
import { addVillage } from './village';

/** Everything on the mountain that isn't snow or trees. To add something, write a builder that takes the `Site`. */
export class Props {
  readonly group: THREE.Group;
  readonly site: Site;
  readonly obstacles: Obstacle[];
  readonly gates: Gates;
  /** where no trees may stand */
  readonly clearings: Clearing[] = [
    { x: LIFT_X, s: LIFT_BOTTOM, radius: 24 },
    { x: LIFT_X, s: LIFT_TOP, radius: 24 },
  ];
  readonly rocks: Rocks;
  readonly lift: Lift;
  private balloons: Balloons;

  constructor(mountain: Mountain, terrain: Terrain, rocks: GLTF) {
    const site = new Site(mountain, terrain);
    this.site = site;
    this.group = site.group;
    this.obstacles = site.obstacles;
    addKickers(site);
    this.gates = new Gates(site);
    this.rocks = new Rocks(site, rocks);
    this.lift = new Lift(site);
    addStartsAndFinishes(site);
    addFinishArches(site);
    addSigns(site);
    addVillage(site);
    this.balloons = new Balloons(site);
  }

  update(dt: number, cam: THREE.Vector3) {
    this.lift.update(dt, cam);
    this.balloons.update(dt);
    this.gates.update(dt, cam);
  }
}

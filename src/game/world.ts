import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clamp, lerp } from '../math';
import type { Heads } from '../people/shapes';
import { Backdrop } from '../world/backdrop';
import { Day } from '../world/day';
import { Forest } from '../world/forest/forest';
import { Lamps } from '../world/lamps';
import { FLOOR_ABOVE_SNOW, Lodge } from '../world/lodge/lodge';
import type { MapLine } from '../world/lodge/pictures';
import { SKIES, type SkyKey, type WeatherKey } from '../world/looks';
import type { Mountain } from '../world/mountain';
import { addPark } from '../world/park';
import { PARTY } from '../world/party/plan';
import { Stage } from '../world/party/stage';
import { LIFT_X, LIMITS, LODGE, PARK, LENGTH as RUN_LENGTH } from '../world/pistes';
import { Props } from '../world/props/props';
import { Terrain } from '../world/terrain';
import { TREE } from '../world/village/square';
import { Village } from '../world/village/village';
import { Weather } from '../world/weather';
import { Birds } from '../world/wild/birds';
import { Groomer } from '../world/wild/groomer';
import { HERDS, Reindeer } from '../world/wild/reindeer';

export interface Models {
  trees: GLTF;
  rocks: GLTF;
  skier: GLTF;
  /** faces for everyone else */
  heads: Heads;
  /** the furniture */
  lodge: GLTF;
}
const pause = () => new Promise((r) => setTimeout(r));

/** The mountain with everything on it, and the sky above. */
export class World {
  readonly group = new THREE.Group();
  readonly terrain: Terrain;
  forest!: Forest;
  props!: Props;
  lodge!: Lodge;
  village!: Village;
  stage!: Stage;
  private reindeer!: Reindeer;
  private birds!: Birds;
  private groomer!: Groomer;
  back!: Backdrop;
  readonly day = new Day();
  readonly weather = new Weather();
  readonly lamps = new Lamps();
  private view = new THREE.Frustum();
  private projection = new THREE.Matrix4();

  private constructor(readonly mountain: Mountain) {
    this.terrain = new Terrain(mountain);
  }

  /** Builds it bit by bit, so that the page can show how far it has come. `step` gets 0 to 1. */
  static async make(
    mountain: Mountain,
    renderer: THREE.WebGLRenderer,
    models: Models,
    step: (done: number) => void,
  ) {
    const world = new World(mountain);
    const { terrain, group } = world;
    for (let row = 0; terrain.addRow(row); row++) {
      if (row % 4 === 3) {
        step((row / Terrain.rows) * 0.6);
        await pause();
      }
    }
    world.props = new Props(mountain, terrain, models.rocks);
    step(0.7);
    await pause();
    world.lodge = world.buildLodge(models.lodge);
    step(0.75);
    await pause();
    world.village = new Village(world.props.site, world.lodge.materials, models.lodge, world.lamps);
    addPark(world.props.site, world.lodge.materials);
    world.reindeer = new Reindeer(world.props.site);
    world.birds = new Birds(world.props.site);
    world.groomer = new Groomer(world.props.site, world.lodge.materials);
    world.stage = new Stage(world.props.site, world.lodge.materials, world.lamps);
    world.forest = new Forest(
      mountain,
      terrain,
      models.trees,
      [
        ...world.props.clearings,
        ...world.village.clearings,
        ...HERDS,
        { x: PARTY.x, s: PARTY.s, radius: 32 },
        { x: LODGE.x, s: LODGE.s, radius: world.lodge.radius + 3 },
      ],
      [TREE],
    );
    step(0.85);
    await pause();
    group.add(terrain.group, world.forest.group, world.props.group, world.lodge.group);
    world.lamps.finish();
    world.back = await Backdrop.make(renderer);
    group.add(world.back.group);
    world.light(true);
    step(1);
    return world;
  }

  private buildLodge(furniture: GLTF) {
    const { x, s, turn } = LODGE;
    const { site } = this.props;
    const lodge = new Lodge(site, furniture, this.mapLines(), site.spot(x, s, FLOOR_ABOVE_SNOW), turn);
    site.shade(x, s, 7, 9);
    return lodge;
  }

  /** The runs, the trails and the lift, for the map on the wall. */
  private mapLines(): MapLine[] {
    const [left, right] = [-215, 300];
    const line = (colour: string, width: number, from: number, to: number, x: (s: number) => number) => ({
      colour,
      width,
      points: Array.from({ length: 41 }, (_, i): [number, number] => {
        const s = lerp(from, to, i / 40);
        return [(right - x(s)) / (right - left), clamp(s / RUN_LENGTH, 0, 1)];
      }),
    });
    return [
      ...this.mountain.links.map((link) =>
        line('#8fb4cc', 5, link.def.from, link.def.to, (s) => link.centre(s)),
      ),
      line(PARK.colour, 6, PARK.from, PARK.to, (s) => this.mountain.park.centre(s)),
      line('#20242b', 3, 0, RUN_LENGTH, () => LIFT_X),
      ...this.mountain.pistes.map((piste) =>
        line(piste.def.colour, 9, 0, RUN_LENGTH, (s) => piste.centre(s)),
      ),
    ];
  }

  /** The time of day, by name. */
  get sky(): SkyKey {
    return this.day.key;
  }
  /** Turns the clock to another time of day. */
  setSky(sky: SkyKey) {
    this.day.set(SKIES.find(({ key }) => key === sky)!.hour);
    this.light(true);
  }
  setWeather(weather: WeatherKey) {
    this.weather.set(weather, true);
    this.light(true);
  }

  /** Time goes by: the sun moves on, and clouds come and go. */
  pass(dt: number, preview?: Day) {
    this.day.update(dt);
    this.weather.update(dt);
    this.light(false, preview);
  }
  /** Everything that lives and drives up here. `person` is someone to be shy of. */
  move(dt: number, cam: THREE.Vector3, person: THREE.Vector3) {
    this.props.update(dt, cam);
    this.reindeer.update(dt, cam, person);
    this.birds.update();
    this.groomer.update(dt, cam);
  }
  private light(now = false, day = this.day) {
    this.back.light(day, this.weather);
    this.terrain.followSun(this.back.sunDir, now);
  }

  /** Everything solid near a place, as upright cylinders. */
  obstacles(x: number, z: number, visit: (x: number, z: number, radius: number, top: number) => void) {
    this.forest.around(x, z, (tree, radius) => visit(tree.x, tree.z, radius, tree.y + tree.height * 0.8));
    for (const thing of this.props.obstacles) {
      if (Math.abs(thing.z - z) < 9 && Math.abs(thing.x - x) < 9) {
        visit(thing.x, thing.z, thing.r * 0.86, thing.top);
      }
    }
  }

  /** Where the feet of someone walking are: the snow, or a floor. */
  floor(x: number, z: number) {
    return this.boards(x, z) ?? this.mountain.height(x, -z);
  }
  /** Height of the boards someone stands on, in the lodge or a cabin, or null on the snow. */
  boards(x: number, z: number) {
    return this.lodge.floorAt(x, z) ?? this.village.cabins.floorAt(x, z);
  }

  /** What someone on foot needs to know. */
  readonly walking = {
    height: (x: number, z: number) => this.floor(x, z),
    push: (p: THREE.Vector3, radius: number) => this.push(p, radius),
    /** 0 to 1: how far they sink in */
    deep: (x: number, z: number) => clamp(this.deep(x, z) / 3, 0, 1),
  };

  deep(x: number, z: number) {
    return this.boards(x, z) === null ? this.mountain.deep(x, -z) : 0;
  }
  isIndoors(p: THREE.Vector3) {
    return this.lodge.isInside(p) || this.village.cabins.isInside(p);
  }
  /** 0 outside, 1 well inside, smooth through the door. Good for exposure and sound. */
  howFarIn(p: THREE.Vector3) {
    return Math.max(this.lodge.howFarIn(p), this.village.cabins.howFarIn(p));
  }
  /** Keeps skis, and people who fall, out of every house. Returns false if `p` was outside. */
  keepOut(p: THREE.Vector3, radius: number) {
    return (
      this.stage.keepOut(p, radius) || this.lodge.keepOut(p, radius) || this.village.cabins.keepOut(p, radius)
    );
  }
  /** How far a camera sees from one point towards another before a wall, 0 to 1. */
  sightLine(from: THREE.Vector3, to: THREE.Vector3) {
    return Math.min(
      this.lodge.sightLine(from, to),
      this.stage.sightLine(from, to),
      this.village.cabins.sightLine(from, to),
    );
  }

  /** Moves someone on foot out of trees, towers and walls, and keeps them on the mountain. */
  push(p: THREE.Vector3, radius: number, onSkis = false) {
    if (onSkis) {
      this.keepOut(p, radius);
    } else {
      this.lodge.push(p, radius);
      this.village.cabins.push(p, radius);
    }
    this.obstacles(p.x, p.z, (x, z, r, top) => {
      const [dx, dz] = [p.x - x, p.z - z];
      const away = Math.hypot(dx, dz);
      if (away < r + radius && p.y < top) {
        const out = (r + radius) / Math.max(away, 0.01);
        p.x = x + dx * out;
        p.z = z + dz * out;
      }
    });
    this.stage.keepOut(p, radius);
    p.x -= this.mountain.beside(p.x, -p.z);
    p.z = -clamp(-p.z, LIMITS.top, LIMITS.bottom);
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
}

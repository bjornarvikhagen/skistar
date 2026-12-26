import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, U } from '../../gfx';
import { lerp, smooth } from '../../math';
import type { Mountain } from '../mountain';
import { LIFT_BOTTOM, LIFT_TOP, LIFT_X } from '../pistes';
import { plain } from './merge';
import type { Site } from './site';

const TOWER_HEIGHT = 11.5;
const TOWER_SPACING = 92;
/** from the middle of a tower to each cable, and the radius of the big wheels */
const HALF_WIDTH = 2.6;
/** height of the cable above the snow in the stations, so that the seats are easy to sit on */
const STATION_HEIGHT = 3.42;
/** metres per second on the way, and in the stations where people get on and off */
const FAST = 6;
const SLOW = 1.3;
/** seconds between chairs, about */
const INTERVAL = 5.5;
/** the path of the cable is worked out for every so many seconds */
const TICK = 0.2;
const VISIBLE_DISTANCE = 620;
/** and closer than this they are drawn in full */
const CLOSE = 38;

/** From the cable down to the top of the seat. */
export const SEAT_BELOW = 2.8;
/** Where people sit on a chair, in metres from its middle. */
export const SEATS = [-0.87, -0.29, 0.29, 0.87];

export interface ChairPlace {
  /** where the chair hangs on the cable */
  at: THREE.Vector3;
  /** the way it travels, as in `Skier`: 0 is straight down the mountain */
  yaw: number;
  /** how it swings, in radians */
  swing: number;
}

/** The chairlift: up on one side, round the wheel at the top, and down on the other. */
export class Lift {
  /** where a rider stands to get on, and where they get off */
  readonly boarding: THREE.Vector3;
  readonly leaving: THREE.Vector3;
  readonly count: number;
  /** seconds for the whole ride up */
  readonly rideTime: number;
  /** x, y, z and direction for every `TICK` of one round trip */
  private path: Float32Array;
  private roundTrip: number;
  private boardAt = 0;
  private leaveAt = 0;
  private clock = 0;
  /** all chairs at once, one mesh for each material: close by, and further off */
  private close: THREE.InstancedMesh[];
  private far: THREE.InstancedMesh[];
  /** used to work out where one chair goes */
  private chair = new THREE.Object3D();
  private place: ChairPlace = { at: new THREE.Vector3(), yaw: 0, swing: 0 };

  constructor(site: Site) {
    const cable = hangCable(site);
    const { path, seconds } = timetable(cable);
    this.path = path;
    this.roundTrip = seconds;
    this.boardAt = this.timeAt(LIFT_BOTTOM - 3);
    this.leaveAt = this.timeAt(LIFT_TOP + 5);
    this.rideTime = this.leaveAt - this.boardAt;
    const x = LIFT_X + HALF_WIDTH;
    this.boarding = site.spot(x, LIFT_BOTTOM - 3);
    this.leaving = site.spot(x, LIFT_TOP + 5);

    for (const side of [-1, 1]) {
      const points = [];
      for (let s = LIFT_TOP; s <= LIFT_BOTTOM; s += 5) {
        points.push(new THREE.Vector3(LIFT_X + side * HALF_WIDTH, cable(s), -s));
      }
      const line = new THREE.CatmullRomCurve3(points);
      site.group.add(new THREE.Mesh(new THREE.TubeGeometry(line, points.length * 2, 0.024, 5), site.steel)); // too thin for shadows
    }
    addStation(site, LIFT_BOTTOM, 1);
    addStation(site, LIFT_TOP, -1);

    this.count = Math.round(seconds / INTERVAL);
    const red = patch(new THREE.MeshStandardMaterial({ color: '#d9432c', roughness: 0.55 }));
    const chairs = (far: boolean) => {
      const { frame, pads } = chairShapes(far);
      const meshes = [
        new THREE.InstancedMesh(frame, site.steel, this.count),
        new THREE.InstancedMesh(pads, red, this.count),
      ];
      for (const mesh of meshes) {
        mesh.frustumCulled = false; // they are spread along the whole mountain
        site.add(mesh);
      }
      return meshes;
    };
    this.close = chairs(false);
    this.far = chairs(true);
  }

  /** The time on the way up at which a chair passes a place. */
  private timeAt(s: number) {
    let i = 0;
    while (-this.path[i * 4 + 2] > s) {
      i++;
    }
    return i * TICK;
  }
  private timeOf(chair: number) {
    return (this.clock + (chair * this.roundTrip) / this.count) % this.roundTrip;
  }

  /** Where a chair is now. */
  where(chair: number, out: ChairPlace) {
    const f = this.timeOf(chair) / TICK;
    const i = Math.floor(f) * 4;
    const j = (i + 4) % this.path.length;
    const t = f - Math.floor(f);
    const { path } = this;
    out.at.set(
      lerp(path[i], path[j], t),
      lerp(path[i + 1], path[j + 1], t),
      lerp(path[i + 2], path[j + 2], t),
    );
    const turn = Math.atan2(Math.sin(path[j + 3] - path[i + 3]), Math.cos(path[j + 3] - path[i + 3]));
    out.yaw = path[i + 3] + turn * t;
    const fromStation = Math.min(-out.at.z - LIFT_TOP, LIFT_BOTTOM + out.at.z);
    out.swing = Math.sin(U.uTime.value * 0.9 + chair * 1.7) * 0.03 * smooth(10, 50, fromStation);
    return out;
  }

  /** How fast a chair goes, and which way, in metres per second. */
  speed(chair: number, out: THREE.Vector3) {
    const { path } = this;
    const i = Math.floor(this.timeOf(chair) / TICK) * 4;
    const j = (i + 4) % path.length;
    return out
      .set(path[j] - path[i], path[j + 1] - path[i + 1], path[j + 2] - path[i + 2])
      .divideScalar(TICK);
  }

  /** The chair that comes to the boarding place next. */
  nextChair() {
    let next = 0;
    let least = Infinity;
    for (let chair = 0; chair < this.count; chair++) {
      const left = this.untilBoarding(chair);
      if (left < least) {
        least = left;
        next = chair;
      }
    }
    return next;
  }
  /** seconds until a chair can be sat on */
  untilBoarding(chair: number) {
    return (this.boardAt - this.timeOf(chair) + this.roundTrip) % this.roundTrip;
  }
  /** seconds until a chair on its way up arrives */
  untilLeaving(chair: number) {
    return this.leaveAt - this.timeOf(chair);
  }
  /** Moves the whole lift on. */
  skip(seconds: number) {
    this.clock = (this.clock + seconds + this.roundTrip) % this.roundTrip;
  }

  update(dt: number, cam: THREE.Vector3) {
    this.skip(dt);
    const { chair, place } = this;
    for (const mesh of [...this.close, ...this.far]) {
      mesh.count = 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < this.count; i++) {
      this.where(i, place);
      const away = Math.abs(place.at.z - cam.z);
      if (away >= VISIBLE_DISTANCE) {
        continue;
      }
      chair.position.copy(place.at);
      chair.rotation.set(place.swing, -place.yaw, 0, 'YXZ');
      chair.updateMatrix();
      for (const mesh of away < CLOSE ? this.close : this.far) {
        mesh.setMatrixAt(mesh.count++, chair.matrix);
      }
    }
  }
}

/** Places the towers and returns the height of the cable, sagging a little between them. */
function hangCable(site: Site) {
  const { mountain } = site;
  const stationTop = (s: number) => mountain.ground(LIFT_X, s) + STATION_HEIGHT;
  const supports: { s: number; y: number }[] = [
    { s: LIFT_TOP, y: stationTop(LIFT_TOP + 5) },
    { s: LIFT_TOP + 11, y: stationTop(LIFT_TOP + 5) },
  ];
  for (let s = LIFT_TOP + 48; s < LIFT_BOTTOM - 40; s += TOWER_SPACING) {
    supports.push({ s, y: addTower(site, clearOfTrails(mountain, s)) });
    supports[supports.length - 1].s = clearOfTrails(mountain, s);
  }
  supports.push(
    { s: LIFT_BOTTOM - 11, y: stationTop(LIFT_BOTTOM - 4) },
    { s: LIFT_BOTTOM, y: stationTop(LIFT_BOTTOM - 4) },
  );
  return (s: number) => {
    let i = 0;
    while (i < supports.length - 2 && supports[i + 1].s < s) {
      i++;
    }
    const [a, b] = [supports[i], supports[i + 1]];
    const span = b.s - a.s;
    const k = (s - a.s) / span;
    return lerp(a.y, b.y, k) - 4.6 * (span / TOWER_SPACING) ** 2 * k * (1 - k);
  };
}

/** Towers don't stand on groomed snow, so move this one along if a trail goes there. */
function clearOfTrails(mountain: Mountain, s: number) {
  let at = s;
  while (mountain.edgeAt(LIFT_X, at) < 3 && at < s + 40 && s > 60) {
    at += 2;
  }
  return at;
}

function addTower(site: Site, s: number) {
  const mast = new THREE.CylinderGeometry(0.24, 0.42, TOWER_HEIGHT + 2, 16).translate(
    0,
    TOWER_HEIGHT / 2 - 1,
    0,
  );
  const arm = new RoundedBoxGeometry(5.6, 0.32, 0.4, 2, 0.06).translate(0, TOWER_HEIGHT - 0.1, 0);
  const wheels = [-1, 1].map((side) =>
    new RoundedBoxGeometry(0.16, 0.3, 2.6, 2, 0.05).translate(side * HALF_WIDTH, TOWER_HEIGHT + 0.2, 0),
  );
  const tower = new THREE.Mesh(mergeGeometries([mast, arm, ...wheels].map(plain)), site.steel);
  tower.position.copy(site.spot(LIFT_X, s));
  site.add(tower);
  site.shade(LIFT_X, s, TOWER_HEIGHT, 0.5);
  const top = tower.position.y + TOWER_HEIGHT;
  site.obstacles.push({ x: LIFT_X, z: -s, r: 0.42, top, hitBy: 'Met a lift tower' });
  return top + 0.4;
}

/** A station at one end: the big wheel under a roof on two legs. `out` is 1 if the mountain is behind it. */
function addStation(site: Site, s: number, out: 1 | -1) {
  const foot = s - out * 4;
  const ground = site.mountain.ground(LIFT_X, foot);
  const at = (shape: THREE.BufferGeometry, x: number, y: number, along: number) =>
    plain(shape).translate(x, y, out * along);
  const steel = mergeGeometries([
    at(
      new THREE.CylinderGeometry(HALF_WIDTH - 0.06, HALF_WIDTH - 0.06, 0.1, 48),
      0,
      STATION_HEIGHT + 0.02,
      4,
    ),
    at(new THREE.TorusGeometry(HALF_WIDTH - 0.04, 0.09, 8, 48).rotateX(Math.PI / 2), 0, STATION_HEIGHT, 4),
    at(new THREE.CylinderGeometry(0.42, 0.5, 5.6, 20), 0, 1.6, 1.4),
    at(new THREE.CylinderGeometry(0.42, 0.5, 5.6, 20), 0, 1.6, -4.2),
    at(new RoundedBoxGeometry(0.18, 0.24, 9, 2, 0.05), HALF_WIDTH, STATION_HEIGHT + 0.26, -1.5),
    at(new RoundedBoxGeometry(0.18, 0.24, 9, 2, 0.05), -HALF_WIDTH, STATION_HEIGHT + 0.26, -1.5),
  ]);
  const paint = patch(new THREE.MeshStandardMaterial({ color: '#d9432c', roughness: 0.4 }));
  const glass = patch(new THREE.MeshStandardMaterial({ color: '#1c2a34', roughness: 0.12, metalness: 0.4 }));
  const roof = new THREE.Mesh(new RoundedBoxGeometry(5.7, 1.25, 13.4, 6, 0.55), paint);
  roof.position.set(0, STATION_HEIGHT + 1.15, out * 0.2);
  const band = new THREE.Mesh(new RoundedBoxGeometry(5.76, 0.42, 12.2, 4, 0.2), glass);
  band.position.set(0, STATION_HEIGHT + 1.2, out * 0.2);
  const snow = new THREE.Mesh(new RoundedBoxGeometry(5.3, 0.4, 12.8, 5, 0.2), site.settledSnow);
  snow.position.set(0, STATION_HEIGHT + 1.8, out * 0.2);
  const station = new THREE.Group().add(new THREE.Mesh(steel, site.steel), roof, band, snow);
  station.position.set(LIFT_X, ground, -foot);
  station.scale.z = -1; // written with +z down the mountain
  site.add(station);
  site.shade(LIFT_X, foot, 5, 3);
  for (const along of [1.4, -4.2]) {
    const z = -(foot + out * along);
    site.obstacles.push({ x: LIFT_X, z, r: 0.7, top: ground + 6, hitBy: 'Met the lift' });
  }
}

/** Where a chair is at every moment of a round trip, slow through the stations. */
function timetable(cable: (s: number) => number) {
  const path: number[] = [];
  const add = (x: number, s: number, yaw: number) => path.push(x, cable(s), -s, yaw);
  const speedAt = (s: number) => lerp(SLOW, FAST, smooth(9, 44, Math.min(s - LIFT_TOP, LIFT_BOTTOM - s)));
  /** along the cable, which is longer than the way across the map */
  const step = (s: number) => (speedAt(s) * TICK) / Math.hypot(1, cable(s + 0.5) - cable(s - 0.5));
  const round = (Math.PI * HALF_WIDTH) / (SLOW * TICK);

  for (let s = LIFT_BOTTOM; s > LIFT_TOP; s -= step(s)) {
    add(LIFT_X + HALF_WIDTH, s, Math.PI);
  }
  // round the wheels the path leaves the line of the cable, but not its height
  const wheel = (s: number, from: number, out: number) => {
    const y = cable(s);
    for (let i = 0; i < round; i++) {
      const angle = (i / round) * Math.PI;
      const x = LIFT_X + out * HALF_WIDTH * Math.cos(angle);
      path.push(x, y, -(s - out * HALF_WIDTH * Math.sin(angle)), from + angle);
    }
  };
  wheel(LIFT_TOP, Math.PI, 1);
  for (let s = LIFT_TOP; s < LIFT_BOTTOM; s += step(s)) {
    add(LIFT_X - HALF_WIDTH, s, 0);
  }
  wheel(LIFT_BOTTOM, 0, -1);
  return { path: new Float32Array(path), seconds: (path.length / 4) * TICK };
}

/** One chair for four, hanging from the origin and facing -z. `far` chairs have the same outline from a twentieth of the triangles. */
function chairShapes(far: boolean) {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const tube = (radius: number, ...points: THREE.Vector3[]) =>
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points, false, 'centripetal'),
      far ? points.length : points.length * 8,
      radius,
      far ? 3 : 8,
    );
  const cushion = (width: number, height: number, depth: number, segments: number, radius: number) =>
    far
      ? new THREE.BoxGeometry(width, height, depth)
      : new RoundedBoxGeometry(width, height, depth, segments, radius);
  const both = (make: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(make);
  const frame = [
    cushion(0.16, 0.22, 0.5, 2, 0.05).translate(0, -0.05, 0), // grip on the cable
    tube(0.036, v(0, -0.1, 0), v(0, -0.6, 0.1), v(0, -1.2, 0.22), v(0, -1.5, 0.24)),
    tube(
      0.03,
      v(-1.22, -1.75, 0.24),
      v(-1.1, -1.5, 0.24),
      v(0, -1.48, 0.24),
      v(1.1, -1.5, 0.24),
      v(1.22, -1.75, 0.24),
    ),
    ...both((side) => [
      tube(
        0.028,
        v(side * 1.22, -1.75, 0.24),
        v(side * 1.22, -2.4, 0.26),
        v(side * 1.22, -2.82, 0.22),
        v(side * 1.2, -2.9, -0.3),
      ),
      // the bar in front, with somewhere to rest the feet
      tube(0.02, v(side * 1.2, -2.3, 0.24), v(side * 1.18, -2.32, -0.2), v(side * 1.05, -2.42, -0.5)),
      tube(0.016, v(side * 0.29, -2.42, -0.5), v(side * 0.29, -2.9, -0.58), v(side * 0.29, -3.3, -0.62)),
      tube(0.018, v(side * 0.29 - 0.24, -3.3, -0.62), v(side * 0.29 + 0.24, -3.3, -0.62)),
    ]),
    tube(0.02, v(-1.05, -2.42, -0.5), v(1.05, -2.42, -0.5)),
    tube(0.024, v(-1.2, -2.9, -0.1), v(1.2, -2.9, -0.1)),
    tube(0.024, v(-1.22, -2.35, 0.27), v(1.22, -2.35, 0.27)),
  ];
  const pads = SEATS.flatMap((x) => [
    cushion(0.55, 0.09, 0.5, 4, 0.04).rotateX(0.07).translate(x, -2.84, -0.05),
    cushion(0.55, 0.52, 0.07, 4, 0.035).rotateX(0.16).translate(x, -2.48, 0.26),
  ]);
  return { frame: mergeGeometries(frame.map(plain)), pads: mergeGeometries(pads.map(plain)) };
}

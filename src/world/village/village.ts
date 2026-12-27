import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch } from '../../gfx';
import type { Lamps } from '../lamps';
import type { LodgeMaterials } from '../lodge/materials';
import { Parts } from '../lodge/parts';
import { LENGTH, PARK } from '../pistes';
import type { Site } from '../props/site';
import { Builder, WARM } from './builder';
import { Cabin, Cabins } from './cabins';
import { addCabin } from './houses';
import { addParking, PARKING_LIGHTS } from './parking';
import { type CabinPlan, STEPS } from './plan';
import { makeFlames, makeSmoke } from './smoke';
import { addFire, addSnowman, addTree } from './square';
import { addSigns, addStreets, type Stall } from './street-things';
import { FIRE } from './streets';

const PLACES_WITHOUT_TREES = 11;

/** Everything where people live: the village, the huts on the mountain, and the lamps along the runs. */
export class Village extends Builder {
  readonly cabins = new Cabins();
  /** where people sell something, for the crowd and the player */
  readonly stalls: Stall[] = [];

  constructor(
    site: Site,
    materials: LodgeMaterials,
    private things: GLTF,
    lamps: Lamps,
  ) {
    super(site, materials, lamps);
    const { cabins } = site.mountain;
    for (const plan of cabins.filter(({ kind }) => kind !== 'hut')) {
      this.build(plan);
    }
    addTree(this);
    addSnowman(this, -31.5, LENGTH + 92.5);
    addFire(this, FIRE.x, LENGTH + FIRE.m);
    this.stalls.push(...addStreets(this, things));
    addSigns(this);
    this.finish();
    addParking(this);
    this.finish();
    for (const plan of cabins.filter(({ kind }) => kind === 'hut')) {
      this.build(plan);
      // a fire in front
      const [ahead, right] = [plan.outer.z + 5, 2.6];
      const { x, z } = plan.out({ x: plan.door + right, y: 0, z: -ahead });
      addFire(this, x, -z);
      this.clearings.push({ x, s: -z, radius: 8 });
      this.finish();
    }
    this.addFloodlights();
    site.group.add(makeSmoke(this.smoke), makeFlames(this.fires), this.cabins.group);
  }

  private build(plan: CabinPlan) {
    const { site, lamps } = this;
    const { x, s, turn, y, ground, outer } = plan;
    this.moveTo(x, s, turn, y - ground);
    const room = new Parts();
    room.origin.copy(this.parts.origin);
    this.smoke.push(addCabin(this.parts, room, plan));
    this.cabins.add(new Cabin(plan, room, this.materials, this.things));
    site.shade(x, s, 5, plan.width * 0.5);
    this.clearings.push({ x, s, radius: PLACES_WITHOUT_TREES });
    // light falls out of the windows and the lantern onto the snow
    const step = plan.out({ x: plan.door, y: 0, z: -outer.z - STEPS.landing - 1.6 });
    lamps.add(step.x, -step.z, 8, WARM, plan.awning ? 3.2 : 1.9);
    lamps.add(x, s, 9, WARM, 0.7);
  }

  // --- lights ---

  /** Tall lamps along the runs, so that they can be skied at night. */
  private addFloodlights() {
    const { site, lamps } = this;
    const places: { x: number; s: number; way: number }[] = [];
    const { pistes, park } = site.mountain;
    const strips = [
      ...pistes.map((strip) => ({ strip, from: 46, to: LENGTH - 30, step: 62 })),
      { strip: park, from: PARK.from + 70, to: PARK.to - 60, step: 38 },
    ];
    for (const [i, { strip: piste, from, to, step }] of strips.entries()) {
      let side = i % 2 ? 1 : -1;
      for (let s = from; s < to; s += step) {
        side = -side;
        // somewhere at the edge that isn't on another run
        const x = piste.centre(s) + side * (piste.half(s) + 2.4);
        lamps.add(x - side * 9, s + 4, 29, '#ffe3bd', 1.75);
        if (site.mountain.edgeAt(x, s) > 1.2) {
          places.push({ x, s, way: side });
        }
      }
    }
    for (const { x, s, way } of PARKING_LIGHTS) {
      lamps.add(x - way * 5, s, 24, '#ffe3bd', 1.5);
      places.push({ x, s, way });
    }
    const pole = new THREE.CylinderGeometry(0.075, 0.12, 9, 8).translate(0, 4.2, 0);
    const head = new THREE.BoxGeometry(0.9, 0.12, 0.42).translate(-0.6, 8.65, 0);
    const bulb = new THREE.BoxGeometry(0.8, 0.03, 0.34).translate(-0.6, 8.57, 0);
    const poles = new THREE.InstancedMesh(pole, site.steel, places.length);
    const heads = new THREE.InstancedMesh(head, site.steel, places.length);
    const bulbs = new THREE.InstancedMesh(bulb, nightGlow(), places.length);
    places.forEach(({ x, s, way }, i) => {
      const at = new THREE.Matrix4().makeRotationY(way > 0 ? 0 : Math.PI).setPosition(site.spot(x, s));
      for (const mesh of [poles, heads, bulbs]) {
        mesh.setMatrixAt(i, at);
      }
      site.obstacles.push({ x, z: -s, r: 0.3, top: Infinity, hitBy: 'Met a floodlight' });
    });
    for (const mesh of [poles, heads, bulbs]) {
      mesh.frustumCulled = false;
      site.group.add(mesh);
    }
    poles.castShadow = true;
  }
}

/** Shines at night only. */
function nightGlow() {
  return patch(new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.4 }), {
    frag: { '#include <emissivemap_fragment>': 'totalEmissiveRadiance+=vec3(1.,.88,.68)*7.*uNight;' },
  });
}

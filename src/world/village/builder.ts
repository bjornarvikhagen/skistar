import * as THREE from 'three';
import type { Lamps } from '../lamps';
import type { LodgeMaterials } from '../lodge/materials';
import { Parts, rod } from '../lodge/parts';
import type { Site } from '../props/site';

/** The light of lanterns and windows. */
export const WARM = '#ffae5c';

/** A place that has to stay open, such as the ground around a house. */
interface Clearing {
  x: number;
  s: number;
  radius: number;
}

/** Collects what is built in the village, in as few meshes as possible. */
export class Builder {
  readonly clearings: Clearing[] = [];
  /** where fires burn */
  readonly fires: THREE.Vector3[] = [];
  /** where smoke rises */
  protected smoke: THREE.Vector3[] = [];
  parts = new Parts();

  constructor(
    readonly site: Site,
    protected materials: LodgeMaterials,
    readonly lamps: Lamps,
  ) {}

  /** The next shapes are measured from here. */
  moveTo(x: number, s: number, turn: number, above = 0) {
    this.parts.origin.makeRotationY(turn).setPosition(x, this.site.mountain.ground(x, s) + above, -s);
  }

  /** One mesh for every material, for all that was added since the last time. */
  protected finish() {
    this.site.group.add(this.parts.build(this.materials, ['glow', 'rooms', 'ice']));
    this.parts = new Parts();
  }

  burn(at: THREE.Vector3) {
    this.fires.push(at);
    this.smoke.push(at.clone().setY(at.y + 0.9));
  }

  /** A string of light bulbs between two points in the world. */
  bulbs(from: THREE.Vector3, to: THREE.Vector3, sag: number) {
    const { parts } = this;
    parts.origin.identity();
    const middle = from.clone().lerp(to, 0.5);
    middle.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(from, middle, to);
    const pieces = 10;
    for (let i = 0; i < pieces; i++) {
      parts.add('paint', rod(curve.getPoint(i / pieces), curve.getPoint((i + 1) / pieces), 0.011, 4), {
        tint: '#17181b',
      });
    }
    const count = Math.round(from.distanceTo(to) / 0.75);
    for (let i = 1; i < count; i++) {
      const { x, y, z } = curve.getPoint(i / count);
      parts.add('glow', new THREE.IcosahedronGeometry(0.052, 1), {
        at: [x, y - 0.07, z],
        tint: '#ffc36e',
        strength: 2.6,
      });
    }
  }
}

import { snowBank } from '../lodge/building';
import { about } from '../lodge/parts';
import { LENGTH, ROAD } from '../pistes';
import type { Builder } from './builder';
import { addBus, addParked } from './cars';
import { BUS, CARS, PARKING, type Parked } from './streets';

const { left, right, from, to } = PARKING;
/** Tall lamps at the edges; `way` is the side they don't shine to. */
export const PARKING_LIGHTS = [
  { x: right + 1.3, s: LENGTH + from + 6, way: 1 },
  { x: right + 1.3, s: LENGTH + to - 5, way: 1 },
  { x: left - 1.2, s: LENGTH + to - 6, way: -1 },
];

/** The parked cars, the bus, and the snow that was ploughed to the sides. */
export function addParking(build: Builder) {
  const { parts, site } = build;
  const park = ({ x, s, yaw }: Parked, length: number, wide: number, hitBy: string) => {
    build.moveTo(x, s, -yaw);
    const { y } = site.spot(x, s);
    // a row of upright posts as wide as the car
    const count = Math.ceil(length / wide / 1.6);
    for (let i = 0; i < count; i++) {
      const along = ((i + 0.5) / count - 0.5) * (length - wide) * 1.25;
      const at = { x: x + Math.sin(yaw) * along, z: -s - Math.cos(yaw) * along };
      site.obstacles.push({ ...at, r: wide / 2 + 0.05, top: y + 1.6, hitBy });
    }
    site.shade(x, s, 1.6, wide * 0.8);
  };
  for (const car of CARS) {
    park(car, 4.6, 1.9, 'That will need a polish');
    addParked(parts);
  }
  park(BUS, 10.8, 2.5, 'Missed the bus. Not quite');
  addBus(parts);
  addBanks(build);
}

function addBanks(build: Builder) {
  const { parts, site } = build;
  /** A ridge from one point to another, in pieces that follow the ground. */
  const bank = (x0: number, m0: number, x1: number, m1: number, high = 0.75) => {
    const length = Math.hypot(x1 - x0, m1 - m0);
    const pieces = Math.max(1, Math.round(length / 7));
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces;
      const [x, s] = [x0 + (x1 - x0) * t + about(0, 0.25), LENGTH + m0 + (m1 - m0) * t + about(0, 0.25)];
      build.moveTo(x, s, Math.atan2(m1 - m0, x1 - x0), -0.05);
      parts.add('settledSnow', snowBank(length / pieces + 2.4, about(1.15, 0.25), about(high, 0.2)));
      for (const off of [-0.33, 0, 0.33]) {
        const [ox, os] = [x + ((x1 - x0) * off) / pieces, s + ((m1 - m0) * off) / pieces];
        site.obstacles.push({
          x: ox,
          z: -os,
          r: 0.75,
          top: site.spot(ox, os).y + 0.4,
          hitBy: 'Into the snow bank',
        });
      }
    }
  };
  const [road, up] = ROAD.map((area) => ({ ...area, from: area.from - LENGTH, to: area.to - LENGTH }));
  bank(left + 7, from - 0.9, right + 1, from - 0.9);
  bank(right + 1, from - 0.5, right + 1, road.from - 1.2);
  bank(right + 1, road.to + 1.2, right + 1, to + 0.6);
  bank(right + 1, to + 0.9, left - 1, to + 0.9);
  bank(left - 1, to + 0.5, left - 1, 134.5);
  bank(right + 2.5, road.from - 0.9, up.left - 1, road.from - 0.9, 0.55);
  bank(right + 2.5, road.to + 0.9, up.right, road.to + 0.9, 0.55);
  bank(up.left - 0.9, road.from - 2, up.left - 0.9, up.from + 6, 0.55);
  bank(up.right + 0.9, road.to, up.right + 0.9, up.from + 6, 0.55);
}

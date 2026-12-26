import { rng } from '../noise';
import { BALCONY, DECK, PARTY, WINGS } from './plan';

interface Spot {
  x: number;
  z: number;
  height: number;
  yaw: number;
}

/** Positions on the three raised decks, in the same coordinates as the DJ booth. */
export function gallery() {
  const random = rng(416);
  const guests: Spot[] = [];
  // Fill the available space in a different order on each row, leaving gaps for friends.
  function choose(spots: Spot[], count: number) {
    for (let i = 0; i < count; i++) {
      const index = Math.floor(random() * spots.length);
      guests.push(spots.splice(index, 1)[0]);
    }
  }

  for (const [row, count] of [33, 21, 10].entries()) {
    const spots: Spot[] = [];
    for (let i = 0; i < 33; i++) {
      const x = -20.55 + i * 1.09 + (random() - 0.5) * 0.16;
      const z = 0.32 + row * 1.12 + (random() - 0.5) * 0.2;
      const yaw = -PARTY.turn - Math.atan2(x, 13) + (random() - 0.5) * (row ? 2.6 : 0.85);
      spots.push({ x, z, yaw, height: BALCONY });
    }
    choose(spots, count);
  }

  for (const { left, right, front, parasols } of WINGS) {
    const spots: Spot[] = [];
    const columns = Math.floor((right - left) / 1.1);
    for (let u = 0; u < columns; u++) {
      for (let v = 0; v < 8; v++) {
        const x = left + (right - left) * ((u + 0.5) / columns) + (random() - 0.5) * 0.12;
        const z = front + 0.76 + v * 1.1 + (random() - 0.5) * 0.16;
        if (parasols.some(([px, pz]) => Math.hypot(x - px, z - pz) < 0.56)) {
          continue;
        }
        const yaw = -PARTY.turn - Math.atan2(x, z) + (random() - 0.5) * 1.15;
        spots.push({ x, z, yaw, height: DECK });
      }
    }
    choose(spots, left < 0 ? 40 : 20);
  }
  return guests;
}

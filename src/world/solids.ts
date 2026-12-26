export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Something you can't walk through: an upright box. */
export interface Solid {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}
export const box = (x: number, z: number, halfX: number, halfZ: number, y0: number, y1: number): Solid => ({
  x0: x - halfX,
  x1: x + halfX,
  z0: z - halfZ,
  z1: z + halfZ,
  y0,
  y1,
});

/** How tall a walker is, and how high they step without noticing. */
const WALKER = { height: 1.8, step: 0.25 };

/** Moves a walker or skier out of the boxes and reports whether they were inside. */
export function leave(solids: Solid[], p: Point, radius: number) {
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (const { x0, x1, z0, z1, y0, y1 } of solids) {
      if (p.y + WALKER.step >= y1 || p.y + WALKER.height <= y0) {
        continue;
      }
      const dx = p.x - Math.max(x0, Math.min(x1, p.x));
      const dz = p.z - Math.max(z0, Math.min(z1, p.z));
      const away = Math.hypot(dx, dz);
      if (away >= radius - 1e-6) {
        continue;
      }
      moved = true;
      if (away > 1e-6) {
        p.x += (dx / away) * (radius - away);
        p.z += (dz / away) * (radius - away);
        continue;
      }
      // the middle is inside: leave by the nearest side
      const out = [p.x - x0, x1 - p.x, p.z - z0, z1 - p.z];
      const side = out.indexOf(Math.min(...out));
      p.x += [-(out[0] + radius), out[1] + radius, 0, 0][side];
      p.z += [0, 0, -(out[2] + radius), out[3] + radius][side];
    }
    if (!moved) {
      return round > 0;
    }
  }
  return true;
}

/** How much of the way from one point to another is free of walls, 0 to 1. */
export function sightPast(walls: Solid[], from: Point, to: Point, space = 0.22): number {
  let free = 1;
  const a = [from.x, from.y, from.z];
  const d = [to.x - a[0], to.y - a[1], to.z - a[2]];
  for (const { x0, x1, z0, z1, y0, y1 } of walls) {
    const low = [x0 - space, y0 - space, z0 - space];
    const high = [x1 + space, y1 + space, z1 + space];
    let enter = 0;
    let leave = free;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (a[i] < low[i] || a[i] > high[i]) {
          leave = -1;
        }
        continue;
      }
      const [t0, t1] = [(low[i] - a[i]) / d[i], (high[i] - a[i]) / d[i]];
      enter = Math.max(enter, Math.min(t0, t1));
      leave = Math.min(leave, Math.max(t0, t1));
    }
    // someone who leans on the wall may still look away from it
    if (enter <= leave && enter > 0) {
      free = enter;
    }
  }
  return free;
}

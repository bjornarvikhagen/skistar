import type { Mountain } from '../world/mountain';
import { LENGTH, LIFT_BOTTOM, LIFT_TOP, LIFT_X, PARK } from '../world/pistes';

/** The part of the mountain on the map, in metres. */
const AREA = { left: -215, right: 300, top: -60, bottom: LENGTH + 150 };
const STEP = 25;

/** Lines for an SVG of the mountain, the way it looks from the village: the summit at the top. */
export interface PisteMap {
  /** one path for each run */
  runs: string[];
  /** the trails between them, as one path */
  links: string;
  /** the terrain park */
  park: string;
  lift: string;
  /** where a place on the mountain is in the picture */
  at(x: number, s: number): [x: number, y: number];
}

export function drawMap(
  { pistes, links, park }: Mountain,
  width: number,
  height: number,
  margin = 7,
): PisteMap {
  const at = (x: number, s: number): [number, number] => [
    margin + ((AREA.right - x) / (AREA.right - AREA.left)) * (width - 2 * margin),
    margin + ((s - AREA.top) / (AREA.bottom - AREA.top)) * (height - 2 * margin),
  ];
  const line = (from: number, to: number, x: (s: number) => number) => {
    const points: string[] = [];
    for (let s = from; s < to + STEP; s += STEP) {
      const [px, py] = at(x(Math.min(s, to)), Math.min(s, to));
      points.push(`${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    return `M${points.join('L')}`;
  };
  return {
    runs: pistes.map((piste) => line(0, LENGTH, (s) => piste.centre(s))),
    links: links.map((link) => line(link.def.from, link.def.to, (s) => link.centre(s))).join(''),
    park: line(PARK.from, PARK.to, (s) => park.centre(s)),
    lift: line(LIFT_TOP, LIFT_BOTTOM, () => LIFT_X),
    at,
  };
}

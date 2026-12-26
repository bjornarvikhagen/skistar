import type { TrackDef } from '../world/track';

const MARGIN = 7;
const POINTS = 60;

export interface Route {
  /** an SVG path from the start at the top to the finish at the bottom */
  path: string;
  /** where you are in the box after a share of the track, 0 to 1 */
  at(progress: number): [x: number, y: number];
}

/** The run as seen on a lift map: its longest bends, stretched to fill a box. */
export function drawRoute({ bends, length }: TrackDef, width: number, height: number): Route {
  const [, wavelength, phase] = bends[0];
  const sideways = (progress: number) => Math.sin(((progress * length) / wavelength) * Math.PI * 2 + phase);
  const steps = Array.from({ length: POINTS + 1 }, (_, i) => i / POINTS);
  const all = steps.map(sideways);
  const left = Math.min(...all);
  const span = Math.max(...all) - left || 1;
  const at = (progress: number): [number, number] => [
    ((sideways(progress) - left) / span) * (width - 2 * MARGIN) + MARGIN,
    progress * (height - 2 * MARGIN) + MARGIN,
  ];
  const points = steps.map((step) =>
    at(step)
      .map((v) => v.toFixed(1))
      .join(' '),
  );
  return { path: `M${points.join('L')}`, at };
}

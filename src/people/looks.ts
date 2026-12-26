import type { Loadout } from '../skier/gear';

/** Who there is on the mountain. Nobody is a real person. */
export interface Look {
  /** the name of the head in looks.json */
  head: string;
  female?: boolean;
  eyes: 'brown' | 'blue' | 'green' | 'brownlight';
  hair: string;
  /** next to the rider: how tall, and how broad */
  height: number;
  build: number;
  gear: Loadout;
  /** goggles pushed up on the hat, so the face shows */
  gogglesUp?: boolean;
  /** what they like to dance: see `danceStyle` */
  dance: number;
}

const wear = (
  jacket: number,
  pants: number,
  head: number,
  lens: number,
  mask: number,
  gloves: number,
  pack: number,
  skis: number,
): Loadout => ({ jacket, pants, head, lens, mask, gloves, pack, skis });

export const LOOKS: Look[] = [
  {
    head: 'ponytail',
    female: true,
    eyes: 'blue',
    hair: '#a97c4a',
    height: 0.95,
    build: 0.94,
    gear: wear(5, 3, 4, 2, 0, 2, 3, 3),
    gogglesUp: true,
    dance: 0,
  },
  {
    head: 'greybeard',
    eyes: 'blue',
    hair: '#8d8a86',
    height: 1.02,
    build: 1.07,
    gear: wear(2, 4, 5, 3, 2, 0, 2, 1),
    gogglesUp: true,
    dance: 1,
  },
  {
    head: 'afro',
    female: true,
    eyes: 'brown',
    hair: '#17110e',
    height: 0.97,
    build: 0.96,
    gear: wear(3, 1, 1, 1, 3, 1, 0, 2),
    dance: 2,
  },
  {
    head: 'shorthair',
    eyes: 'brown',
    hair: '#16130f',
    height: 0.99,
    build: 0.97,
    gear: wear(4, 2, 0, 0, 1, 1, 0, 0),
    dance: 1,
  },
  {
    head: 'bob',
    female: true,
    eyes: 'brown',
    hair: '#1a1410',
    height: 0.92,
    build: 0.93,
    gear: wear(6, 0, 3, 3, 2, 2, 3, 1),
    gogglesUp: true,
    dance: 0,
  },
  {
    head: 'crop',
    eyes: 'brown',
    hair: '#120e0c',
    height: 1.04,
    build: 1.05,
    gear: wear(7, 1, 4, 1, 1, 0, 1, 0),
    gogglesUp: true,
    dance: 2,
  },
  {
    head: 'braid',
    female: true,
    eyes: 'green',
    hair: '#94431f',
    height: 0.98,
    build: 0.95,
    gear: wear(0, 5, 5, 0, 3, 1, 2, 2),
    gogglesUp: true,
    dance: 1,
  },
  {
    head: 'swept',
    eyes: 'blue',
    hair: '#c39a5f',
    height: 1.05,
    build: 1.0,
    gear: wear(1, 5, 2, 3, 2, 2, 3, 3),
    dance: 0,
  },
  {
    head: 'silver',
    female: true,
    eyes: 'green',
    hair: '#b9b4ab',
    height: 0.94,
    build: 0.98,
    gear: wear(4, 1, 3, 2, 0, 0, 1, 2),
    gogglesUp: true,
    dance: 1,
  },
  {
    head: 'longhair',
    eyes: 'brownlight',
    hair: '#33211a',
    height: 1.0,
    build: 0.99,
    gear: wear(3, 3, 3, 0, 1, 1, 0, 1),
    gogglesUp: true,
    dance: 2,
  },
];

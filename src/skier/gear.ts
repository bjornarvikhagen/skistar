import { recall, recallObject, remember } from '../storage';

export interface Option {
  id: string;
  name: string;
  colours: string[];
  pattern?: number;
  boot?: string;
  stats?: { speed: number; turn: number; pop: number };
  note?: string;
}

/** The pattern of the option that means no pack at all. */
export const HIDDEN_PACK = 9;

export const GEAR = {
  skis: [
    {
      id: 'butter',
      name: 'Butterfly 94',
      colours: ['#ff6b4a', '#ffd23f', '#fff6e9'],
      pattern: 0,
      stats: { speed: 3, turn: 4, pop: 3 },
      note: 'Does everything, happily.',
    },
    {
      id: 'postcard',
      name: 'Postcard 82',
      colours: ['#1f8fc4', '#fff6e9', '#ff6b4a'],
      pattern: 1,
      stats: { speed: 5, turn: 3, pop: 2 },
      note: 'Long, damp and very fast.',
    },
    {
      id: 'hopscotch',
      name: 'Hopscotch 88',
      colours: ['#ffc21a', '#16324f', '#ff8fa8'],
      pattern: 2,
      stats: { speed: 2, turn: 4, pop: 5 },
      note: 'Springy park twin. Big air.',
    },
    {
      id: 'ribbon',
      name: 'Ribbon 76',
      colours: ['#f7f3ea', '#e8425a', '#2aa889'],
      pattern: 3,
      stats: { speed: 3, turn: 5, pop: 2 },
      note: 'Whips from edge to edge.',
    },
  ],
  jacket: [
    { id: 'bone', name: 'Bone anorak', colours: ['#b3ab97', '#b3ab97', '#2f2f2e'], pattern: 0 },
    { id: 'carbon', name: 'Carbon shell', colours: ['#23252a', '#23252a', '#c9ccd0'], pattern: 0 },
    { id: 'moss', name: 'Moss and bark', colours: ['#59603f', '#33372a', '#d99a3c'], pattern: 1 },
    { id: 'ember', name: 'Ember shell', colours: ['#b4431f', '#b4431f', '#1d1f23'], pattern: 0 },
    { id: 'glacier', name: 'Glacier split', colours: ['#7f9db0', '#34465a', '#e7e2d3'], pattern: 1 },
    { id: 'marigold', name: 'Marigold dip', colours: ['#e0a021', '#2b2e33', '#2b2e33'], pattern: 2 },
    { id: 'dusk', name: 'Dusk shell', colours: ['#584a63', '#584a63', '#d8b4a0'], pattern: 0 },
    { id: 'lichen', name: 'Lichen split', colours: ['#a9b08a', '#55604f', '#22252a'], pattern: 2 },
  ],
  pants: [
    { id: 'cocoa', name: 'Cocoa baggies', colours: ['#3a2c28', '#e9e4da'] },
    { id: 'coal', name: 'Coal baggies', colours: ['#222427', '#8d9196'] },
    { id: 'sand', name: 'Sand baggies', colours: ['#a08f72', '#3a2c28'] },
    { id: 'slate', name: 'Slate baggies', colours: ['#3f4e5c', '#d5dbe0'] },
    { id: 'olive', name: 'Olive baggies', colours: ['#4a4c34', '#d99a3c'] },
    { id: 'brick', name: 'Brick baggies', colours: ['#7d3324', '#ecd9c4'] },
  ],
  head: [
    { id: 'graphite', name: 'Helmet, graphite', colours: ['#37342f', '#1c1d20'], pattern: 0 },
    { id: 'chalk', name: 'Helmet, chalk', colours: ['#dcd9d0', '#9a978f'], pattern: 0 },
    { id: 'fern', name: 'Helmet, fern', colours: ['#525c43', '#2c3226'], pattern: 0 },
    { id: 'knit-black', name: 'Beanie, black', colours: ['#1f2125', '#3a3d42'], pattern: 1 },
    { id: 'knit-oat', name: 'Beanie, oat', colours: ['#c8b797', '#a08f72'], pattern: 1 },
    { id: 'knit-rust', name: 'Beanie, rust', colours: ['#a8451f', '#7d3324'], pattern: 1 },
  ],
  lens: [
    { id: 'onyx', name: 'Onyx, white frame', colours: ['#3a3f47', '#15171b', '#e4e0d6'] },
    { id: 'sunset', name: 'Sunset, black frame', colours: ['#ff8a3a', '#e0366a', '#17181b'] },
    { id: 'glacier', name: 'Ice, white frame', colours: ['#4cc4f0', '#2b5cd8', '#e4e0d6'] },
    { id: 'gold', name: 'Gold, black frame', colours: ['#ffcf5a', '#d9861f', '#17181b'] },
  ],
  mask: [
    { id: 'haze', name: 'Haze, pulled down', colours: ['#b9aeb4', '#988c94'] },
    { id: 'ink', name: 'Ink, pulled down', colours: ['#1c1e22', '#3a3d42'] },
    { id: 'clay', name: 'Clay, pulled down', colours: ['#a4583a', '#7d3324'] },
    { id: 'pine', name: 'Pine, pulled down', colours: ['#36493c', '#22302a'] },
    { id: 'haze-up', name: 'Haze, over the nose', colours: ['#b9aeb4', '#988c94'], pattern: 1 },
    { id: 'ink-up', name: 'Ink, over the nose', colours: ['#1c1e22', '#3a3d42'], pattern: 1 },
  ],
  gloves: [
    { id: 'tan', name: 'Tan leather', colours: ['#b98a52', '#8a6236'] },
    { id: 'black', name: 'Black leather', colours: ['#26272a', '#3d3f43'] },
    { id: 'bone', name: 'Bone leather', colours: ['#cbbfa6', '#a39674'] },
  ],
  pack: [
    { id: 'black', name: 'Day pack, black', colours: ['#1d1f23', '#141518'] },
    { id: 'clay', name: 'Day pack, clay', colours: ['#9c4a2a', '#26272a'] },
    { id: 'moss', name: 'Day pack, moss', colours: ['#565d40', '#26272a'] },
    { id: 'none', name: 'No pack', colours: ['#f4f1ea', '#d9d4c8'], pattern: HIDDEN_PACK },
  ],
} satisfies Record<string, Option[]>;

export type Slot = keyof typeof GEAR;
export type Loadout = Record<Slot, number>;
export const SLOTS: [Slot, string][] = [
  ['jacket', 'Shell'],
  ['pants', 'Trousers'],
  ['head', 'Head'],
  ['lens', 'Goggles'],
  ['mask', 'Neck warmer'],
  ['gloves', 'Gloves'],
  ['pack', 'Pack'],
  ['skis', 'Skis'],
];
export const pick = (slot: Slot, i: number): Option => GEAR[slot][i % GEAR[slot].length];

export function loadGear(): Loadout {
  const gear: Loadout = { skis: 0, jacket: 0, pants: 0, head: 0, lens: 0, mask: 0, gloves: 0, pack: 0 };
  const isOld = recall('gear3') === null;
  const saved = recallObject(isOld ? 'gear2' : 'gear3');
  if (isOld) {
    saved.mask = 0; // older saves chose a mask back when there was no face under it
  }
  for (const slot of Object.keys(gear) as Slot[]) {
    const choice = saved[slot];
    if (typeof choice === 'number' && GEAR[slot][choice]) {
      gear[slot] = choice;
    }
  }
  return gear;
}
export const saveGear = (gear: Loadout) => remember('gear3', JSON.stringify(gear));

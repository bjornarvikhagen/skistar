import type { Activity, Person } from './person';

/** Where people talk. Nothing here names a real person, place or brand. */
export type Where = 'lodge' | 'plaza' | 'summit' | 'lift' | 'queue';

export const LINES: Record<Where, string[]> = {
  lodge: [
    'I came in for five minutes. That was two hot chocolates ago.',
    'My toes have started talking to me again. Good news.',
    'The soup is better than my skiing. Both are warm, though.',
    'Never trust a person who skips the waffles.',
    'I fell so well today that somebody clapped.',
    'Sit down, sit down. The snow will wait for you.',
    'That is not my glove. That is not my glove either.',
    'One more run, I said. Three runs ago.',
    'If you smell wet wool, that is just the smell of happiness.',
    'I dance much better in ski boots. Fewer choices.',
    'This is my favourite song. I say that about all of them.',
    'Careful, it is hot. I found out for both of us.',
  ],
  plaza: [
    'Morning! Or afternoon. I left my watch in the other jacket.',
    'You walk well in those boots. Very cowboy.',
    'I have been putting on this glove since breakfast.',
    'The left run is quiet, the right run is fun. Or was it the other way?',
    'Good snow today. It is even cold!',
    'Have you seen my friend? Red hat, terrible sense of direction.',
    'I waxed my skis last night. Also the kitchen floor, a bit.',
    'Take your time. The mountain is not going anywhere.',
    'I am not lost. I am having a look at everything.',
    'You look like someone who knows where the waffles are.',
  ],
  summit: [
    'Every time I get up here I forget what I was worried about.',
    'Breathe in. That one was free.',
    'I can see my car from here. I think I left the lights on.',
    'You go first. I am admiring the view. For a while.',
    'It looks steeper from up here. From down there too.',
    'Pizza, chips, pizza, chips. I am ready.',
    'If I wave, wave back. If I scream, wave as well.',
    'The clouds are lower than us. I feel very important.',
    'No hurry. The best runs start with standing still.',
  ],
  lift: [
    'Best seat on the mountain, and it moves.',
    'I dropped a glove here last year. Say hello if you see it.',
    'Tips up in a bit. I will be brave if you are.',
    'My legs asked for this break. I only said yes.',
    'Look, fresh tracks. Somebody got up early. Not me.',
    'Do you ever wave at the trees? Me neither.',
    'I like it when it stops for a moment. So quiet.',
    'The ride up is half the fun. The other half is the ride down.',
    'I plan all my best turns up here.',
  ],
  queue: [
    'Are you riding alone? Not any more.',
    'You go ahead. No, you. No, you.',
    'I always pick the chair with the best view. They all have it.',
    'Mind my skis. They are the only ones I have today.',
    'This is the fastest queue on the mountain. Also the only one.',
    'Did you take the left run? How were the bumps?',
    'Ready when the chair is. Knees soft, big smile.',
    'My record is nine rides in one day. My legs still talk about it.',
  ],
};

/** What suits only one thing to be doing. It is said now and then between the others. */
const DOING: Partial<Record<Activity, string[]>> = {
  dance: [
    'I am not falling, I am dancing!',
    'Come on, two steps left and pretend the rest!',
    'My knees will send me a letter tomorrow.',
  ],
  serve: [
    'What can I get you? The waffles are just out.',
    'Hot chocolate, with too much cream. The right amount.',
    'The soup of the day is the same as yesterday. People asked for it.',
  ],
  warm: [
    'Room for one more by the fire. There is always room.',
    'Another minute and I will feel this finger too.',
    'I could look at a fire all day. I nearly have.',
  ],
};

/** First names, in the order of `LOOKS`. */
const NAMES = ['Freja', 'Anton', 'Amara', 'Kenji', 'Mina', 'Jonah', 'Runa', 'Emil', 'Greta', 'Marco'];

/** Seated or dancing people are in the lodge, and those with a mug too, unless told otherwise. */
const PLACE: Record<Activity, Where> = {
  stand: 'plaza',
  walk: 'plaza',
  talk: 'plaza',
  sit: 'lodge',
  dance: 'lodge',
  warm: 'lodge',
  mug: 'lodge',
  serve: 'lodge',
  chair: 'lift',
  ski: 'summit',
};

/** How many lines have been said in each place, so that everything is heard before anything is repeated. */
const said: Record<string, number> = {};
function next(key: string, lines: string[]) {
  const n = said[key] ?? 0;
  said[key] = n + 1;
  // 7 steps ahead each time visits every line, because no list is a multiple of 7 long
  return lines[(n * 7) % lines.length];
}

export const nameOf = ({ look }: Person) => NAMES[look % NAMES.length];

/** Who this is, and what they say now. Pass `where` for places that `activity` can't tell, such as the summit. */
export function lineFor(person: Person, where: Where = PLACE[person.activity]) {
  const own = DOING[person.activity];
  const turn = `turn ${person.activity}`;
  said[turn] = (said[turn] ?? 0) + 1;
  // every other time it is about what they are doing
  const line = own && said[turn] % 2 === 1 ? next(person.activity, own) : next(where, LINES[where]);
  return { name: nameOf(person), line };
}

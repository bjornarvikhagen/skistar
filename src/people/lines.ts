import type { Activity, Person } from './person';

/** Where people talk. Nothing here names a real person, place or brand. */
export type Where = 'lodge' | 'cabin' | 'plaza' | 'summit' | 'lift' | 'queue' | 'party';

export const LINES: Record<Where, string[]> = {
  lodge: [
    "Unbuckling these boots might be the best thing that's happened to me all week.",
    'I came in to thaw out for five minutes. That was an hour and two bowls of soup ago.',
    "Good news: I can feel my toes again. Bad news: they're furious.",
    'Honestly, I mostly ski just to justify the waffles.',
    'I wiped out so hard earlier that a little kid stopped to ask if I was okay.',
    'Wait, is this my glove? No, far too dry.',
    "Careful, the hot chocolate's basically lava. Ask me how I know.",
    'Funny how the smell of wet wool and woodsmoke actually grows on you.',
    "Oh, I'm definitely heading back out soon. Just need to stare at the ceiling for another twenty minutes.",
    "I'm way too warm in this jacket, and way too lazy to take it off.",
    "Don't tell me what my helmet hair looks like. Let me live in peace.",
    "Pull up a chair. The snow's not going anywhere.",
  ],
  cabin: [
    "Oh, hello! Door's always open. Mostly because the latch is broken.",
    'Kick the snow off your boots and come in, the stove just got going.',
    'We bought this place for the quiet. Then somebody put a stage on the summit.',
    "There's a mouse living behind the stove. We've agreed to disagree.",
    'You can see the whole lift from that window. Better than television.',
    'One log an hour, all night. I have a rota. The others call it a hobby.',
    'The snow was up to the roof last year. We came in through the attic window.',
    "Stay as long as you like. You're blocking the draught.",
  ],
  plaza: [
    'Morning! Or is it afternoon already? Left my watch in the other jacket.',
    'Just caught my reflection walking in ski boots. Deeply humbling.',
    "I've been wrestling this glove on since breakfast and it's still winning.",
    'Have you seen my friend? Red hat, zero sense of direction.',
    'Waxed my skis last night. Also accidentally waxed half the kitchen floor.',
    "Is the left run the easy one, or the one I swore I'd never do again?",
    "I'm not lost, I'm just taking a very thorough look at the map.",
    'Forgot my goggles in the car, went back, then forgot my poles. Strong start.',
    'You look like someone who knows where the waffles are.',
    'Watch out behind me. Every time I turn around I nearly take somebody out with these skis.',
    "We've been deciding where to eat for forty minutes. The bakery is winning.",
    'We said one last run at two. Then again at three. You see where this is going.',
    "The bus leaves in ten minutes. It's been leaving in ten minutes since noon.",
    'Whoever put paving stones under ski boots has a dark sense of humour.',
    'I parked next to a red one. Turns out so did everybody else.',
  ],
  summit: [
    'Every time I get up here I completely forget what I was stressed about.',
    'Hey, I can see my car from here. Pretty sure I left the headlights on.',
    "Go right ahead, I'm just taking in the view. Definitely not stalling.",
    'This looked way flatter on the trail map.',
    'Okay. Pizza, chips, pizza, chips. Easy. Probably.',
    'If I wave, wave back. If I start flailing, maybe call someone.',
    "We're above the clouds, which feels like it should come with some kind of title.",
    'So... is there a chairlift back down, or am I actually doing this?',
    "Can't feel my nose anymore, so I guess it's time to drop in.",
  ],
  lift: [
    'Dropped a glove somewhere under here last winter. Say hi if you spot it.',
    'Tips up in a bit. If I fall getting off, just ski past and pretend we never met.',
    'Always a little unsettling when the lift stops and we just dangle in dead silence.',
    'Look at those fresh tracks. Somebody actually got out of bed on time.',
    'My legs needed this sit-down way more than I care to admit.',
    "I ski so gracefully in my head on the way up. Reality's always a bit of a shock.",
    'How do you even lose just one ski down there? I have so many questions.',
    'Half the reason I come out here is just to ride up and look at the trees.',
    'Concentrating really hard on not dropping a pole right now.',
  ],
  queue: [
    "Riding solo? Congrats, we're best friends for the next six minutes.",
    "You go ahead. No, you go. Great, now we've missed a chair.",
    'Easy on the tails, these skis have been through enough today.',
    "Fastest queue on the mountain! Mostly because it's the only one.",
    'Just come down the left run? Be honest, how bad are the bumps?',
    'Inching forward in ski boots should really count as cardio.',
    "Nine laps today. At this point I'm running entirely on stubbornness.",
    'Timing the chair is easily the most stressful part of skiing. Nobody talks about this.',
  ],
  party: [
    "Told myself I'd stay for one song. That was around lunchtime.",
    'I wandered over here for the sunset and somehow ended up in the front row.',
    "Think we can still ski down after this? Guess we're about to find out.",
    "Turns out ski boots only give you about two dance moves, and I'm committed to both.",
    'Stick around till the sun drops, the whole place lights up.',
    "I've lost my poles, my friends, and all sense of time. Great afternoon.",
    "The bass bounces off the fjord half a beat late, so I'm just dancing to both.",
    'Nothing says a good night out like dancing in freezing weather wearing a helmet.',
  ],
};

/** What suits only one thing to be doing. It is said now and then between the others. */
const DOING: Partial<Record<Activity, string[]>> = {
  dance: [
    "I'm not losing my balance, that's just the choreography!",
    "Come on, get in here! Don't make me look ridiculous by myself.",
    'My knees are going to have some very strong words with me tomorrow.',
  ],
  decks: [
    'Hold on, wait for the drop... wait for it... NOW!',
    'I test every track on the reindeer first. Really tough crowd.',
    'This next one goes out to everybody who ate snow today. You know who you are.',
  ],
  serve: [
    'What can I get you? Fresh waffles literally just came off the iron.',
    "Hot chocolate? I'll put an irresponsible amount of cream on it, don't worry.",
    "Soup of the day is yesterday's soup. People nearly rioted when I tried to change it.",
  ],
  warm: [
    "Squeeze in, there's always room by the fire.",
    'Give me two more minutes and I might actually get feeling back in my thumbs.',
    'If my ski boots start melting, somebody tap me on the shoulder.',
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
  decks: 'party',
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

export const nameOf = ({ look, name }: Person) => name ?? NAMES[look % NAMES.length];

/** Who this is, and what they say now. Pass `where` for places that `activity` can't tell, such as the summit. */
export function lineFor(person: Person, where: Where = PLACE[person.activity]) {
  const own = DOING[person.activity];
  const turn = `turn ${person.activity}`;
  said[turn] = (said[turn] ?? 0) + 1;
  // every other time it is about what they are doing
  const line = own && said[turn] % 2 === 1 ? next(person.activity, own) : next(where, LINES[where]);
  return { name: nameOf(person), line };
}

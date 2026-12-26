import { clamp, lerp, smooth } from '../math';

/*
 * Every sound of the mountain, made from scratch: nothing here is a recording. Snow is thousands of tiny grains that
 * break, so most sounds are built from those; wood and metal are a few tones that ring and die away.
 */
export const RATE = 44100;
const TURN = Math.PI * 2;

type Random = () => number;
/** How loud something is at a moment, in seconds. */
type Shape = (t: number) => number;

/** Numbers from 0 to 1, the same every time, so that the sounds are too. */
function randomFrom(seed: number): Random {
  let n = seed;
  return () => {
    n = (n * 48271) % 2147483647;
    return n / 2147483647;
  };
}
const silence = (seconds: number) => new Float32Array(Math.round(seconds * RATE));
/** Up in `attack` seconds, then dying away. */
const hit =
  (attack: number, decay: number, at = 0): Shape =>
  (t) =>
    t < at ? 0 : Math.min(1, (t - at) / attack) * Math.exp(-Math.max(0, t - at - attack) / decay);

/** Adds noise between two pitches in Hz. */
function addNoise(out: Float32Array, random: Random, low: number, high: number, shape: Shape) {
  const a = 1 - Math.exp((-TURN * high) / RATE);
  const b = 1 - Math.exp((-TURN * low) / RATE);
  let [fast, faster, slow] = [0, 0, 0];
  // the narrower the band, the less of the noise is left
  const gain = Math.min(12, 1.2 / Math.sqrt((high - low) / (RATE / 2)));
  for (let i = 0; i < out.length; i++) {
    fast += (random() * 2 - 1 - fast) * a;
    faster += (fast - faster) * a;
    slow += (faster - slow) * b;
    out[i] += (faster - slow) * gain * shape(i / RATE);
  }
}

interface Grains {
  /** how many a second, at the loudest */
  rate: number;
  /** Hz */
  low: number;
  high: number;
  /** milliseconds that one rings */
  ring: [least: number, most: number];
  volume: number;
}
/** Adds snow that breaks: clicks at random moments and pitches. They wrap around the end, so that loops have no seam. */
function addGrains(out: Float32Array, random: Random, grains: Grains, shape: Shape) {
  const count = Math.round((out.length / RATE) * grains.rate);
  for (let n = 0; n < count; n++) {
    const at = Math.floor(random() * out.length);
    const loud = shape(at / RATE);
    if (random() > loud) {
      continue; // fewer of them when it is quiet, not only softer ones
    }
    const pitch = grains.low * (grains.high / grains.low) ** random();
    const ring = lerp(grains.ring[0], grains.ring[1], random() ** 2) / 1000;
    // most are small, a few are big
    const volume = grains.volume * random() ** 3 * (0.4 + 0.6 * loud);
    const turn = (TURN * pitch) / RATE;
    const length = Math.floor(ring * 6 * RATE);
    const fade = Math.exp(-1 / (ring * RATE));
    let level = volume;
    for (let i = 0; i < length; i++) {
      out[(at + i) % out.length] += Math.sin(i * turn) * level * Math.min(1, i / 6);
      level *= fade;
    }
  }
}

/** Adds tones that ring: [Hz, volume, seconds]. */
function addTones(out: Float32Array, tones: [pitch: number, volume: number, decay: number][], at = 0) {
  const from = Math.floor(at * RATE);
  for (const [pitch, volume, decay] of tones) {
    for (let i = from; i < out.length; i++) {
      const t = (i - from) / RATE;
      out[i] += Math.sin(t * pitch * TURN) * volume * Math.exp(-t / decay) * Math.min(1, t / 0.0008);
    }
  }
}
/** Adds a deep tone that drops, as when something heavy lands. */
function addThud(out: Float32Array, from: number, to: number, volume: number, decay: number) {
  let turn = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    turn += (TURN * (to + (from - to) * Math.exp(-t / 0.045))) / RATE;
    out[i] += Math.sin(turn) * volume * Math.exp(-t / decay) * Math.min(1, t / 0.003);
  }
}

/** Sets the loudest moment, and fades the very end. */
function finish(out: Float32Array, peak: number) {
  let most = 1e-6;
  for (const value of out) {
    most = Math.max(most, Math.abs(value));
  }
  const fade = Math.min(out.length, RATE * 0.02);
  for (let i = 0; i < out.length; i++) {
    out[i] *= (peak / most) * Math.min(1, (out.length - i) / fade);
  }
  return out;
}
/** Makes noise that can go round and round, `loud` on average: what comes after the end is mixed into the beginning. */
function loop(seconds: number, loud: number, make: (out: Float32Array) => void) {
  const mix = 0.4;
  const long = silence(seconds + mix);
  make(long);
  const out = long.slice(0, Math.round(seconds * RATE));
  const over = long.length - out.length;
  for (let i = 0; i < over; i++) {
    const t = (i / over) * (Math.PI / 2);
    out[i] = out[i] * Math.sin(t) + long[out.length + i] * Math.cos(t);
  }
  const power = Math.sqrt(out.reduce((sum, value) => sum + value * value, 0) / out.length);
  return out.map((value) => clamp((value * loud) / power, -1, 1));
}
/** A few versions of the same sound, so that it never repeats exactly. */
const versions = (count: number, seed: number, make: (random: Random, i: number) => Float32Array) =>
  Array.from({ length: count }, (_, i) => make(randomFrom(seed + i * 101), i));

const steady: Shape = () => 1;
/** Goes slowly up and down between `least` and 1, in a whole number of waves. */
const waves =
  (seconds: number, count: number, least: number): Shape =>
  (t) =>
    lerp(least, 1, 0.5 + 0.5 * Math.sin((t / seconds) * count * TURN) * Math.cos((t / seconds) * TURN));

/** Sounds that go on. All of them are equally loud; the mixer decides the rest. */
function makeLoops() {
  return {
    /** skis running flat over groomed snow */
    glide: loop(3, 0.12, (out) => {
      const random = randomFrom(11);
      addNoise(out, random, 500, 5200, waves(3.4, 9, 0.7));
      addNoise(out, random, 90, 260, waves(3.4, 14, 0.4));
      addGrains(out, random, { rate: 900, low: 1800, high: 8000, ring: [0.2, 1], volume: 0.5 }, steady);
    }),
    /** an edge that cuts: a harder hiss that chatters */
    carve: loop(3, 0.14, (out) => {
      const random = randomFrom(23);
      const chatter: Shape = (t) => 0.62 + 0.38 * Math.sin(t * TURN * 23 + 3 * Math.sin(t * TURN * 1.3));
      addNoise(out, random, 1300, 7000, chatter);
      addNoise(out, random, 180, 700, (t) => 0.7 * chatter(t));
      addGrains(out, random, { rate: 2600, low: 1200, high: 7000, ring: [0.3, 2.2], volume: 0.7 }, chatter);
    }),
    /** skis sideways: snow that is pushed and breaks */
    scrape: loop(3, 0.15, (out) => {
      const random = randomFrom(37);
      const rough = waves(3.4, 31, 0.5);
      addNoise(out, random, 350, 3800, rough);
      addGrains(out, random, { rate: 5200, low: 500, high: 5200, ring: [0.5, 4], volume: 0.9 }, rough);
    }),
    /** loose snow, soft and deep */
    powder: loop(3, 0.13, (out) => {
      const random = randomFrom(41);
      addNoise(out, random, 120, 900, waves(3.4, 7, 0.55));
      addGrains(out, random, { rate: 700, low: 300, high: 1800, ring: [1, 5], volume: 0.35 }, steady);
    }),
    wind: loop(6, 0.13, (out) => {
      const random = randomFrom(53);
      addNoise(out, random, 90, 900, waves(6.4, 3, 0.55));
      addNoise(out, random, 700, 2600, (t) => 0.35 * waves(6.4, 5, 0.2)(t));
    }),
    /** the machinery of the lift */
    lift: loop(4, 0.12, (out) => {
      const random = randomFrom(67);
      for (let i = 0; i < out.length; i++) {
        const t = i / RATE;
        const load = 1 + 0.12 * Math.sin(t * TURN * 0.5);
        out[i] =
          load *
          (0.5 * Math.sin(t * TURN * 50) +
            0.34 * Math.sin(t * TURN * 100 + 0.4) +
            0.16 * Math.sin(t * TURN * 200 + 1) +
            0.05 * Math.sin(t * TURN * 417 + 2 * Math.sin(t * TURN * 3)));
      }
      addNoise(out, random, 150, 1400, () => 0.35);
      // rollers going by
      const rollers: Shape = (t) => Math.exp(-((t * 4) % 1) * 9);
      addNoise(out, random, 500, 2600, (t) => 0.5 * rollers(t));
    }),
    fire: loop(5, 0.08, (out) => {
      const random = randomFrom(79);
      addNoise(out, random, 60, 420, waves(5.4, 11, 0.5));
      addGrains(out, random, { rate: 26, low: 900, high: 4200, ring: [0.6, 5], volume: 5 }, steady);
    }),
  };
}

/** Sounds that happen once, in a few versions each. */
function makeHits() {
  return {
    /** a boot on snow: the heel, then the toes, and the snow gives way under them */
    step: versions(6, 101, (random) => {
      const out = silence(0.34);
      const toe = 0.11 + random() * 0.03;
      const press: Shape = (t) => hit(0.012, 0.045)(t) + 0.75 * hit(0.02, 0.05, toe)(t);
      addGrains(out, random, { rate: 9000, low: 700, high: 6000, ring: [0.3, 2.6], volume: 1 }, press);
      addNoise(out, random, 250, 2400, (t) => 0.5 * press(t));
      addNoise(out, random, 60, 190, (t) => 0.6 * hit(0.006, 0.04)(t));
      return finish(out, 0.7);
    }),
    /** a boot on floorboards */
    knock: versions(5, 211, (random) => {
      const out = silence(0.3);
      const body = 105 + random() * 30;
      addThud(out, body * 1.6, body, 0.9, 0.06);
      addTones(out, [
        [body * 3.1, 0.3, 0.035],
        [body * 5.7, 0.16, 0.02],
        [body * 9.2, 0.08, 0.012],
      ]);
      addNoise(out, random, 700, 3500, (t) => 0.4 * hit(0.001, 0.012)(t));
      return finish(out, 0.7);
    }),
    /** legs stretch and the skis leave the snow */
    jump: versions(4, 307, (random) => {
      const out = silence(0.5);
      const rip: Shape = (t) => smooth(0, 0.07, t) * Math.exp(-Math.max(0, t - 0.07) / 0.05);
      addGrains(out, random, { rate: 9000, low: 700, high: 7500, ring: [0.3, 2], volume: 1 }, rip);
      addNoise(out, random, 500, 5000, (t) => 0.7 * rip(t));
      addNoise(out, random, 250, 1300, (t) => 0.5 * smooth(0.05, 0.16, t) * Math.exp(-t / 0.16));
      addThud(out, 150, 70, 0.4, 0.06);
      return finish(out, 0.75);
    }),
    /** down again: deep, then the snow that is thrown up */
    land: versions(4, 401, (random) => {
      const out = silence(0.75);
      addThud(out, 125, 46, 1, 0.11);
      const crush = hit(0.004, 0.075);
      addNoise(out, random, 150, 1500, (t) => 0.9 * crush(t));
      addGrains(out, random, { rate: 12000, low: 500, high: 5500, ring: [0.4, 3.5], volume: 1 }, crush);
      const thrown: Shape = (t) => 0.3 * smooth(0.03, 0.12, t) * Math.exp(-t / 0.2);
      addNoise(out, random, 1200, 6500, thrown);
      addGrains(out, random, { rate: 3000, low: 1500, high: 7000, ring: [0.2, 1], volume: 0.7 }, thrown);
      return finish(out, 0.95);
    }),
    /** a body in the snow */
    body: versions(4, 503, (random) => {
      const out = silence(0.5);
      addThud(out, 95, 52, 1, 0.07);
      const crush = hit(0.01, 0.09);
      addNoise(out, random, 90, 800, (t) => 0.9 * crush(t));
      addGrains(out, random, { rate: 6000, low: 300, high: 2600, ring: [1, 5], volume: 0.7 }, crush);
      return finish(out, 0.85);
    }),
    /** skis and bindings: a hard clack */
    clack: versions(5, 601, (random) => {
      const out = silence(0.26);
      const tone = 640 + random() * 260;
      const tones: [number, number, number][] = [
        [tone, 0.5, 0.03],
        [tone * 1.72, 0.45, 0.022],
        [tone * 2.94, 0.35, 0.014],
        [tone * 4.6, 0.25, 0.009],
      ];
      addTones(out, tones);
      addTones(
        out,
        tones.map(([pitch, volume, decay]) => [pitch * 1.13, volume * 0.6, decay]),
        0.028 + random() * 0.012,
      );
      addNoise(out, random, 1500, 8000, (t) => 0.6 * hit(0.0005, 0.006)(t));
      addThud(out, 210, 130, 0.35, 0.03);
      return finish(out, 0.75);
    }),
    /** the tip of a pole goes into the snow */
    pole: versions(4, 701, (random) => {
      const out = silence(0.16);
      const stab = hit(0.002, 0.022);
      addGrains(out, random, { rate: 12000, low: 1500, high: 7500, ring: [0.3, 1.5], volume: 1 }, stab);
      addTones(out, [[2300 + random() * 500, 0.12, 0.02]]);
      return finish(out, 0.5);
    }),
    /** one push on the skis */
    skate: versions(4, 809, (random) => {
      const out = silence(0.55);
      const push: Shape = (t) => Math.sin(clamp(t / 0.5, 0, 1) * Math.PI) ** 1.6;
      addNoise(out, random, 700, 5200, (t) => 0.8 * push(t));
      addGrains(out, random, { rate: 4000, low: 1000, high: 6500, ring: [0.3, 2], volume: 0.8 }, push);
      return finish(out, 0.5);
    }),
    /** the body cuts through the air */
    swoosh: versions(4, 907, (random) => {
      const out = silence(0.45);
      const pass: Shape = (t) => Math.sin(clamp(t / 0.42, 0, 1) * Math.PI) ** 3;
      addNoise(out, random, 260, 1100, pass);
      addNoise(out, random, 1000, 3000, (t) => 0.3 * pass(t - 0.03));
      return finish(out, 0.6);
    }),
    /** a mitt slaps the ski and holds on */
    grab: versions(3, 1009, (random) => {
      const out = silence(0.24);
      addThud(out, 260, 170, 0.6, 0.025);
      addNoise(out, random, 500, 3200, (t) => hit(0.001, 0.02)(t) + 0.25 * hit(0.03, 0.04, 0.04)(t));
      return finish(out, 0.6);
    }),
    /** the chair goes over the wheels of a tower */
    wheels: versions(3, 1103, (random) => {
      const out = silence(1.1);
      for (let wheel = 0; wheel < 6; wheel++) {
        const at = 0.04 + wheel * 0.13 + random() * 0.012;
        const volume = 0.5 + 0.5 * Math.sin(((wheel + 0.5) / 6) * Math.PI);
        addTones(
          out,
          [
            [164 + random() * 10, 0.7 * volume, 0.05],
            [391, 0.35 * volume, 0.06],
            [983 + random() * 40, 0.14 * volume, 0.04],
          ],
          at,
        );
        addNoise(out, random, 300, 2200, (t) => 0.5 * volume * hit(0.002, 0.018, at)(t));
      }
      return finish(out, 0.6);
    }),
    /** the seat takes your weight */
    seat: versions(2, 1201, (random) => {
      const out = silence(0.7);
      addThud(out, 140, 82, 0.8, 0.07);
      addTones(out, [
        [312, 0.22, 0.16],
        [741, 0.1, 0.1],
      ]);
      addNoise(out, random, 200, 1800, (t) => 0.4 * hit(0.004, 0.04)(t));
      addTones(out, [[523, 0.1, 0.09]], 0.16);
      return finish(out, 0.65);
    }),
    /** the lodge's door */
    door: versions(2, 1301, (random) => {
      const out = silence(0.6);
      addTones(out, [
        [1480, 0.2, 0.012],
        [2210, 0.14, 0.01],
      ]);
      addNoise(out, random, 160, 900, (t) => 0.3 * smooth(0.04, 0.2, t) * Math.exp(-t / 0.16));
      addThud(out, 120, 74, 0.7, 0.09);
      return finish(out, 0.6);
    }),
  };
}

export type LoopName = keyof ReturnType<typeof makeLoops>;
export type HitName = keyof ReturnType<typeof makeHits>;

/** Makes everything. It takes a moment, so do it while loading. */
export const makeSamples = () => ({ loops: makeLoops(), hits: makeHits() });
export type Samples = ReturnType<typeof makeSamples>;

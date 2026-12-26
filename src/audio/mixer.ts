import { clamp, damp, smooth } from '../math';
import { type HitName, type LoopName, RATE, type Samples } from './samples';

/** Everything that goes on sounding, for this frame. */
export interface Scene {
  /** false in menus and while paused: then only the music plays */
  playing: boolean;
  /** true on skis, once the countdown is over */
  riding: boolean;
  speed: number;
  edge: number;
  /** how much the skis slide sideways, from 0 */
  skid: number;
  /** 0 on a run, 1 in deep loose snow */
  deep: number;
  air: boolean;
  /** tumbling in the snow */
  down: boolean;
  /** metres per second along a rail, or 0 */
  rail: number;
  flow: number;
  /** how close these are, 0 to 1 */
  lift: number;
  fire: number;
  /** 0 outside, 1 in the lodge */
  indoors: number;
  /** someone who skis past: how close, 0 to 1, and on which side, -1 left to 1 right */
  passing: { near: number; side: number };
  /** how loud the DJ on the summit is here, 0 to 1 */
  party: number;
  /** how hard it snows, 0 to 1 */
  storm: number;
  /** snow coming down the mountain behind: how close, 0 to 1 */
  avalanche: number;
}

interface Hit {
  volume: number;
  /** 1 as it was made; higher is also shorter */
  pitch?: number;
  /** 0 to 1: how much of the brightness is gone */
  dull?: number;
  /** seconds from now */
  delay?: number;
}
/** A short breath of filtered noise. */
interface Puff {
  /** Hz */
  pitch: number;
  /** how narrow the filter is */
  width: number;
  /** seconds */
  length: number;
  volume: number;
  /** seconds from now */
  delay?: number;
}
interface Loop {
  volume: GainNode;
  tone: BiquadFilterNode;
  source: AudioBufferSourceNode;
}

/** Songs are made as loud as possible; this leaves room for the snow. */
const MUSIC_VOLUME = 0.55;
const EFFECTS_VOLUME = 0.9;
const BRIGHT = 18000;

/**
 * The sound studio. The song goes through a low-pass filter and a bass boost, and the sounds from `samples.ts` on top.
 * All of it ends in one volume knob, a compressor and a limiter.
 */
export class Mixer {
  private master: GainNode;
  private music: GainNode;
  private effects: GainNode;
  private bass: BiquadFilterNode;
  private muffle: BiquadFilterNode;
  private analyser: AnalyserNode;
  /** the DJ on the summit: from far away only the bass gets through */
  private party: GainNode;
  private partyTone: BiquadFilterNode;
  private spectrum = new Uint8Array(256);
  private noise: AudioBuffer;
  /** empty until `learn` */
  private loops?: Record<LoopName, Loop> & { passing: Loop; rumble: Loop; rail: Loop };
  private hits?: Record<HitName, AudioBuffer[]>;
  private lastVersion: Partial<Record<HitName, number>> = {};
  private side: StereoPannerNode;
  /** where the muffling starts, in Hz, and how far the music is turned down in a fall */
  private cutoff = 20000;
  private duck = 1;
  /** the music makes room for a hard hit, 0 to 1 */
  private dipped = 0;

  constructor(
    private context: BaseAudioContext,
    muted = false,
  ) {
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.ratio.value = 3;
    // the hardest hits on top of a loud song would crackle
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    const spare = this.volume(0.84, context.destination);
    compressor.connect(limiter).connect(spare);
    this.master = this.volume(muted ? 0 : 1, compressor);
    this.music = this.volume(MUSIC_VOLUME, this.master);
    this.effects = this.volume(EFFECTS_VOLUME, this.master);
    this.bass = this.filter('lowshelf', 130, 1, this.music);
    this.muffle = this.filter('lowpass', this.cutoff, 0.6, this.bass);
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.55;
    this.party = this.volume(0, this.master);
    this.partyTone = this.filter('lowpass', 300, 0.7, this.party);
    this.side = context.createStereoPanner();
    this.side.connect(this.effects);

    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
  }

  playSong(player: HTMLAudioElement) {
    const song = (this.context as AudioContext).createMediaElementSource(player);
    song.connect(this.muffle);
    song.connect(this.analyser);
  }

  playParty(player: HTMLAudioElement) {
    (this.context as AudioContext).createMediaElementSource(player).connect(this.partyTone);
  }

  /** Takes the sounds in, and starts those that go on, silently. */
  learn({ loops, hits }: Samples) {
    const buffer = (samples: Float32Array) => {
      const made = this.context.createBuffer(1, samples.length, RATE);
      made.getChannelData(0).set(samples);
      return made;
    };
    const run = (samples: Float32Array, to: AudioNode = this.effects): Loop => {
      const volume = this.volume(0, to);
      const tone = this.filter('lowpass', BRIGHT, 0.5, volume);
      const source = this.context.createBufferSource();
      source.buffer = buffer(samples);
      source.loop = true;
      source.connect(tone);
      source.start(0, Math.random() * 2);
      return { volume, tone, source };
    };
    this.loops = {
      glide: run(loops.glide),
      carve: run(loops.carve),
      scrape: run(loops.scrape),
      powder: run(loops.powder),
      wind: run(loops.wind),
      lift: run(loops.lift),
      fire: run(loops.fire),
      passing: run(loops.carve, this.side),
      rumble: run(loops.powder),
      rail: run(loops.scrape),
    };
    this.hits = Object.fromEntries(
      Object.entries(hits).map(([name, versions]) => [name, versions.map(buffer)]),
    ) as Record<HitName, AudioBuffer[]>;
  }

  private volume(value: number, to: AudioNode) {
    const gain = this.context.createGain();
    gain.gain.value = value;
    gain.connect(to);
    return gain;
  }
  private filter(type: BiquadFilterType, frequency: number, q: number, to: AudioNode) {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    filter.connect(to);
    return filter;
  }

  /** The browser puts sound to sleep when nothing happens for a while. */
  wake() {
    if (this.context.state === 'suspended') {
      void (this.context as AudioContext).resume();
    }
  }
  mute(muted: boolean) {
    this.master.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.03);
  }

  /** How loud the song is right now, 0 to 1. */
  loudness() {
    this.analyser.getByteFrequencyData(this.spectrum);
    const bands = 90; // the rest is hiss
    const sum = this.spectrum.subarray(0, bands).reduce((a, b) => a + b, 0);
    return clamp(sum / bands / 150, 0, 1);
  }

  /** Turns the music down for a moment. */
  dip(amount: number) {
    this.dipped = Math.max(this.dipped, amount);
  }

  private glide(param: AudioParam, value: number, seconds = 0.06) {
    param.setTargetAtTime(value, this.context.currentTime, seconds);
  }

  follow(scene: Scene, dt: number) {
    this.followMusic(scene, dt);
    this.followSnow(scene);
    this.followSurroundings(scene);
  }

  /** Flow opens the song up; a fall pushes it under the snow. */
  private followMusic({ flow, air, down, riding, party }: Scene, dt: number) {
    const open = 3800 + 16200 * clamp(flow * 2.2, 0, 1);
    const cutoff = !riding ? 20000 : down ? 420 : air ? 5200 : open;
    this.cutoff = damp(this.cutoff, cutoff, down ? 9 : 2.6, dt);
    this.duck = damp(this.duck, down ? 0.7 : 1, 5, dt);
    this.dipped = damp(this.dipped, 0, 5, dt);
    this.glide(this.muffle.frequency, this.cutoff);
    // close to the DJ there is only one song
    const share = 1 - smooth(0.25, 0.75, party);
    this.glide(this.music.gain, MUSIC_VOLUME * this.duck * (1 - this.dipped) * share, 0.03);
    this.glide(this.party.gain, MUSIC_VOLUME * 1.15 * party ** 1.5 * (1 - this.dipped), 0.1);
    this.glide(this.partyTone.frequency, 160 + 19000 * party ** 3, 0.1);
    this.glide(this.bass.gain, riding ? clamp(flow, 0, 1) * 4.5 : 0);
  }

  private set({ volume, tone, source }: Loop, loud: number, brightness = BRIGHT, pitch = 1) {
    this.glide(volume.gain, loud);
    this.glide(tone.frequency, brightness);
    this.glide(source.playbackRate, pitch);
  }

  /** Every speed and every way of turning has its own mix of gliding, cutting, scraping and loose snow. */
  private followSnow({ playing, riding, speed, edge, skid, deep, air, down, rail }: Scene) {
    if (!this.loops) {
      return;
    }
    const { glide, carve, scrape, powder } = this.loops;
    this.set(this.loops.rail, playing && rail ? 0.35 + 0.02 * rail : 0, 14000, 1.55 + 0.02 * rail);
    const touches = playing && riding && !air && !down ? 1 : 0;
    const moves = smooth(0.3, 5, speed);
    const fast = clamp(speed / 28, 0, 1);
    const turn = clamp(Math.abs(edge), 0, 1);
    const slides = clamp(skid, 0, 1);
    const packed = 1 - deep;
    this.set(
      glide,
      touches * moves * (0.18 + 0.75 * fast) * (0.35 + 0.65 * packed) * (1 - turn * 0.35),
      2200 + 9000 * fast,
      0.75 + 0.45 * fast,
    );
    this.set(
      carve,
      touches * moves * packed * turn ** 1.4 * (0.35 + 1.25 * fast),
      4000 + 10000 * fast,
      0.72 + 0.4 * fast + 0.12 * turn,
    );
    this.set(
      scrape,
      touches * moves * slides * (0.45 + 1.1 * fast) * (0.45 + 0.55 * packed),
      1800 + 9000 * fast * packed + 2000 * slides,
      0.75 + 0.45 * fast,
    );
    const tumbles = playing && down ? smooth(0.6, 8, speed) * 0.9 : 0;
    this.set(
      powder,
      Math.max(tumbles, touches * moves * deep * (0.5 + 0.9 * fast + 0.5 * turn)),
      900 + 5000 * fast,
      0.8 + 0.4 * fast,
    );
  }

  private followSurroundings(scene: Scene) {
    const { playing, speed, air, lift, fire, indoors, passing, storm, avalanche } = scene;
    if (!this.loops) {
      return;
    }
    const { loops } = this;
    const fast = clamp(speed / 32, 0, 1);
    const on = playing ? 1 : 0;
    const wind = (0.1 + 0.35 * storm + 1.5 * fast ** 1.7) * (air ? 1.35 : 1);
    this.set(loops.wind, on * wind * (1 - 0.85 * indoors), 500 + 6500 * fast, 0.8 + 0.6 * fast);
    this.set(loops.rumble, on * avalanche * 1.6, 250 + 1400 * avalanche, 0.42 + 0.12 * avalanche);
    this.set(loops.lift, on * lift ** 1.5 * 0.75 * (1 - 0.8 * indoors), 600 + 5000 * lift);
    this.set(loops.fire, on * fire * 0.9);
    this.set(loops.passing, on * passing.near ** 1.6 * 0.8, 1500 + 9000 * passing.near, 0.95);
    this.glide(this.side.pan, clamp(passing.side, -1, 1) * 0.8);
  }

  /** Plays a sound once, never the same version twice in a row. */
  hit(name: HitName, { volume, pitch = 1, dull = 0, delay = 0 }: Hit) {
    const versions = this.hits?.[name];
    if (!versions) {
      return;
    }
    const last = this.lastVersion[name] ?? 0;
    const next = (last + 1 + Math.floor(Math.random() * (versions.length - 1))) % versions.length;
    this.lastVersion[name] = next;
    const gain = this.volume(volume, this.effects);
    const source = this.context.createBufferSource();
    source.buffer = versions[next];
    source.playbackRate.value = pitch * (0.94 + Math.random() * 0.12);
    source.connect(dull ? this.filter('lowpass', 9000 * (1 - dull) + 500, 0.5, gain) : gain);
    source.start(this.context.currentTime + delay);
  }

  puff({ pitch, width, length, volume, delay = 0 }: Puff) {
    const start = this.context.currentTime + delay;
    const gain = this.volume(0, this.effects);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + length);
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.connect(this.filter('bandpass', pitch, width, gain));
    source.start(start, Math.random() * 2, length + 0.05);
  }

  /** A round little tone. */
  blip(pitch: number, length: number) {
    const now = this.context.currentTime;
    for (const [times, loud] of [
      [1, 0.3],
      [2, 0.08],
    ]) {
      const gain = this.volume(0, this.effects);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(loud, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + length);
      const tone = this.context.createOscillator();
      tone.frequency.value = pitch * times;
      tone.connect(gain);
      tone.start(now);
      tone.stop(now + length + 0.02);
    }
  }
}

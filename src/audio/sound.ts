import { clamp, damp } from '../math';
import { recall, remember } from '../storage';
import { type Beat, findBeat } from './beat';
import { findSongs, keepSong } from './songs';

/** What the sound follows while riding. */
export interface Ride {
  speed: number;
  edge: number;
  flow: number;
  air: boolean;
  /** tumbling in the snow */
  down: boolean;
  /** false in menus, during the countdown and while paused */
  riding: boolean;
}

const MUSIC_VOLUME = 0.72;
/** Parts of the file name that aren't part of the song's name. */
const EXTENSION = /\.[a-z0-9]+$/i;
const LABELS = /\s*[[(](official|lyric|audio|video|hd|hq)[^\])]*[\])]/gi;

const mod = (a: number, b: number) => ((a % b) + b) % b;

/**
 * Music and sound effects. Everything works without a song, and without sound at all: until the first click or key,
 * browsers don't allow any, and `mixer` is missing.
 */
export class Sound {
  /** the song's name, or empty */
  name = '';
  muted = recall('mute') === '1';
  onchange = () => {};
  private player = new Audio();
  private tempo: Beat = { bpm: 118, phase: 0 };
  private mixer?: Mixer;
  /** seconds, for a beat without a song */
  private clock = 0;
  private level = 0;

  get bpm() {
    return this.tempo.bpm;
  }
  get playing() {
    return !!this.player.src && !this.player.paused;
  }

  // --- the song ---

  async findSong() {
    for await (const song of findSongs()) {
      try {
        return await this.use(song.data, song.name, false);
      } catch {
        // not playable: try the next one
      }
    }
  }

  /** Changes the song. Throws if the file can't be played. */
  async use(file: Blob, name: string, keep = true) {
    this.tempo = await findTempo(file);
    this.name = name.replace(EXTENSION, '').replace(LABELS, '');
    const { player } = this;
    const wasPlaying = this.playing;
    if (player.src) {
      URL.revokeObjectURL(player.src);
    }
    player.src = URL.createObjectURL(file);
    player.loop = true;
    if (wasPlaying || this.mixer) {
      this.play();
    }
    if (keep) {
      keepSong(file);
    }
    this.onchange();
  }

  /** Call on every click and key press, since browsers only allow sound after one. */
  start() {
    if (this.mixer) {
      this.mixer.wake();
      return;
    }
    this.mixer = new Mixer(this.player, this.muted);
    this.play();
  }

  private play() {
    if (this.player.src) {
      this.player.play().catch(() => {}); // not allowed yet; the next click tries again
    }
  }

  restart() {
    this.clock = 0;
    this.player.currentTime = 0;
    this.play();
  }

  toggle() {
    this.muted = !this.muted;
    remember('mute', this.muted ? '1' : '0');
    this.mixer?.mute(this.muted);
  }

  /** 0 to 1, peaking on each beat of the song. Without one it runs silently on its own clock. */
  beat(dt: number) {
    this.clock += dt;
    const time = this.playing ? this.player.currentTime - 0.02 : this.clock;
    const sinceBeat = mod((time - this.tempo.phase) / (60 / this.bpm), 1);
    const loudness = this.playing && this.mixer ? this.mixer.loudness() : 0.7;
    this.level = damp(this.level, loudness, 4, dt);
    return Math.exp(-sinceBeat * 4.2) * this.level;
  }

  mix(ride: Ride, dt: number) {
    this.mixer?.follow(ride, dt);
  }

  // --- effects ---

  /** Hand claps for gates and tricks, nudged onto the song's next sixteenth. */
  clap(times = 1) {
    const sixteenth = 60 / this.bpm / 4;
    const time = this.playing ? this.player.currentTime : this.clock;
    let wait = mod(sixteenth - mod(time - this.tempo.phase, sixteenth), sixteenth);
    if (wait > sixteenth * 0.8) {
      wait = 0; // the last one only just passed
    }
    for (let i = 0; i < times; i++) {
      // several hands, never quite together
      for (const [late, volume] of [
        [0, 0.3],
        [0.011, 0.375],
        [0.023, 0.5625],
      ]) {
        this.mixer?.puff({
          pitch: 1250 + Math.random() * 500,
          width: 1.3,
          length: 0.13,
          volume,
          delay: wait + i * sixteenth * 2 + late + Math.random() * 0.003,
        });
      }
    }
  }
  /** Something heavy meets the snow; `force` 0 to 1. */
  thump(force: number) {
    this.mixer?.drum(0.65 * clamp(force, 0.15, 1));
    this.mixer?.puff({
      pitch: 700,
      width: 0.4,
      length: 0.34,
      volume: 0.5 * clamp(force, 0.2, 1),
      type: 'lowpass',
    });
  }
  whoosh() {
    this.mixer?.puff({ pitch: 900, width: 0.6, length: 0.4, volume: 0.22 });
  }
  tick() {
    this.mixer?.puff({ pitch: 3200, width: 3, length: 0.035, volume: 0.22 });
  }
  crash() {
    this.thump(1);
    this.mixer?.puff({ pitch: 420, width: 0.3, length: 0.9, volume: 0.7, type: 'lowpass' });
    this.mixer?.puff({ pitch: 2200, width: 0.5, length: 0.5, volume: 0.25, delay: 0.07 });
  }
}

async function findTempo(file: Blob) {
  const song = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(song.length);
  for (let channel = 0; channel < song.numberOfChannels; channel++) {
    const samples = song.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      mono[i] += samples[i] / song.numberOfChannels;
    }
  }
  return findBeat(mono, song.sampleRate);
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
  type?: BiquadFilterType;
  /** seconds from now */
  delay?: number;
}

/**
 * The sound studio. The song goes through a low-pass filter and a bass boost; wind, carving and effects are made
 * from noise. All of it ends in one volume knob and a compressor.
 */
class Mixer {
  private context = new AudioContext({ latencyHint: 'interactive' });
  private master: GainNode;
  private music: GainNode;
  private effects: GainNode;
  private bass: BiquadFilterNode;
  private muffle: BiquadFilterNode;
  private analyser: AnalyserNode;
  private spectrum = new Uint8Array(256);
  private noise: AudioBuffer;
  private wind: { filter: BiquadFilterNode; volume: GainNode };
  private carve: { filter: BiquadFilterNode; volume: GainNode };
  /** where the muffling starts, in Hz, and how far the music is turned down in a fall */
  private cutoff = 20000;
  private duck = 1;

  constructor(player: HTMLAudioElement, muted: boolean) {
    const { context } = this;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.ratio.value = 3;
    compressor.connect(context.destination);
    this.master = this.volume(muted ? 0 : 1, compressor);
    this.music = this.volume(MUSIC_VOLUME, this.master);
    this.effects = this.volume(0.9, this.master);
    this.bass = this.filter('lowshelf', 130, 1, this.music);
    this.muffle = this.filter('lowpass', this.cutoff, 0.6, this.bass);
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.55;
    const song = context.createMediaElementSource(player);
    song.connect(this.muffle);
    song.connect(this.analyser);

    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
    this.wind = this.noiseLoop(400, 0.5);
    this.carve = this.noiseLoop(1800, 0.7);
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
  private noiseSource(to: AudioNode) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.connect(to);
    return source;
  }
  /** Noise that never stops; it starts silent. */
  private noiseLoop(pitch: number, width: number) {
    const volume = this.volume(0, this.effects);
    const filter = this.filter('bandpass', pitch, width, volume);
    const source = this.noiseSource(filter);
    source.loop = true;
    source.start(0, Math.random() * 2);
    return { filter, volume };
  }

  /** The browser puts sound to sleep when nothing happens for a while. */
  wake() {
    if (this.context.state === 'suspended') {
      void this.context.resume();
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

  /** Flow opens the song up; a fall pushes it under the snow. Speed brings wind, and edges bring a carving sound. */
  follow({ speed, edge, flow, air, down, riding }: Ride, dt: number) {
    const glide = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, this.context.currentTime, 0.06);
    const open = 3800 + 16200 * clamp(flow * 2.2, 0, 1);
    const cutoff = !riding ? 20000 : down ? 420 : air ? 5200 : open;
    this.cutoff = damp(this.cutoff, cutoff, down ? 9 : 2.6, dt);
    this.duck = damp(this.duck, down ? 0.7 : 1, 5, dt);
    glide(this.muffle.frequency, this.cutoff);
    glide(this.music.gain, MUSIC_VOLUME * this.duck);
    glide(this.bass.gain, riding ? clamp(flow, 0, 1) * 4.5 : 0);

    const fast = riding ? clamp(speed / 34, 0, 1) : 0;
    const turn = Math.abs(edge);
    glide(this.wind.volume.gain, 0.012 + fast * fast * 0.34 * (air ? 1.25 : 1));
    glide(this.wind.filter.frequency, 260 + fast * 900);
    const onSnow = riding && !air;
    glide(this.carve.volume.gain, onSnow ? fast * 0.05 + turn * fast * 0.42 + (down ? 0.2 : 0) : 0);
    glide(this.carve.filter.frequency, 1300 + turn * 1500 + fast * 700);
  }

  puff({ pitch, width, length, volume, type = 'bandpass', delay = 0 }: Puff) {
    const start = this.context.currentTime + delay;
    const gain = this.volume(0, this.effects);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + length);
    const source = this.noiseSource(this.filter(type, pitch, width, gain));
    source.start(start, Math.random() * 2, length + 0.05);
  }

  /** A low tone that drops, like a kick drum. */
  drum(volume: number) {
    const now = this.context.currentTime;
    const gain = this.volume(0, this.effects);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    const tone = this.context.createOscillator();
    tone.frequency.setValueAtTime(105, now);
    tone.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    tone.connect(gain);
    tone.start(now);
    tone.stop(now + 0.3);
  }
}

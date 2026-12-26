import { clamp, damp } from '../math';
import { recall, remember } from '../storage';
import { type Beat, findBeat } from './beat';
import { Mixer, type Scene } from './mixer';
import type { Samples } from './samples';
import { findPartySong, findSongs, keepSong } from './songs';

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
  /** what the DJ on the summit plays, once `findPartySong` has found something */
  private party?: { player: HTMLAudioElement; tempo: Beat };
  private mixer?: Mixer;
  private samples = loadSamples();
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

  async findPartySong() {
    const song = await findPartySong();
    if (!song) {
      return; // then the DJ plays the same song as everyone else
    }
    try {
      // a few minutes are enough to find the beat, and long mixes would take a while
      const tempo = await findTempo(song.data.slice(0, 5e6));
      const player = new Audio(URL.createObjectURL(song.data));
      player.loop = true;
      this.party = { player, tempo };
      this.mixer?.playParty(player);
    } catch {
      // not playable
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
    const mixer = new Mixer(new AudioContext({ latencyHint: 'interactive' }), this.muted);
    mixer.playSong(this.player);
    if (this.party) {
      mixer.playParty(this.party.player);
    }
    void this.samples.then((samples) => mixer.learn(samples));
    this.mixer = mixer;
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
    const loudness = this.playing && this.mixer ? this.mixer.loudness() : 0.7;
    this.level = damp(this.level, loudness, 4, dt);
    return pulse(this.playing ? this.player.currentTime : this.clock, this.tempo) * this.level;
  }
  /** The beat on the summit, where the DJ plays a song of their own. */
  partyBeat(beat: number) {
    const { party } = this;
    return party && !party.player.paused ? pulse(party.player.currentTime, party.tempo) * 0.85 : beat;
  }

  /** Call every frame. */
  mix(scene: Scene, dt: number) {
    this.mixer?.follow(this.party ? scene : { ...scene, party: 0 }, dt);
    if (this.party && this.mixer) {
      const { player } = this.party;
      if (scene.party > 0.02 && player.paused) {
        player.play().catch(() => {});
      } else if (scene.party <= 0.01 && !player.paused) {
        player.pause();
      }
    }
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
  /** The skis leave the snow; `power` 0 to 1. */
  jump(power: number) {
    this.mixer?.hit('jump', { volume: 0.4 + 0.5 * power, pitch: 1.1 - 0.2 * power });
  }
  /** Back on the snow. `force` 0 to 1, `deep` 0 on a run to 1 in loose snow, and `clean` if the skis went straight. */
  land(force: number, deep: number, clean: boolean) {
    const { mixer } = this;
    const hard = clamp(force, 0, 1);
    mixer?.hit('land', { volume: 0.22 + 0.85 * hard, pitch: 1.25 - 0.35 * hard, dull: deep * 0.75 });
    if (hard > 0.3) {
      mixer?.hit('clack', { volume: 0.25 * hard * (1 - deep * 0.7), pitch: 0.85, delay: 0.012 });
    }
    if (!clean) {
      mixer?.hit('skate', { volume: 0.8, pitch: 0.8, delay: 0.04 });
    }
    mixer?.dip(hard * 0.35);
  }
  /** The fall begins, and the skis come off. */
  crash() {
    const { mixer } = this;
    mixer?.hit('land', { volume: 1, pitch: 0.8, dull: 0.25 });
    mixer?.hit('body', { volume: 0.9, delay: 0.05 });
    for (const [delay, volume] of [
      [0.03, 0.7],
      [0.12, 0.5],
      [0.31, 0.3],
    ]) {
      mixer?.hit('clack', { volume, delay });
    }
    mixer?.dip(0.5);
  }
  /** Part of a falling body hits the snow; `force` 0 to 1. */
  thud(force: number) {
    this.mixer?.hit('body', { volume: 0.25 + 0.75 * clamp(force, 0, 1), pitch: 1.2 - 0.35 * force });
  }
  /** A foot comes down. `deep` as in `land`. */
  step(onWood: boolean, fast: boolean, deep = 0) {
    this.mixer?.hit(onWood ? 'knock' : 'step', {
      volume: (onWood ? 0.45 : 0.6) * (fast ? 1.35 : 1),
      dull: deep * 0.5,
    });
  }
  /** One push on the skis, with a pole. */
  skate() {
    this.mixer?.hit('pole', { volume: 0.4 });
    this.mixer?.hit('skate', { volume: 0.42, delay: 0.05 });
  }
  /** Half a turn or half a flip in the air. */
  swoosh(fast: number) {
    this.mixer?.hit('swoosh', { volume: 0.25 + 0.4 * clamp(fast, 0, 1), pitch: 0.85 + 0.35 * fast });
  }
  grab() {
    this.mixer?.hit('grab', { volume: 0.6 });
  }
  /** The skis land on a rail or a box; `force` 0 to 1. */
  clank(force: number) {
    this.mixer?.hit('wheels', { volume: 0.35 + 0.4 * force, pitch: 1.7 });
    this.mixer?.hit('clack', { volume: 0.3 + 0.4 * force, pitch: 1.35, delay: 0.01 });
  }
  /** A binding closes or opens. */
  click() {
    this.mixer?.hit('clack', { volume: 0.55, pitch: 1.1 });
  }
  /** The chair passes a tower. */
  wheels() {
    this.mixer?.hit('wheels', { volume: 0.5 });
  }
  sitDown() {
    this.mixer?.hit('seat', { volume: 0.6 });
  }
  /** The door of the lodge; `near` 0 to 1. */
  door(near: number) {
    this.mixer?.hit('door', { volume: 0.5 * near });
  }
  /** Three, two, one, and go. */
  count(isGo: boolean) {
    this.mixer?.blip(isGo ? 880 : 440, isGo ? 0.5 : 0.16);
  }
  tick() {
    this.mixer?.puff({ pitch: 3200, width: 3, length: 0.035, volume: 0.22 });
  }
}

/** Makes the sounds on another thread. Without one there is only music. */
function loadSamples() {
  return new Promise<Samples>((resolve) => {
    const worker = new Worker(new URL('./samples-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Samples>) => {
      worker.terminate();
      resolve(data);
    };
  });
}

/** 1 on every beat, falling until the next. */
function pulse(time: number, { bpm, phase }: Beat) {
  return Math.exp(-4.2 * mod((time - 0.02 - phase) / (60 / bpm), 1));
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

import './style.css';
import type * as THREE from 'three';
import { clamp } from '../math';
import { type Loadout, type Slot, saveGear } from '../skier/gear';
import type { SkyKey, WeatherKey } from '../world/looks';
import type { Mountain } from '../world/mountain';
import { PISTES } from '../world/pistes';
import {
  allScreens,
  escapeHtml,
  gearSlots,
  type Hint,
  hintText,
  mapCard,
  mapLines,
  number,
  pisteCard,
  promptButton,
  type Result,
  resultCard,
  skyName,
} from './html';
import { drawMap } from './piste-map';

export type Screen = 'menu' | 'gear' | 'hud' | 'pause' | 'map' | 'none';

export type { Hint };

/** Metres from the camera to someone you can still hear. */
const HEARD_FROM = 9;

/** Something the player can do right now. */
export interface Action {
  key: string;
  label: string;
  /** where in the world it is written; otherwise at the bottom of the screen */
  at?: THREE.Vector3;
  run(): void;
}

/** What the player can ask for by clicking. */
export interface UiEvents {
  select(piste: number): void;
  ride(piste: number): void;
  /** start on foot by the lodge */
  village(): void;
  sky(sky: SkyKey): void;
  weather(weather: WeatherKey): void;
  /** the next time of day */
  nextSky(): void;
  /** leave the gear room or the map */
  back(): void;
  screen(screen: Screen): void;
  gear(gear: Loadout): void;
  song(file: File): void;
  mute(): void;
  resume(): void;
  restart(): void;
  /** the mouse moved over a button, or a choice was made */
  tick(): void;
}

const find = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const findAll = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const onClick = (selector: string, action: () => void) => {
  find(selector).onclick = action;
};

/** Everything drawn on top of the mountain. */
export class UI {
  /** the chosen run */
  sel = 0;
  private screen: Screen = 'none';
  private map;
  private actions: Action[] = [];
  private shownActions = '';
  private shownHint = '';
  private speaker?: THREE.Vector3;
  private saysTimer = 0;
  private toastTimer = 0;
  /** what the numbers show now, to change the page only when needed */
  private shown = { score: '', speed: '', mult: '' };

  constructor(
    private on: UiEvents,
    private gear: Loadout,
    private mountain: Mountain,
  ) {
    find('#ui').innerHTML = allScreens();
    this.map = drawMap(mountain, 110, 300);
    find('#route').innerHTML =
      `${mapLines(this.map)}<circle id="dot" r="6" fill="#f4553a" stroke="#fff6e6" stroke-width="2.5"/>`;
    this.showPistes();
    this.showGear();
    onClick('#b-gear', () => on.screen('gear'));
    onClick('#b-done', () => on.back());
    onClick('#b-village', () => on.village());
    onClick('#b-sky', () => on.nextSky());
    onClick('#b-mute', () => on.mute());
    onClick('#p-go', () => on.resume());
    onClick('#p-re', () => on.restart());
    onClick('#p-map', () => on.screen('map'));
    onClick('#p-menu', () => on.screen('menu'));
    this.acceptSongs();
    for (const button of findAll('button')) {
      button.addEventListener('pointerenter', () => on.tick());
    }
  }

  /** From the file picker, or dropped anywhere on the window. */
  private acceptSongs() {
    const input = find<HTMLInputElement>('#song');
    const use = (files?: FileList | null) => {
      if (files?.[0]) {
        this.on.song(files[0]);
      }
    };
    input.onchange = () => {
      use(input.files);
      input.value = ''; // so the same file can be chosen again
    };
    // every element inside the window sends its own enter and leave, so count them
    let depth = 0;
    const show = () => find('#drop').classList.toggle('on', depth > 0);
    addEventListener('dragover', (e) => e.preventDefault());
    addEventListener('dragenter', (e) => {
      e.preventDefault();
      depth++;
      show();
    });
    addEventListener('dragleave', () => {
      depth--;
      show();
    });
    addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      show();
      use(e.dataTransfer?.files);
    });
  }

  // --- screens ---

  show(screen: Screen) {
    this.screen = screen;
    for (const id of ['menu', 'gear', 'hud', 'pause', 'map']) {
      const isBehindPause = id === 'hud' && screen === 'pause';
      find(`#${id}`).classList.toggle('on', id === screen || isBehindPause);
    }
    if (screen === 'menu') {
      this.showPistes();
    }
  }

  /** The curtain between places, with a progress bar. Resolves when it is closed. */
  wipe(closed: boolean, progress = 0) {
    const curtain = find('#wipe');
    curtain.classList.toggle('off', !closed);
    curtain.style.setProperty('--p', String(progress));
    curtain.style.pointerEvents = closed ? 'auto' : 'none';
    return new Promise<void>((done) => setTimeout(done, closed ? 460 : 0));
  }

  /** A message at the bottom of the screen. */
  toast(text: string) {
    const toast = find('#toast');
    toast.textContent = text;
    toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove('on'), 3600);
  }

  // --- menu ---

  private showPistes() {
    const map = drawMap(this.mountain, 110, 200);
    find('.runs').innerHTML = PISTES.map((piste, i) => pisteCard(piste, i, i === this.sel, map)).join('');
    findAll('.run').forEach((card, i) => {
      card.onclick = () => {
        this.mark(i);
        this.on.ride(i);
      };
    });
  }
  private mark(piste: number) {
    this.sel = piste;
    findAll('.run').forEach((card, i) => {
      card.classList.toggle('sel', i === piste);
    });
  }
  /** Chooses a run without riding it; past the last one comes the first. */
  select(piste: number) {
    this.mark((piste + PISTES.length) % PISTES.length);
    this.on.select(this.sel);
    this.on.tick();
  }
  /** The time of day, on the menu button and on the map. */
  showSky(sky: SkyKey, weather: WeatherKey) {
    find('#b-sky').textContent = `Ride at ${skyName(sky).toLowerCase()}`;
    find('#map').innerHTML = mapCard(drawMap(this.mountain, 220, 420), sky, weather);
    onClick('#m-close', () => this.on.back());
    for (const button of findAll('#map [data-sky]')) {
      button.onclick = () => this.on.sky(button.dataset.sky as SkyKey);
    }
    for (const button of findAll('#map [data-weather]')) {
      button.onclick = () => this.on.weather(button.dataset.weather as WeatherKey);
    }
    for (const button of findAll('#map [data-go]')) {
      const { go } = button.dataset;
      button.onclick = () => (go === 'village' ? this.on.village() : this.on.ride(Number(go)));
    }
  }
  showMute(muted: boolean) {
    find('#b-mute').textContent = muted ? 'Sound off' : 'Sound on';
  }
  song(name: string) {
    const label = find('#songname');
    label.title = name;
    label.textContent = name || 'Add your song';
  }
  /** The title swells to the music, and the flow bar pulses. */
  beat(beat: number, time: number) {
    if (this.screen === 'menu') {
      findAll('#menu h1 span').forEach((word, i) => {
        const weight = 30 + 16 * Math.sin(time * 0.9 + i * 1.9) + beat * 34 * (i === 1 ? -0.6 : 1);
        word.style.setProperty('--w', weight.toFixed(1));
      });
    } else if (this.screen === 'hud') {
      find('#flow').style.setProperty('--beat', beat.toFixed(3));
    }
  }

  // --- gear ---

  private showGear() {
    find('#slots').innerHTML = gearSlots(this.gear);
    for (const button of findAll('#slots button')) {
      button.onclick = () => this.wear(button.dataset.k as Slot, Number(button.dataset.i));
    }
  }
  /** Puts on something else, and remembers it. */
  change(slot: Slot, option: number) {
    this.gear = { ...this.gear, [slot]: option };
    saveGear(this.gear);
    this.on.gear(this.gear);
    this.on.tick();
    this.showGear();
  }
  private wear(slot: Slot, option: number) {
    this.change(slot, option);
    find(`#slots [data-k=${slot}][data-i="${option}"]`).focus({ preventScroll: true });
  }

  // --- riding ---

  begin() {
    find('#pops').innerHTML = '';
    this.hideResult();
  }
  /** One thing to try, in the same lettering as the score. */
  hint(hint: Hint | null) {
    const now = hint ? hintText(hint) : '';
    if (now !== this.shownHint) {
      this.shownHint = now;
      find('#hint').innerHTML = now;
    }
  }

  count(text: string) {
    const count = find('#count');
    if (count.textContent === text) {
      return;
    }
    count.textContent = text;
    if (text) {
      count.animate(
        [
          { transform: 'scale(1.35)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 230, easing: 'cubic-bezier(.2,1.5,.4,1)' },
      );
    }
  }

  /** A short message in the middle: a trick, a gate, a fall. At most three at a time. */
  pop(title: string, detail = '', style = '') {
    const pops = find('#pops');
    while (pops.children.length > 2) {
      pops.firstChild!.remove();
    }
    const pop = document.createElement('div');
    pop.className = `pop show ${style}`;
    pop.innerHTML = escapeHtml(title) + (detail ? `<small>${escapeHtml(detail)}</small>` : '');
    pops.append(pop);
    setTimeout(() => pop.remove(), 1500);
  }

  /** The numbers while skiing. Without a `score` only the speed is shown, and without a `speed` nothing. */
  hud(now: { score?: number; mult?: number; flow?: number; kmh?: number }) {
    const hud = find('#hud');
    hud.classList.toggle('scoring', now.score !== undefined);
    hud.classList.toggle('moving', now.kmh !== undefined);
    if (now.score !== undefined) {
      this.write('score', '#score .show', number(Math.round(now.score)));
      this.write('mult', '#flow b', `x${now.mult}`);
      find('#flow').style.setProperty('--f', now.flow!.toFixed(3));
    }
    if (now.kmh !== undefined) {
      this.write('speed', '#speed span', String(Math.round(now.kmh)));
    }
  }
  /** Moves the dot on the map. */
  youAreHere(x: number, s: number) {
    const [px, py] = this.map.at(x, s);
    find('#dot').setAttribute('transform', `translate(${px.toFixed(1)} ${py.toFixed(1)})`);
  }
  private write(what: keyof typeof this.shown, selector: string, text: string) {
    if (this.shown[what] !== text) {
      this.shown[what] = text;
      find(selector).textContent = text;
    }
  }

  /** What the player can do here: written on the thing itself, or at the bottom of the screen. */
  prompt(actions: Action[], cam: THREE.Camera) {
    this.actions = actions;
    const now = actions.map(promptButton).join('');
    if (now !== this.shownActions) {
      this.shownActions = now;
      find('#prompt').innerHTML = now;
      for (const button of findAll('#prompt button')) {
        button.onclick = () => {
          this.act(button.dataset.key!);
          button.blur();
        };
      }
    }
    findAll('#prompt button').forEach((button, i) => {
      this.pin(button, actions[i].at, cam);
    });
    const isFar = !!this.speaker && this.speaker.distanceTo(cam.position) > HEARD_FROM;
    find('#says').classList.toggle('on', !!this.speaker && !isFar);
    this.pin(find('#says'), this.speaker, cam);
  }
  /** Writes something at a place in the world, but always on the screen. */
  private pin(element: HTMLElement, at: THREE.Vector3 | undefined, cam: THREE.Camera) {
    element.classList.toggle('pinned', !!at);
    if (!at) {
      element.style.translate = '';
      return;
    }
    const { x, y, z } = at.clone().project(cam);
    const behind = z > 1;
    const px = clamp(behind ? 0.5 : x / 2 + 0.5, 0.16, 0.84) * innerWidth;
    const py = clamp(behind ? 0.7 : 0.5 - y / 2, 0.12, 0.8) * innerHeight;
    element.style.translate = `calc(${px.toFixed(1)}px - 50%) calc(${py.toFixed(1)}px - 100%)`;
  }
  /** Does what a key stands for right now. Returns false if it stands for nothing. */
  act(key: string) {
    const action = this.actions.find((one) => one.key === key);
    action?.run();
    return !!action;
  }

  /** Someone talks to the player; `at` is above their head. */
  says(name: string, line: string, at: THREE.Vector3) {
    this.speaker = at;
    const says = find('#says');
    says.innerHTML = `<b>${escapeHtml(name)}</b> ${escapeHtml(line)}`;
    clearTimeout(this.saysTimer);
    this.saysTimer = window.setTimeout(() => (this.speaker = undefined), 2200 + line.length * 55);
  }

  /** The results stay beside the game; it goes on meanwhile. */
  result(result: Result) {
    find('#result').innerHTML = resultCard(result);
    find('#result').classList.add('on');
    onClick('#r-ok', () => this.hideResult());
    onClick('#r-re', () => this.on.restart());
  }
  hideResult() {
    find('#result').classList.remove('on');
  }
  get showsResult() {
    return find('#result').classList.contains('on');
  }
}

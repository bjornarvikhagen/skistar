import './style.css';
import { type Loadout, type Slot, saveGear } from '../skier/gear';
import { TRACKS, type TrackDef } from '../world/track';
import { allScreens, escapeHtml, gearSlots, number, type Result, resultCard, trackCard } from './html';
import { drawRoute, type Route } from './route';

export type Screen = 'menu' | 'gear' | 'hud' | 'pause' | 'result' | 'none';

/** What the player can ask for by clicking. */
export interface UiEvents {
  select(track: number): void;
  ride(track: number): void;
  screen(screen: Screen): void;
  gear(gear: Loadout): void;
  song(file: File): void;
  mute(): void;
  resume(): void;
  restart(): void;
  next(): void;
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
  /** the chosen track */
  sel = 0;
  private screen: Screen = 'none';
  private route!: Route;
  private toastTimer = 0;
  /** what the numbers show now, to change the page only when needed */
  private shown = { score: '', speed: '', mult: '' };

  constructor(
    private on: UiEvents,
    private gear: Loadout,
  ) {
    find('#ui').innerHTML = allScreens();
    this.showTracks();
    this.showGear();
    onClick('#b-gear', () => on.screen('gear'));
    onClick('#b-done', () => on.screen('menu'));
    onClick('#b-mute', () => on.mute());
    onClick('#p-go', () => on.resume());
    onClick('#p-re', () => on.restart());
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
    for (const id of ['menu', 'gear', 'hud', 'pause', 'result']) {
      const isBehindPause = id === 'hud' && screen === 'pause';
      find(`#${id}`).classList.toggle('on', id === screen || isBehindPause);
    }
    if (screen === 'menu') {
      this.showTracks();
    }
  }

  /** The curtain between tracks, with a progress bar. Resolves when it is closed. */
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

  private showTracks() {
    find('.runs').innerHTML = TRACKS.map((track, i) => trackCard(track, i, i === this.sel)).join('');
    findAll('.run').forEach((card, i) => {
      card.onclick = () => {
        this.mark(i);
        this.on.ride(i);
      };
    });
  }
  private mark(track: number) {
    this.sel = track;
    findAll('.run').forEach((card, i) => {
      card.classList.toggle('sel', i === track);
    });
  }
  /** Chooses a track without riding it; past the last one comes the first. */
  select(track: number) {
    this.mark((track + TRACKS.length) % TRACKS.length);
    this.on.select(this.sel);
    this.on.tick();
  }
  showMute(muted: boolean) {
    find('#b-mute').textContent = muted ? 'Sound off' : 'Sound on';
  }
  song(name: string) {
    const short = name.length > 34 ? `${name.slice(0, 32)}…` : name;
    find('#songname').textContent = short || 'Add your song';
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
  private wear(slot: Slot, option: number) {
    this.gear = { ...this.gear, [slot]: option };
    saveGear(this.gear);
    this.on.gear(this.gear);
    this.on.tick();
    this.showGear();
    find(`#slots [data-k=${slot}][data-i="${option}"]`).focus({ preventScroll: true });
  }

  // --- riding ---

  begin(track: TrackDef, help: boolean) {
    this.route = drawRoute(track, 70, 300);
    find('#route path').setAttribute('d', this.route.path);
    find('#help').classList.toggle('off', !help);
    find('#pops').innerHTML = '';
  }
  hideHelp() {
    find('#help').classList.add('off');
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

  hud(score: number, mult: number, flow: number, kmh: number, progress: number) {
    this.write('score', '#score .show', number(Math.round(score)));
    this.write('speed', '#speed span', String(Math.round(kmh)));
    this.write('mult', '#flow b', `x${mult}`);
    find('#flow').style.setProperty('--f', flow.toFixed(3));
    const map = find('#route').getBoundingClientRect();
    const [x, y] = this.route.at(Math.min(1, Math.max(0, progress)));
    find('#dot').style.transform =
      `translate(${map.left + (x / 70) * map.width}px,${map.top + (y / 300) * map.height}px)`;
  }
  private write(what: keyof typeof this.shown, selector: string, text: string) {
    if (this.shown[what] !== text) {
      this.shown[what] = text;
      find(selector).textContent = text;
    }
  }

  result(result: Result) {
    find('#result').innerHTML = resultCard(result);
    onClick('#r-re', () => this.on.restart());
    onClick('#r-menu', () => this.on.screen('menu'));
    if (!result.isLastTrack) {
      onClick('#r-next', () => this.on.next());
    }
    find('#r-re').focus();
  }
}

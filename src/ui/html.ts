/** The pages of the interface as HTML. What the buttons do is in `ui.ts`. */
import { GEAR, type Loadout, pick, SLOTS, type Slot } from '../skier/gear';
import { bestScore } from '../storage';
import { medalsFor, type TrackDef } from '../world/track';
import { drawRoute } from './route';

export interface Result {
  score: number;
  best: number;
  isBest: boolean;
  /** 0 to 3 */
  medals: number;
  isLastTrack: boolean;
  rows: [label: string, value: string][];
}

const MEDALS = ['', 'Bronze', 'Silver', 'Gold'];
const MEDAL_COLOURS = ['', '#e39a68', '#cfd9e2', '#ffc22e'];
const VERDICTS = ['Down in one piece', 'Lovely', 'Smitten', 'Total ski$tar'];

export const number = (n: number) => n.toLocaleString('en');
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const keys = (...names: string[]) => names.map((name) => `<kbd>${name}</kbd>`).join(' ');

/** Everything, once. Screens are shown and hidden with the class `on`. */
export const allScreens = () => /* html */ `
  <section class="screen" id="menu">
    <h1 class="show"><span>ski</span><span>$tar</span></h1>
    <div class="top">
      <button class="pill" id="b-gear">Gear</button>
      <label class="pill" tabindex="0">
        <span id="songname">Add your song</span>
        <input id="song" type="file" accept="audio/*" hidden>
      </label>
      <button class="pill" id="b-mute"></button>
    </div>
    <div class="runs"></div>
  </section>

  <section class="screen" id="gear">
    <div class="panel">
      <h2 class="show">Gear</h2>
      <div id="slots"></div>
      <button class="pill go" id="b-done">Looks good</button>
    </div>
  </section>

  <section class="screen" id="hud">
    <svg id="route" viewBox="0 0 70 300" preserveAspectRatio="none">
      <path fill="none" stroke="#fff6e6" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg>
    <svg id="dot" style="left:0;top:0;width:22px;height:22px;overflow:visible">
      <circle r="9" fill="#f4553a" stroke="#fff6e6" stroke-width="4"/>
    </svg>
    <div id="score">
      <div class="show">0</div>
      <div id="flow"><i></i><b class="show">x1</b></div>
    </div>
    <div id="pops"></div>
    <div id="speed" class="show"><span>0</span><small>km/h</small></div>
    <div id="count" class="show"></div>
    <div id="help">
      <span>${keys('←', '→')} carve, spin in the air</span>
      <span>${keys('Space')} hold, release to jump</span>
      <span>${keys('↑')} tuck, front flip</span>
      <span>${keys('↓')} brake, back flip</span>
      <span>${keys('Shift')} grab</span>
    </div>
  </section>

  <section class="screen" id="pause">
    <div class="card">
      <h2 class="show">Paused</h2>
      <p style="margin:14px 0 22px">The mountain will wait.</p>
      <div class="row">
        <button class="pill go" id="p-go">Keep skiing</button>
        <button class="pill" id="p-re">Start over</button>
        <button class="pill" id="p-menu">Menu</button>
      </div>
    </div>
  </section>

  <section class="screen" id="result"></section>
  <div id="drop" class="show">Drop your song</div>
  <div id="toast" role="status"></div>
  <div id="wipe"><div><b class="show">ski$tar</b><i></i></div></div>`;

export function trackCard(track: TrackDef, index: number, isSelected: boolean) {
  const best = bestScore(track.id);
  const medals = medalsFor(track, best);
  const facts = `${track.level}, ${(track.length / 1000).toFixed(1)} km`;
  const medal = medals ? `, ${MEDALS[medals].toLowerCase()}` : '';
  return /* html */ `
    <button class="run${isSelected ? ' sel' : ''}" data-i="${index}">
      <svg viewBox="0 0 74 200" aria-hidden="true">
        <path d="${drawRoute(track, 74, 200).path}" fill="none" stroke="${index === 1 ? '#ffc22e' : '#fff6e6'}" stroke-width="9" stroke-linecap="round"/>
      </svg>
      <span>
        <span class="show" style="display:block">${track.name}</span>
        <small>${facts}${best ? `. Best ${number(best)}${medal}` : ''}</small>
      </span>
      <span class="foot"><p>${track.blurb}</p><span class="start">Ride</span></span>
    </button>`;
}

export function gearSlot(slot: Slot, label: string, gear: Loadout) {
  const { name, stats, note } = pick(slot, gear[slot]);
  const swatches = GEAR[slot].map((_, i) => gearSwatch(slot, i, i === gear[slot]));
  const stat = (what: string, value: number) => `<span>${what}</span><i style="--v:${value}"></i>`;
  return /* html */ `
    <div class="slot">
      <div>${label}<span>${name}</span></div>
      <div class="sw">${swatches.join('')}</div>
      ${
        stats
          ? `<div class="stats">${stat('Speed', stats.speed)}${stat('Turning', stats.turn)}${stat('Pop', stats.pop)}</div>
             <small>${note}</small>`
          : ''
      }
    </div>`;
}

function gearSwatch(slot: Slot, option: number, isWorn: boolean) {
  const { name, colours } = pick(slot, option);
  const [a, b, c = b] = colours;
  const stripes = `linear-gradient(135deg,${a} 56%,${b} 56% 80%,${c} 80%)`;
  return `<button aria-pressed="${isWorn}" aria-label="${name}" title="${name}" data-k="${slot}" data-i="${option}" style="background-image:${stripes}"></button>`;
}

export const gearSlots = (gear: Loadout) =>
  SLOTS.map(([slot, label]) => gearSlot(slot, label, gear)).join('');

export function resultCard({ score, best, isBest, medals, isLastTrack, rows }: Result) {
  const medal = `<div class="medal" style="--m:${MEDAL_COLOURS[medals]}">${MEDALS[medals]}</div>`;
  return /* html */ `
    <div class="card">
      ${medals ? medal : ''}
      <h2 class="show">${VERDICTS[medals]}</h2>
      <div class="big show">${number(score)}</div>
      <p>${isBest ? 'Your best yet.' : `Your best is ${number(best)}.`}</p>
      <dl>${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>
      <div class="row">
        <button class="pill go" id="r-re">Again</button>
        ${isLastTrack ? '' : '<button class="pill" id="r-next">Next run</button>'}
        <button class="pill" id="r-menu">Menu</button>
      </div>
    </div>`;
}

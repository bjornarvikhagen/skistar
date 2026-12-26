/** The pages of the interface as HTML. What the buttons do is in `ui.ts`. */
import { GEAR, type Loadout, pick, SLOTS, type Slot } from '../skier/gear';
import { bestScore } from '../storage';
import { SKIES, type SkyKey, WEATHERS, type WeatherKey } from '../world/looks';
import { LENGTH, medalsFor, PARK, PISTES, type PisteDef } from '../world/pistes';
import type { PisteMap } from './piste-map';

export interface Result {
  score: number;
  best: number;
  isBest: boolean;
  /** 0 to 3 */
  medals: number;
  /** the name of the run */
  piste: string;
  rows: [label: string, value: string][];
}

const MEDALS = ['', 'Bronze', 'Silver', 'Gold'];
const MEDAL_COLOURS = ['', '#e39a68', '#cfd9e2', '#ffc22e'];
const VERDICTS = ['Down in one piece', 'Lovely', 'Smitten', 'Total ski$tar'];

export const number = (n: number) => n.toLocaleString('en');
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Everything, once. Screens are shown and hidden with the class `on`. */
export const allScreens = () => /* html */ `
  <section class="screen" id="menu">
    <h1 class="show"><span>ski</span><span>$tar</span></h1>
    <div class="top">
      <button class="pill go" id="b-village">Start at the lodge</button>
      <button class="pill" id="b-gear">Gear</button>
      <button class="pill" id="b-sky"></button>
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
    <svg id="route" viewBox="0 0 110 300"></svg>
    <div id="score">
      <div class="show">0</div>
      <div id="flow"><i></i><b class="show">x1</b></div>
    </div>
    <div id="pops"></div>
    <div id="speed" class="show"><span>0</span><small>km/h</small></div>
    <div id="count" class="show"></div>
    <div id="hint"></div>
    <div id="says"></div>
    <div id="prompt"></div>
  </section>

  <section class="screen" id="pause">
    <div class="card">
      <h2 class="show">Paused</h2>
      <p style="margin:14px 0 22px">The mountain will wait.</p>
      <div class="row">
        <button class="pill go" id="p-go">Keep skiing</button>
        <button class="pill" id="p-re">Start over</button>
        <button class="pill" id="p-map">Map</button>
        <button class="pill" id="p-menu">Menu</button>
      </div>
    </div>
  </section>

  <section class="screen" id="map"></section>
  <section class="screen" id="result"></section>
  <div id="drop" class="show">Drop your song</div>
  <div id="toast" role="status"></div>
  <div id="wipe"><div><b class="show">ski$tar</b><i></i></div></div>`;

/** The runs, the trails between them and the lift. `chosen` stands out; without it all have their own colour. */
export function mapLines({ runs, links, park, lift }: PisteMap, chosen?: number) {
  const line = (path: string, colour: string, width: number, more = '') =>
    `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
  const faint = 'opacity=".4"';
  return [
    line(lift, 'currentColor', 1.2, 'stroke-dasharray="4 4" opacity=".6"'),
    line(links, '#fff6e6', 2, chosen === undefined ? '' : faint),
    line(park, PARK.colour, 3, chosen === undefined ? '' : faint),
    ...runs.map((path, i) =>
      chosen === undefined
        ? line(path, PISTES[i].colour, 4.5)
        : line(path, '#fff6e6', i === chosen ? 7 : 3, i === chosen ? '' : faint),
    ),
  ].join('');
}

export function pisteCard(piste: PisteDef, index: number, isSelected: boolean, map: PisteMap) {
  const best = bestScore(piste.id);
  const medals = medalsFor(piste, best);
  const facts = `${piste.level}, ${(LENGTH / 1000).toFixed(1)} km`;
  const medal = medals ? `, ${MEDALS[medals].toLowerCase()}` : '';
  return /* html */ `
    <button class="run${isSelected ? ' sel' : ''}" data-i="${index}">
      <svg viewBox="0 0 110 200" aria-hidden="true">${mapLines(map, index)}</svg>
      <span>
        <span class="show" style="display:block">${piste.name}</span>
        <small>${facts}${best ? `. Best ${number(best)}${medal}` : ''}</small>
      </span>
      <span class="foot"><p>${piste.blurb}</p><span class="start">Ride</span></span>
    </button>`;
}

export const skyName = (sky: SkyKey) => SKIES.find(({ key }) => key === sky)!.name;

/** The map on its own screen: go anywhere, at any time of day. */
export function mapCard(map: PisteMap, sky: SkyKey, weather: WeatherKey) {
  const runs = PISTES.map(
    ({ name, level, colour, id }, i) => /* html */ `
      <button class="place" data-go="${i}">
        <i style="background:${colour}"></i><b>${name}</b><small>${level}${bestScore(id) ? `. Best ${number(bestScore(id))}` : ''}</small>
      </button>`,
  );
  const skies = SKIES.map(
    ({ key, name }) =>
      `<button class="pill" data-sky="${key}" aria-pressed="${key === sky}">${name}</button>`,
  );
  const weathers = WEATHERS.map(
    ({ key, name }) =>
      `<button class="pill" data-weather="${key}" aria-pressed="${key === weather}">${name}</button>`,
  );
  return /* html */ `
    <div class="card wide">
      <svg viewBox="0 0 220 420" aria-hidden="true">${mapLines(map)}</svg>
      <div>
        <h2 class="show">The mountain</h2>
        <p>Pick a run to start from the top. You can change to another one on the way down.</p>
        <div class="places">${runs.join('')}
          <button class="place" data-go="village"><i style="background:var(--sky)"></i><b>The village</b><small>The lodge and the lift</small></button>
        </div>
        <div class="row">${skies.join('')}</div>
        <div class="row">${weathers.join('')}</div>
        <div class="row"><button class="pill go" id="m-close">Back</button></div>
      </div>
    </div>`;
}

export const promptButton = ({ key, label }: { key: string; label: string }) =>
  `<button data-key="${key}"><b>${key}</b> ${escapeHtml(label)}</button>`;

/** Something to try: the keys, and what they do. */
export interface Hint {
  keys?: string;
  text: string;
  more?: Hint;
}
export const hintText = ({ keys, text, more }: Hint): string =>
  `<span>${keys ? `<b>${keys}</b> ` : ''}${text}</span>${more ? hintText(more) : ''}`;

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

export function resultCard({ score, best, isBest, medals, piste, rows }: Result) {
  const medal = `<div class="medal" style="--m:${MEDAL_COLOURS[medals]}">${MEDALS[medals]}</div>`;
  return /* html */ `
    <div class="card">
      ${medals ? medal : ''}
      <p class="which">${piste}</p>
      <h2 class="show">${VERDICTS[medals]}</h2>
      <div class="big show">${number(score)}</div>
      <p>${isBest ? 'Your best yet.' : `Your best is ${number(best)}.`}</p>
      <dl>${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>
      <div class="row">
        <button class="pill go" id="r-ok">Nice</button>
        <button class="pill" id="r-re">Again from the top</button>
      </div>
    </div>`;
}

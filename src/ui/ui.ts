import './style.css';
import { GEAR, SLOTS, pick, saveGear, type Loadout, type Slot } from '../skier/gear';
import { TRACKS, Track } from '../world/track';

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector(q) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export type Screen = 'menu' | 'gear' | 'hud' | 'pause' | 'result' | 'none';
export interface Result { score: number; best: number; fresh: boolean; medal: number; rows: [string, string][]; last: boolean }
export interface Actions { select(i: number): void; ride(i: number): void; screen(s: Screen): void; gear(l: Loadout): void; song(f: File): void; mute(): boolean; resume(): void; restart(): void; next(): void; tick(): void }

/** The run seen from the lift map: its bends, stretched to fill the box. */
function route(t: Track, w: number, h: number) {
  const P: [number, number][] = [], long = t.def.bends[0], cx = (s: number) => Math.sin((s / long[1]) * Math.PI * 2 + long[2]); let lo = 1e9, hi = -1e9;
  for (let i = 0; i <= 60; i++) { const x = cx((i / 60) * t.def.length); lo = Math.min(lo, x); hi = Math.max(hi, x); P.push([x, i / 60]); }
  const at = (u: number): [number, number] => [((cx(u * t.def.length) - lo) / (hi - lo || 1)) * (w - 14) + 7, u * (h - 14) + 7];
  return { d: 'M' + P.map(([, u]) => at(u).map((v) => v.toFixed(1)).join(' ')).join('L'), at };
}

export class UI {
  screen: Screen = 'none'; sel = 0; private map!: ReturnType<typeof route>; private words: HTMLElement[]; private tt = 0;
  constructor(readonly act: Actions, public load: Loadout, readonly best: (id: string) => number) {
    $('#ui').innerHTML = `
      <section class="screen" id="menu"><h1 class="show"><span>ski</span><span>$tar</span></h1>
        <div class="top"><button class="pill" id="b-gear">Gear</button><label class="pill" tabindex="0"><span id="songname">Add your song</span><input id="song" type="file" accept="audio/*" hidden></label><button class="pill" id="b-mute"></button></div>
        <div class="runs"></div></section>
      <section class="screen" id="gear"><div class="panel"><h2 class="show">Gear</h2><div id="slots"></div><button class="pill go" id="b-done">Looks good</button></div></section>
      <section class="screen" id="hud"><svg id="route" viewBox="0 0 70 300" preserveAspectRatio="none"><path fill="none" stroke="#fff6e6" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg><svg id="dot" style="left:0;top:0;width:22px;height:22px;overflow:visible"><circle r="9" fill="#f4553a" stroke="#fff6e6" stroke-width="4"/></svg>
        <div id="score"><div class="show">0</div><div id="flow"><i></i><b class="show">x1</b></div></div><div id="pops"></div><div id="speed" class="show"><span>0</span><small>km/h</small></div><div id="count" class="show"></div>
        <div id="help"><span><kbd>←</kbd> <kbd>→</kbd> carve, spin in the air</span><span><kbd>Space</kbd> hold, release to jump</span><span><kbd>↑</kbd> tuck, front flip</span><span><kbd>↓</kbd> brake, back flip</span><span><kbd>Shift</kbd> grab</span></div></section>
      <section class="screen" id="pause"><div class="card"><h2 class="show">Paused</h2><p style="margin:14px 0 22px">The mountain will wait.</p><div class="row"><button class="pill go" id="p-go">Keep skiing</button><button class="pill" id="p-re">Start over</button><button class="pill" id="p-menu">Menu</button></div></div></section>
      <section class="screen" id="result"></section><div id="drop" class="show">Drop your song</div><div id="toast" role="status"></div>
      <div id="wipe"><div><b class="show">ski$tar</b><i></i></div></div>`;
    this.words = [...document.querySelectorAll<HTMLElement>('#menu h1 span')];
    this.runs(); this.slots(); this.mute(false);
    $('#b-gear').onclick = () => act.screen('gear'); $('#b-done').onclick = () => act.screen('menu');
    $('#b-mute').onclick = () => { act.mute(); this.mute(true); }; $('#p-go').onclick = () => act.resume(); $('#p-re').onclick = () => act.restart(); $('#p-menu').onclick = () => act.screen('menu');
    const song = $<HTMLInputElement>('#song'); song.onchange = () => { if (song.files?.[0]) act.song(song.files[0]); song.value = ''; };
    let depth = 0; addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('#drop').classList.add('on'); }); addEventListener('dragover', (e) => e.preventDefault());
    addEventListener('dragleave', () => { if (--depth <= 0) $('#drop').classList.remove('on'); }); addEventListener('drop', (e) => { e.preventDefault(); depth = 0; $('#drop').classList.remove('on'); const f = e.dataTransfer?.files[0]; if (f) act.song(f); });
    document.querySelectorAll('button').forEach((b) => b.addEventListener('pointerenter', () => act.tick()));
  }
  mute(flip: boolean) { const m = localStorage.getItem('hoh.mute') === '1'; void flip; $('#b-mute').textContent = m ? 'Sound off' : 'Sound on'; }
  runs() {
    const el = $('#menu .runs');
    el.innerHTML = TRACKS.map((d, i) => { const r = route(new Track(d), 74, 200), b = this.best(d.id), m = d.medals.filter((x) => b >= x).length; return `<button class="run${i === this.sel ? ' sel' : ''}" data-i="${i}"><svg viewBox="0 0 74 200" aria-hidden="true"><path d="${r.d}" fill="none" stroke="${i === 1 ? '#ffc22e' : '#fff6e6'}" stroke-width="9" stroke-linecap="round"/></svg><span><span class="show" style="display:block">${d.name}</span><small>${d.level}, ${(d.length / 1000).toFixed(1)} km${b ? `. Best ${b.toLocaleString('en')}${m ? `, ${['bronze', 'silver', 'gold'][m - 1]}` : ''}` : ''}</small></span><span class="foot"><p>${d.blurb}</p><span class="start">Ride</span></span></button>`; }).join('');
    el.querySelectorAll<HTMLElement>('.run').forEach((b) => (b.onclick = () => { const i = +b.dataset.i!; this.sel = i; el.querySelectorAll('.run').forEach((e, k) => e.classList.toggle('sel', k === i)); this.act.ride(i); }));
  }
  select(i: number) { this.sel = (i + TRACKS.length) % TRACKS.length; document.querySelectorAll('.run').forEach((e, k) => e.classList.toggle('sel', k === this.sel)); this.act.select(this.sel); this.act.tick(); }
  slots() {
    $('#slots').innerHTML = SLOTS.map(([k, label]) => { const o = pick(k, this.load[k]); return `<div class="slot"><div>${label}<span>${o.name}</span></div><div class="sw">${GEAR[k].map((g, i) => { const c = g.colours; return `<button aria-pressed="${i === this.load[k]}" aria-label="${g.name}" title="${g.name}" data-k="${k}" data-i="${i}" style="background-image:linear-gradient(135deg,${c[0]} 56%,${c[1]} 56% 80%,${(c as string[])[2] ?? c[1]} 80%)"></button>`; }).join('')}</div>${o.stats ? `<div class="stats"><span>Speed</span><i style="--v:${o.stats.speed}"></i><span>Turning</span><i style="--v:${o.stats.turn}"></i><span>Pop</span><i style="--v:${o.stats.pop}"></i></div><small>${o.note}</small>` : ''}</div>`; }).join('');
    $('#slots').querySelectorAll<HTMLElement>('button').forEach((b) => (b.onclick = () => { const k = b.dataset.k as Slot, i = b.dataset.i!; this.load = { ...this.load, [k]: +i }; saveGear(this.load); this.act.gear(this.load); this.act.tick(); this.slots(); $<HTMLElement>(`#slots [data-k=${k}][data-i="${i}"]`).focus({ preventScroll: true }); }));
  }
  show(s: Screen) { this.screen = s; for (const id of ['menu', 'gear', 'hud', 'pause', 'result']) $(`#${id}`).classList.toggle('on', id === s || (id === 'hud' && s === 'pause')); if (s === 'menu') this.runs(); }
  wipe(on: boolean, p = 0) { const w = $('#wipe'); w.classList.toggle('off', !on); w.style.setProperty('--p', String(p)); w.style.pointerEvents = on ? 'auto' : 'none'; return new Promise((r) => setTimeout(r, on ? 460 : 0)); }
  song(name: string) { $('#songname').textContent = name ? (name.length > 34 ? name.slice(0, 32) + '…' : name) : 'Add your song'; }
  toast(t: string) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(this.tt); this.tt = window.setTimeout(() => e.classList.remove('on'), 3600); }
  begin(t: Track, help: boolean) { this.map = route(t, 70, 300); $('#route path').setAttribute('d', this.map.d); $('#help').classList.toggle('off', !help); $('#pops').innerHTML = ''; }
  hideHelp() { $('#help').classList.add('off'); }
  count(t: string) { const c = $('#count'); if (c.textContent !== t) { c.textContent = t; if (t) c.animate([{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 230, easing: 'cubic-bezier(.2,1.5,.4,1)' }); } }
  pop(t: string, sub = '', cls = '') { const p = $('#pops'); while (p.children.length > 2) p.firstChild!.remove(); const e = document.createElement('div'); e.className = `pop show ${cls}`; e.innerHTML = esc(t) + (sub ? `<small>${esc(sub)}</small>` : ''); p.append(e); setTimeout(() => e.remove(), 1500); }
  private shown = { sc: -1, sp: -1, m: -1 };
  hud(score: number, mult: number, flow: number, kmh: number, u: number) {
    const s = this.shown, sc = Math.round(score), sp = Math.round(kmh);
    if (sc !== s.sc) { $('#score .show').textContent = sc.toLocaleString('en'); s.sc = sc; } if (sp !== s.sp) { $('#speed span').textContent = String(sp); s.sp = sp; } if (mult !== s.m) { $('#flow b').textContent = `x${mult}`; s.m = mult; }
    $('#flow').style.setProperty('--f', flow.toFixed(3)); const r = $('#route').getBoundingClientRect(), [x, y] = this.map.at(Math.min(1, Math.max(0, u))); $<HTMLElement>('#dot').style.transform = `translate(${r.left + (x / 70) * r.width}px,${r.top + (y / 300) * r.height}px)`;
  }
  beat(b: number, t: number) { if (this.screen === 'menu') this.words.forEach((w, i) => w.style.setProperty('--w', (30 + 16 * Math.sin(t * 0.9 + i * 1.9) + b * 34 * (i === 1 ? -0.6 : 1)).toFixed(1))); if (this.screen === 'hud') $('#flow').style.setProperty('--beat', b.toFixed(3)); }
  result(r: Result) {
    const m = ['', 'Bronze', 'Silver', 'Gold'][r.medal], c = ['', '#e39a68', '#cfd9e2', '#ffc22e'][r.medal], e = $('#result');
    e.innerHTML = `<div class="card">${m ? `<div class="medal" style="--m:${c}">${m}</div>` : ''}<h2 class="show">${['Down in one piece', 'Lovely', 'Smitten', 'Total ski$tar'][r.medal]}</h2><div class="big show">${r.score.toLocaleString('en')}</div><p>${r.fresh ? 'Your best yet.' : `Your best is ${r.best.toLocaleString('en')}.`}</p><dl>${r.rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl><div class="row"><button class="pill go" id="r-re">Again</button>${r.last ? '' : '<button class="pill" id="r-next">Next run</button>'}<button class="pill" id="r-menu">Menu</button></div></div>`;
    $('#r-re').onclick = () => this.act.restart(); $('#r-menu').onclick = () => this.act.screen('menu'); const n = $('#r-next'); if (n) n.onclick = () => this.act.next(); $<HTMLElement>('#r-re').focus();
  }
}

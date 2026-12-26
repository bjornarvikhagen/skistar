import { clamp, damp } from './gfx';

const DB = 'hoh-music';
function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onerror = () => no(r.error);
    r.onsuccess = () => { const q = fn(r.result.transaction('f', mode).objectStore('f')); q.onsuccess = () => { ok(q.result); r.result.close(); }; q.onerror = () => no(q.error); }; });
}

/** Finds tempo and beat position from the song itself: spectral-flux style onsets, then the pulse that explains them best. */
export function findBeat(data: Float32Array, rate: number) {
  const hop = Math.round(rate / 100), n = Math.floor(data.length / hop), low = new Float32Array(n), all = new Float32Array(n);
  let lp = 0; const k = 1 - Math.exp((-2 * Math.PI * 150) / rate);
  for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let j = i * hop; j < (i + 1) * hop; j++) { const x = data[j]; lp += k * (x - lp); a += lp * lp; b += x * x; } low[i] = Math.log(1e-5 + a / hop); all[i] = Math.log(1e-5 + b / hop); }
  const on = new Float32Array(n); for (let i = 2; i < n; i++) on[i] = Math.max(0, low[i] - low[i - 2]) + 0.6 * Math.max(0, all[i] - all[i - 2]);
  let mean = 0; for (const v of on) mean += v / n; for (let i = 0; i < n; i++) on[i] = Math.min(on[i], mean * 8) - mean;
  let best = -Infinity, bpm = 120, phase = 0; const from = Math.floor(n * 0.08), to = Math.min(n, from + 100 * 90);
  const fold = (b: number, bins = 48) => { const per = 6000 / b, h = new Float32Array(bins); for (let i = from; i < to; i++) h[Math.floor(((i % per) / per) * bins) % bins] += on[i]; let m = 0; for (let i = 1; i < bins; i++) if (h[i] + 0.5 * (h[(i + 1) % bins] + h[(i + bins - 1) % bins]) > h[m] + 0.5 * (h[(m + 1) % bins] + h[(m + bins - 1) % bins])) m = i; return [h[m] + 0.5 * (h[(m + 1) % bins] + h[(m + bins - 1) % bins]), ((m + 0.5) / bins) * (per / 100)]; };
  const score = (b: number) => { const [v, p] = fold(b); return [v * Math.exp(-0.5 * Math.pow(Math.log2(b / 125) / 0.7, 2)), p]; };
  for (let b = 78; b <= 176; b += 0.1) { const [v, p] = score(b); if (v > best) { best = v; bpm = b; phase = p; } }
  const c = bpm; for (let b = c - 0.12; b <= c + 0.12; b += 0.01) { const [v, p] = score(b); if (v > best) { best = v; bpm = b; phase = p; } }
  if (bpm > 145) bpm /= 2;                      // feel the slower pulse, not every eighth note
  return { bpm, phase };
}

export class Sound {
  ctx: AudioContext | null = null; name = ''; bpm = 118; phase = 0; muted = localStorage.getItem('hoh.mute') === '1';
  onchange = () => {};
  private el = new Audio(); private filter!: BiquadFilterNode; private shelf!: BiquadFilterNode; private music!: GainNode; private master!: GainNode; private fx!: GainNode;
  private wind!: GainNode; private windF!: BiquadFilterNode; private carve!: GainNode; private carveF!: BiquadFilterNode; private an!: AnalyserNode; private spec = new Uint8Array(256);
  private cut = 20000; private env = 0; private noise!: AudioBuffer; private blob: Blob | null = null; private clock = 0; private duck = 1;

  async find() { // a song dropped in earlier wins, then any audio file in the project folder
    try { const f = await store<Blob | undefined>('readonly', (s) => s.get('song')); if (f) return this.use(f, (f as File).name || 'Your song', false); } catch { /* private browsing */ }
    try { const list: string[] = await (await fetch(`${import.meta.env.BASE_URL}music/index.json`)).json(); if (list[0]) { const r = await fetch(`${import.meta.env.BASE_URL}music/${encodeURIComponent(list[0])}`); if (r.ok) await this.use(await r.blob(), list[0], false); } } catch { /* no song yet is fine */ }
  }
  async use(b: Blob, name: string, keep = true) {
    const pcm = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(await b.arrayBuffer());
    const mono = new Float32Array(pcm.length); for (let c = 0; c < pcm.numberOfChannels; c++) { const d = pcm.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / pcm.numberOfChannels; }
    const t = findBeat(mono, pcm.sampleRate); this.bpm = t.bpm; this.phase = t.phase; this.blob = b; this.name = name.replace(/\.[a-z0-9]+$/i, '').replace(/\s*[[(](official|lyric|audio|video|hd|hq)[^\])]*[\])]/gi, '');
    const was = !this.el.paused; if (this.el.src) URL.revokeObjectURL(this.el.src); this.el.src = URL.createObjectURL(b); this.el.loop = true; if (was || this.ctx) this.play();
    if (keep) store('readwrite', (s) => s.put(b, 'song')).catch(() => {});
    this.onchange();
  }
  /** Browsers only allow sound after a click or key press. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' })), G = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 3; comp.connect(c.destination);
    this.master = G(this.muted ? 0 : 1, comp); this.music = G(0.72, this.master); this.fx = G(0.9, this.master);
    this.shelf = c.createBiquadFilter(); this.shelf.type = 'lowshelf'; this.shelf.frequency.value = 130; this.shelf.connect(this.music);
    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 20000; this.filter.Q.value = 0.6; this.filter.connect(this.shelf);
    const src = c.createMediaElementSource(this.el); src.connect(this.filter); this.an = c.createAnalyser(); this.an.fftSize = 512; this.an.smoothingTimeConstant = 0.55; src.connect(this.an);
    const nb = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, f: number, q: number) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = G(0, this.fx); s.connect(b); b.connect(g); s.start(0, Math.random() * 2); return [b, g] as const; };
    [this.windF, this.wind] = loop('bandpass', 400, 0.5); [this.carveF, this.carve] = loop('bandpass', 1800, 0.7); this.play();
  }
  play() { if (this.el.src) this.el.play().catch(() => {}); }
  pause() { this.el.pause(); }
  restart() { if (this.el.src) { this.el.currentTime = 0; this.play(); } this.clock = 0; }
  get playing() { return !!this.el.src && !this.el.paused; }
  toggle() { this.muted = !this.muted; localStorage.setItem('hoh.mute', this.muted ? '1' : '0'); if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.03); return this.muted; }

  /** 0..1 pulse that peaks on each beat of the song. Runs silently on its own clock without one. */
  beat(dt: number) {
    this.clock += dt; const t = this.playing ? this.el.currentTime - 0.02 : this.clock, per = 60 / this.bpm, x = (((t - this.phase) / per) % 1 + 1) % 1; let level = 0.7;
    if (this.playing && this.ctx) { this.an.getByteFrequencyData(this.spec as Uint8Array<ArrayBuffer>); let a = 0; for (let i = 0; i < 90; i++) a += this.spec[i]; level = clamp(a / 90 / 150, 0, 1); }
    this.env = damp(this.env, level, 4, dt); return Math.exp(-x * 4.2) * this.env;
  }
  /** flow opens the song up; a crash pushes it under the snow */
  mix(o: { speed: number; edge: number; air: boolean; flow: number; down: boolean; riding: boolean }, dt: number) {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = 0.06, set = (p: AudioParam, v: number, q = k) => p.setTargetAtTime(v, t, q);
    const cut = !o.riding ? 20000 : o.down ? 420 : o.air ? 5200 : 3800 + 16200 * clamp(o.flow * 2.2, 0, 1); this.cut = damp(this.cut, cut, o.down ? 9 : 2.6, dt); set(this.filter.frequency, this.cut);
    this.duck = damp(this.duck, o.down ? 0.7 : 1, 5, dt); set(this.music.gain, 0.72 * this.duck); set(this.shelf.gain, o.riding ? clamp(o.flow, 0, 1) * 4.5 : 0);
    const s = o.riding ? clamp(o.speed / 34, 0, 1) : 0; set(this.wind.gain, 0.012 + s * s * 0.34 * (o.air ? 1.25 : 1)); set(this.windF.frequency, 260 + s * 900);
    set(this.carve.gain, o.air || !o.riding ? 0 : s * 0.05 + Math.abs(o.edge) * s * 0.42 + (o.down ? 0.2 : 0)); set(this.carveF.frequency, 1300 + Math.abs(o.edge) * 1500 + s * 700);
  }
  private puff(f: number, q: number, len: number, vol: number, type: BiquadFilterType = 'bandpass', at = 0) {
    if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at; s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0008, t + len); s.connect(b); b.connect(g); g.connect(this.fx); s.start(t, Math.random() * 2, len + 0.05);
  }
  /** Hand claps for gates and tricks, nudged onto the song's next sixteenth. */
  clap(n = 1) {
    if (!this.ctx) return; const step = 60 / this.bpm / 4, t = this.playing ? this.el.currentTime : this.clock; let wait = (step - ((((t - this.phase) % step) + step) % step)) % step; if (wait > step * 0.8) wait = 0;
    for (let k = 0; k < n; k++) for (const [d, v] of [[0, 0.4], [0.011, 0.5], [0.023, 0.75]]) this.puff(1250 + Math.random() * 500, 1.3, 0.13, v * 0.75, 'bandpass', wait + k * step * 2 + d + Math.random() * 0.003);
  }
  thump(p: number) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16); g.gain.setValueAtTime(0.65 * clamp(p, 0.15, 1), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26); o.connect(g); g.connect(this.fx); o.start(t); o.stop(t + 0.3); this.puff(700, 0.4, 0.34, 0.5 * clamp(p, 0.2, 1), 'lowpass'); }
  whoosh() { this.puff(900, 0.6, 0.4, 0.22); }
  tick() { this.puff(3200, 3, 0.035, 0.22); }
  crash() { this.thump(1); this.puff(420, 0.3, 0.9, 0.7, 'lowpass'); this.puff(2200, 0.5, 0.5, 0.25, 'bandpass', 0.07); }
}

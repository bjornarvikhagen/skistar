import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans/index.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Sound } from './audio';
import { Post } from './game/post';
import { Chase, Run } from './game/run';
import { World, type Models } from './game/world';
import { U, clamp, damp, smooth } from './gfx';
import { GEAR, loadGear, pick, type Loadout, type Slot } from './skier/gear';
import { SkierModel } from './skier/model';
import { Skier, noInput, type Input } from './skier/physics';
import { UI, type Screen } from './ui/ui';
import { LOOKS } from './world/backdrop';
import { Confetti, Spray, Trails, diamondDust } from './world/effects';
import { TRACKS } from './world/track';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.12, 2600), post = new Post(renderer, scene, cam);
const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0004; sun.shadow.radius = 2.2;
Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 420 }); scene.add(sun, sun.target);

const sound = new Sound(), spray = new Spray(), trails = new Trails(), confetti = new Confetti(), dust = diamondDust(), chase = new Chase();
scene.add(spray.points, trails.mesh, confetti.mesh, dust);
let world: World, models: Models, hero: Skier, extras: Skier[] = [], run: Run | null = null, load = loadGear(), current = -1, busy = true, scale = Math.min(devicePixelRatio, 1.5);
let state: Screen = 'none', count = 0, ending = 0, helped = localStorage.getItem('hoh.helped') === '1', shot = 0, shotT = 0, rode = false;

const bests = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem('hoh.best') ?? '{}') ?? {}; } catch { return {}; } };
const ui = new UI({
  select: (i) => void travel(i), ride: (i) => void ride(i), screen: (s) => (s === 'menu' ? toMenu() : go(s)), tick: () => sound.tick(), mute: () => sound.toggle(),
  gear: (l) => { load = l; hero.model.wear(l); hero.stats = pick('skis', l.skis).stats!; }, song: (f) => void addSong(f), resume: () => go('hud'), restart: () => void ride(ui.sel), next: () => { ui.sel = (ui.sel + 1) % TRACKS.length; void ride(ui.sel); },
}, load, (id) => bests()[id] ?? 0);
sound.onchange = () => ui.song(sound.name);
async function addSong(f: File) { sound.start(); try { await sound.use(f, f.name); ui.toast(`Playing ${sound.name}, ${Math.round(sound.bpm)} beats a minute`); } catch { ui.toast('That file couldn’t be played. Try an MP3, M4A or WAV.'); } }

function size() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.updateProjectionMatrix(); renderer.setPixelRatio(scale); post.composer.setSize(w, h); (spray.points.material as THREE.ShaderMaterial).uniforms.uH.value = h * scale; }
addEventListener('resize', size);

// --- input ---
const keys = new Set<string>(); let touch: Partial<Input> = {};
const typing = (e: Event) => (e.target as HTMLElement).closest?.('button,label,input') !== null;
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; sound.start(); if (!e.repeat) keys.add(e.code); if (going) return;
  if (state === 'hud' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return;
  if (e.code === 'KeyM') { sound.toggle(); ui.mute(true); }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'hud') go('pause'); else if (state === 'pause') go('hud'); else if (state === 'gear' || state === 'result') toMenu(); }
  else if (e.code === 'KeyR' && (state === 'hud' || state === 'result' || state === 'pause')) void ride(ui.sel);
  else if (state === 'menu') { if (e.code === 'ArrowRight') ui.select(ui.sel + 1); else if (e.code === 'ArrowLeft') ui.select(ui.sel - 1); else if (e.code === 'KeyG') go('gear'); else if ((e.code === 'Enter' || e.code === 'Space') && !typing(e)) { e.preventDefault(); void ride(ui.sel); } }
});
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); if (state === 'hud' && run && !ending) go('pause'); });
addEventListener('pointerdown', (e) => { sound.start(); if (state !== 'hud' || e.pointerType === 'mouse') return; if (e.clientY < innerHeight * 0.45) touch.jump = true; else touch.steer = e.clientX < innerWidth / 2 ? -1 : 1; });
addEventListener('pointerup', () => (touch = {})); addEventListener('pointercancel', () => (touch = {}));
function read(): Input {
  const k = (...c: string[]) => c.some((x) => keys.has(x)), i = noInput(), pad = navigator.getGamepads?.().find((p) => p?.connected), air = !hero.grounded;
  i.steer = (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0); const up = k('ArrowUp', 'KeyW'), down = k('ArrowDown', 'KeyS'); i.jump = k('Space'); i.grab = k('ShiftLeft', 'ShiftRight', 'KeyX'); i.flip = (down ? 1 : 0) - (up ? 1 : 0); i.tuck = up; i.brake = down;
  if (pad) { const a = pad.axes[0] ?? 0, b = pad.axes[1] ?? 0, B = (n: number) => pad.buttons[n]?.pressed; if (Math.abs(a) > 0.16) i.steer = clamp(a * 1.15, -1, 1); if (Math.abs(b) > 0.5) i.flip = Math.sign(b); i.jump ||= !!B(0); i.grab ||= !!(B(2) || B(5)); i.tuck ||= !!B(7) || b < -0.6; i.brake ||= !!B(6) || b > 0.75; }
  if (touch.steer) i.steer = touch.steer; if (touch.jump) i.jump = true; if (air) i.tuck = i.brake = false; return i;
}

// --- moving between places ---
let trip = 0, arrive: (() => void) | undefined, going = false; // the newest trip wins; `arrive` runs when it gets there; `going` means a ride is on its way
async function travel(i: number, then?: () => void) {
  if (i === current && !busy) { then?.(); return; }
  const me = ++trip; busy = true; current = i; arrive = then; await ui.wipe(true, 0.15); if (me !== trip) return; const def = TRACKS[i], look = LOOKS[def.sky];
  world?.dispose(); const w = await World.make(def, renderer, models, (p) => void ui.wipe(true, p)); if (me !== trip) { w.dispose(); return; }
  world = w; scene.add(w.group); scene.environment = w.back.env; scene.environmentIntensity = look.env; sun.color.copy(look.sun).multiplyScalar(1 / Math.max(look.sun.r, look.sun.g, look.sun.b)); sun.intensity = Math.max(look.sun.r, look.sun.g, look.sun.b);
  for (const k of [hero, ...extras]) { k.track = w.track; k.solids = (z, f) => { w.forest.around(z, (tr, r) => f(tr.x, tr.z, r, tr.y + tr.height * 0.8)); for (const r of w.props.rocks) if (Math.abs(r.z - z) < 9) f(r.x, r.z, r.r * 0.86, r.y); }; } trails.clear(); const there = arrive ?? stage; arrive = undefined; there(); busy = false; ui.wipe(false);
}
function stage() { // the menu: friends carving past, seen from the hillside
  extras.forEach((k, i) => { k.model.root.visible = true; k.frozen = false; k.reset(150 + i * 17); k.vel.set(0, -2, -13); }); hero.model.root.visible = state === 'gear'; hero.frozen = true; hero.reset(26); shot = 0; shotT = 0; run = null; chase.snap = true;
}
function go(s: Screen) {
  const was = state; state = s; ui.show(s); keys.clear();
  if (s === 'gear') { hero.model.root.visible = true; hero.frozen = true; hero.reset(26); hero.yaw = 0; }
  if (was === 'gear' && s === 'menu') hero.model.root.visible = false; last = performance.now();
}
function toMenu() { ending = 0; const from = state; go('menu'); if (from !== 'gear' && from !== 'none') stage(); }
async function ride(i: number) {
  if (going || !models) return; going = true; sound.start(); (document.activeElement as HTMLElement)?.blur?.(); ui.sel = i;
  const begin = () => { going = false; extras.forEach((k) => { k.model.root.visible = false; k.frozen = true; }); hero.model.root.visible = true; hero.stats = pick('skis', load.skis).stats!; hero.frozen = true; hero.reset(0); trails.clear(); chase.snap = true; count = 2.6; ending = 0;
    run = new Run(world, hero, { pop: (a, b, c) => ui.pop(a, b, c), clap: (n) => sound.clap(n), confetti: (p, v, n) => confetti.pop(p, v, n) }); ui.begin(world.track, !helped); go('hud'); if (!rode) { sound.restart(); rode = true; } };
  if (busy && i === current) arrive = begin; else if (busy || i !== current) await travel(i, begin); else { busy = true; await ui.wipe(true, 1); begin(); busy = false; ui.wipe(false); }
}
function finish() {
  const r = run!, id = world.track.def.id, b = bests(), sc = Math.round(r.score), old = b[id] ?? 0; if (sc > old) { b[id] = sc; localStorage.setItem('hoh.best', JSON.stringify(b)); }
  ui.result({ score: sc, best: Math.max(old, sc), fresh: sc > old, medal: world.track.def.medals.filter((m) => sc >= m).length, last: ui.sel === TRACKS.length - 1, rows: [['Best trick', r.bestTrick.pts ? `${r.bestTrick.name}, ${r.bestTrick.pts.toLocaleString('en')}` : r.bestTrick.name], ['Gates', `${r.gates} of ${world.track.gates.length}`], ['Close shaves', String(r.close)], ['Longest air', `${r.air.toFixed(1)} s`], ['Top speed', `${Math.round(r.top * 3.6)} km/h`], ['Time', `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`]] }); go('result');
}

/** The friends in the menu ski by themselves. */
function auto(k: Skier, i: number): Input {
  const n = noInput(), s = k.s, t = world.track, tx = t.centre(s + 13) + Math.sin(s / (15 + i * 3) + i * 2.1) * t.half(s) * 0.55; n.steer = clamp((Math.atan2(tx - k.pos.x, 13) - k.yaw) * 2.4, -1, 1);
  if (!k.grounded) { n.steer = k.airTime < 0.9 && i !== 1 && t.jumps.some((j) => Math.abs(s - j.s) < 24) ? (i ? -1 : 1) : 0; n.grab = i === 1 && k.airTime > 0.15 && k.airTime < 0.8; } n.jump = t.jumps.some((j) => s > j.s - 9 && s < j.s - 1 && Math.abs(k.pos.x - j.x) < j.w / 2); n.brake = k.speed > 19 && k.grounded; return n;
}
const ground = (x: number, s: number) => world.track.height(x, s);
function snow(k: Skier, dt: number) { // powder, grains and tracks from both skis
  const v = k.speed, q = k.model.root.quaternion, side = Math.sign(k.edge || 1), on = k.grounded && !k.crashed; const off = Math.max(0, Math.abs(k.pos.x - world.track.centre(k.s)) - world.track.half(k.s)), deep = clamp(off / 5, 0, 1);
  for (const i of [0, 1]) { const f = k.model.feet[i].clone().applyQuaternion(q).add(k.pos); if (!on || v < 0.4) { trails.lift(i + (0)); continue; } if (k === hero || k === extras[0]) trails.mark(i, f, 0.075 + Math.abs(k.edge) * 0.05 + k.skid * 0.14 + deep * 0.05, clamp(0.62 + Math.abs(k.edge) * 0.4 + deep * 0.3, 0, 1), ground);
    const load = (Math.abs(k.edge) * 0.55 + k.skid * 1.5 + deep * 0.85 + k.compress * 0.6) * clamp(v / 15, 0, 1.6), n = load * dt * 150, right = new THREE.Vector3(1, 0, 0).applyQuaternion(q), back = new THREE.Vector3(0, 0, 0.55).applyQuaternion(q);
    for (let c = Math.floor(n + Math.random()); c > 0; c--) { const R = () => Math.random() - 0.5, g = Math.random() < 0.42, out = -side * (1.4 + Math.random() * 3.4) * (0.35 + load * 0.5) * (Math.abs(k.edge) + k.skid > 0.12 ? 1 : R() * 2); spray.emit(f.x + back.x * Math.random() + R() * 0.12, f.y + 0.04, f.z + back.z * Math.random() + R() * 0.12, k.vel.x * 0.5 + right.x * out + R(), 0.5 + Math.random() * (1.3 + load * 1.7), k.vel.z * 0.5 + right.z * out + R(), g ? 1 : 0, g ? 0.012 + Math.random() * 0.026 : 0.3 + Math.random() * 0.55, g ? 0.45 + Math.random() * 0.4 : 0.55 + Math.random() * 1.0); }
  }
  if (k.crashed && !k.rising && v > 1.6 && k.pos.y - ground(k.pos.x, k.s) < 0.35) for (let c = Math.floor(dt * v * 7 + Math.random()); c > 0; c--) { const R = () => Math.random() - 0.5, g = Math.random() < 0.7; spray.emit(k.pos.x + R() * 0.9, k.pos.y + 0.05, k.pos.z + 0.3 + R() * 0.8, k.vel.x * 0.35 + R() * 3, 0.6 + Math.random() * (0.8 + v * 0.1), k.vel.z * 0.35 + R() * 2, g ? 1 : 0, g ? 0.012 + Math.random() * 0.03 : 0.16 + Math.random() * 0.22, g ? 0.6 : 0.45); }
}

// --- frame ---
let last = performance.now(), T = 0, slow = 0, frames = 0, acc = 0;
const tmp = new THREE.Vector3(), eye = new THREE.Vector3(), aim = new THREE.Vector3();
function filmMenu(dt: number) { // slow drone shots, cut every few seconds
  const t = world.track, k = extras[shot % extras.length], c = shotT; shotT += dt;
  if (shot % 3 === 0) { eye.set(k.pos.x + 5.5 - c * 0.3, 0, k.pos.z - 13 + c * 0.7); eye.y = ground(eye.x, -eye.z) + 2.6; } else if (shot % 3 === 1) { eye.set(k.pos.x - 8 + c * 0.5, 0, k.pos.z + 13); eye.y = k.pos.y + 7.2; } else { eye.set(k.pos.x + 9, 0, k.pos.z + 4 - c * 0.6); eye.y = Math.max(ground(eye.x, -eye.z) + 1.6, k.pos.y + 2.4); }
  const j = t.jumps.find((q) => -eye.z > q.s - q.len - 6 && k.s < q.s + 6); if (j && Math.abs(eye.x - j.x) < 11) { eye.x = j.x + (eye.x < j.x ? -11 : 11); eye.y = Math.max(eye.y, ground(eye.x, -eye.z) + 3.4); }
  aim.copy(k.pos); aim.y += shot % 3 === 1 ? -5 : -0.5; aim.z -= shot % 3 === 1 ? 24 : 0; if (shotT < dt * 1.5) { chase.pos.copy(eye); chase.look.copy(aim); } chase.pos.lerp(eye, 1 - Math.exp(-5 * dt)); chase.look.lerp(aim, 1 - Math.exp(-7 * dt)); chase.pos.y = Math.max(chase.pos.y, ground(chase.pos.x, -chase.pos.z) + 1);
  cam.position.copy(chase.pos); cam.lookAt(chase.look); cam.fov = 46; cam.updateProjectionMatrix(); if (shotT > 9) { shot++; shotT = 0; }
  if (extras.some((e) => e.s > t.def.length - 130)) { extras.forEach((e, i) => { e.reset(150 + i * 17); e.vel.set(0, -2, -13); }); trails.clear(); shotT = 0; }
}
export function tick(dt: number) {
  T += dt; U.uTime.value = T; const beat = sound.beat(dt); U.uBeat.value = damp(U.uBeat.value, beat, 30, dt); ui.beat(beat, T);
  const live = state === 'hud'; let blur = 0; hero.model.gogglesUp = state === 'gear' || state === 'result' || ending > 0.6;
  if (live) {
    if (count > 0) { count -= dt; ui.count(count > 0 ? String(Math.min(3, Math.ceil(count / 0.85))) : ''); if (count <= 0) { hero.frozen = false; hero.vel.set(0, 0, -3.5); sound.whoosh(); } }
    const inp = ending ? { ...noInput(), brake: hero.speed > 2.5, steer: 0 } : read(); acc = Math.min(acc + dt, 0.1); while (acc >= 1 / 120) { hero.step(1 / 120, inp); acc -= 1 / 120; if (!ending && !hero.frozen) run!.update(1 / 120); }
    snow(hero, dt); const u = hero.s / world.track.def.length; ui.hud(run!.score, run!.mult, run!.flow, hero.speed * 3.6, u); if (!helped && u > 0.09) { helped = true; localStorage.setItem('hoh.helped', '1'); ui.hideHelp(); }
    if (run!.done && !ending) { ending = 0.001; const c = hero.pos; for (const q of [-9, -4, 4, 9]) confetti.pop(new THREE.Vector3(world.track.centre(hero.s) + q, c.y + 5, c.z - 6), hero.vel.clone().multiplyScalar(0.5), 90); sound.clap(4); ui.pop('Finish!', '', 'great'); }
    if (ending) { ending += dt; hero.model.pose.cheer = damp(hero.model.pose.cheer, ending > 0.9 ? 1 : 0, 5, dt); if (ending > 3.4) finish(); } else hero.model.pose.cheer = 0;
    chase.update(cam, hero, dt, T, beat); blur = smooth(17, 40, hero.speed) * 0.095;
  } else if (state === 'menu' || state === 'none') {
    acc = Math.min(acc + dt, 0.1); const inp = extras.map(auto); while (acc >= 1 / 120) { extras.forEach((k, i) => { k.step(1 / 120, inp[i]); }); acc -= 1 / 120; } extras.forEach((k) => snow(k, dt)); filmMenu(dt);
  } else if (state === 'gear') {
    hero.step(dt, noInput()); hero.model.root.rotateY(Math.PI + Math.sin(T * 0.32) * 1.15 - 0.35); const wide = innerWidth > 760, p = hero.pos; tmp.set(p.x, p.y + 0.98, p.z); eye.set(p.x + (wide ? 0.4 : 0), p.y + 1.32, p.z + 3.9); eye.y = Math.max(eye.y, ground(eye.x, -eye.z) + 0.6); cam.position.copy(eye); cam.fov = 40; cam.updateProjectionMatrix(); cam.lookAt(tmp); if (wide) cam.rotateY(0.26); else cam.rotateX(-0.22);
  } else if (state === 'result') { hero.step(dt, noInput()); hero.model.pose.cheer = 1; const a = T * 0.16; cam.position.set(hero.pos.x + Math.sin(a) * 7, hero.pos.y + 2.4, hero.pos.z + Math.cos(a) * 7); cam.position.y = Math.max(cam.position.y, ground(cam.position.x, -cam.position.z) + 1); cam.fov = 44; cam.updateProjectionMatrix(); cam.lookAt(tmp.copy(hero.pos).setY(hero.pos.y + 1.2)); if (innerWidth > 900) cam.rotateY(0.24); }
  sound.mix({ speed: hero.speed, edge: hero.edge, air: !hero.grounded, flow: run?.flow ?? 0, down: hero.crashed > 0 && !hero.rising, riding: live && count <= 0 }, dt);
  if (state !== 'pause') { spray.update(dt, ground); confetti.update(dt); world.props.update(dt, cam.position); }
  world.forest.update(cam.position);
  // keep the crisp shadow area just ahead of the camera, moving in whole texels so edges don't crawl
  const f = cam.getWorldDirection(tmp); f.y = 0; f.normalize(); aim.copy(cam.position).addScaledVector(f, 44); aim.y = ground(aim.x, -aim.z); const L = world.back.sunDir, tx = 124 / 4096; const rx = new THREE.Vector3(0, 1, 0).cross(L).normalize(), ry = new THREE.Vector3().crossVectors(L, rx); const a = aim.dot(rx), b = aim.dot(ry); aim.addScaledVector(rx, Math.round(a / tx) * tx - a).addScaledVector(ry, Math.round(b / tx) * tx - b);
  sun.target.position.copy(aim); sun.position.copy(aim).addScaledVector(L, 200);
  post.set({ blur, exposure: LOOKS[world.track.def.sky].exposure }); post.composer.render(dt);
}
function loop(now: number) {
  requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; if (busy || !world || document.hidden || manual) return; tick(clamp(raw, 0.001, 0.05));
  if (raw < 0.2) { slow = slow * 0.96 + raw * 0.04; if (++frames > 90 && slow > 0.0195 && scale > 0.75) { scale = Math.max(0.75, scale * 0.86); size(); frames = 0; } }   // stay smooth on slower machines
}
let manual = false;

(async () => {
  size(); const gl = new GLTFLoader(), base = `${import.meta.env.BASE_URL}assets/`; let got = 0; const get = (n: string) => gl.loadAsync(base + n).then((g) => { ui.wipe(true, (0.12 * ++got)); return g; });
  const [skier, trees, rocks] = await Promise.all([get('rider.glb'), get('trees.glb'), get('rocks.glb'), document.fonts.load('900 40px "Anybody Variable"')]); models = { skier, trees, rocks };
  hero = new Skier(new SkierModel(skier), { height: () => 0, normal: (_x: number, _s: number, o: any) => o.set(0, 1, 0), centre: () => 0, half: () => 10, kicker: () => 0 } as any, {
    land: (l) => { sound.thump(l.impact / 13); chase.bump(l.impact / 15); spray.burst(hero.pos, hero.vel, Math.min(130, 20 + l.impact * 11), 1.4 + l.impact * 0.24); if (!ending) run?.land(l); }, takeoff: () => sound.whoosh(), crash: (w) => { sound.crash(); chase.bump(1); spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), 60, 3.4); run?.crash(w); },
    thud: (v) => { sound.thump(clamp(v / 16, 0.12, 0.8)); chase.bump(v / 40); spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), Math.min(18, 3 + v * 1.6), 1 + v * 0.14); }, up: () => ui.pop('Up you get', '', 's'),
  });
  hero.model.wear(load); scene.add(hero.model.root);
  const looks: Loadout[] = [{ skis: 2, jacket: 5, pants: 1, head: 3, lens: 1, mask: 1, gloves: 1, pack: 3 }, { skis: 1, jacket: 4, pants: 2, head: 1, lens: 2, mask: 3, gloves: 0, pack: 1 }, { skis: 3, jacket: 3, pants: 3, head: 4, lens: 3, mask: 0, gloves: 2, pack: 3 }];
  extras = looks.map((l) => { const k = new Skier(new SkierModel(skier), hero.track); k.model.wear(l); scene.add(k.model.root); return k; });
  void sound.find(); await travel(0); go('menu'); requestAnimationFrame(loop);
  Object.assign(window, { game: { get hero() { return hero; }, get run() { return run; }, get world() { return world; }, get state() { return state; }, get busy() { return busy; }, get scale() { return scale; }, set scale(v: number) { scale = v; size(); }, get count() { return count; }, set count(v: number) { count = v; }, set manual(v: boolean) { manual = v; }, ui, sound, keys, tick, ride, travel, go, toMenu, cam, renderer, chase, post, TRACKS } });
})().catch((e) => { console.error(e); document.querySelector('#wipe b')!.textContent = 'Something didn’t load. Try refreshing.'; });
void (GEAR as Record<Slot, unknown>);

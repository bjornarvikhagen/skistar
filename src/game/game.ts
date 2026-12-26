import * as THREE from 'three';
import { Sound } from '../audio/sound';
import { U } from '../gfx';
import { clamp, damp, smooth } from '../math';
import { loadGear, pick } from '../skier/gear';
import { noInput } from '../skier/input';
import { SkierModel } from '../skier/model';
import { Skier } from '../skier/skier';
import { bestScore, recall, remember, saveBestScore } from '../storage';
import { type Screen, UI } from '../ui/ui';
import { Confetti } from '../world/confetti';
import { diamondDust } from '../world/dust';
import { LOOKS } from '../world/looks';
import { FLAT, medalsFor, TRACKS } from '../world/track';
import { ChaseCamera, gearCamera, MenuCamera, resultCamera } from './cameras';
import { STEP, StepClock } from './clock';
import { Controls } from './controls';
import { Friends } from './friends';
import { Pace } from './pace';
import { Run } from './run';
import { SnowEffects } from './snow';
import { Travel } from './travel';
import type { View } from './view';
import type { Models, World } from './world';

const COUNTDOWN = 2.6;
/** seconds from the finish line to the results */
const VICTORY_LAP = 3.4;
/** where on the track the gear room is */
const GEAR_ROOM = 26;

/** Ties everything together: which screen we are on, what happens there each frame, and what the player asked for. */
export class Game {
  state: Screen = 'none';
  hero!: Skier;
  run: Run | null = null;
  /** seconds left before the start */
  count = 0;
  /** tests set this and call `tick` themselves */
  manual = false;

  readonly sound = new Sound();
  readonly ui: UI;
  readonly controls: Controls;
  private snow = new SnowEffects();
  private confetti = new Confetti();
  private dust = diamondDust();
  private chase = new ChaseCamera();
  private menuCamera = new MenuCamera();
  readonly pace = new Pace();
  private clock = new StepClock();
  private friends!: Friends;
  private travel!: Travel;

  private gear = loadGear();
  private time = 0;
  private lastFrame = performance.now();
  /** seconds since the finish line, 0 before it */
  private finished = 0;
  /** a ride was asked for and the curtain is closing */
  private leaving = false;
  private helped = recall('helped') === '1';
  private hasRidden = false;

  constructor(readonly view: View) {
    const { snow, confetti, dust, sound } = this;
    view.scene.add(snow.spray.points, snow.trails.mesh, confetti.mesh, dust);
    view.onResize = (pixels) => snow.spray.setPictureHeight(pixels);
    this.ui = new UI(
      {
        select: (track) => void this.travel.show(track, () => this.showFriends()),
        ride: (track) => void this.ride(track),
        screen: (screen) => (screen === 'menu' ? this.toMenu() : this.go(screen)),
        tick: () => sound.tick(),
        mute: () => this.toggleSound(),
        gear: (gear) => {
          this.gear = gear;
          this.dress();
        },
        song: (file) => void this.addSong(file),
        resume: () => this.go('hud'),
        restart: () => void this.ride(this.ui.sel),
        next: () => void this.ride((this.ui.sel + 1) % TRACKS.length),
      },
      this.gear,
    );
    this.ui.showMute(sound.muted);
    sound.onchange = () => this.ui.song(sound.name);
    this.controls = new Controls({
      touched: () => sound.start(),
      key: (e) => this.key(e),
      left: () => {
        if (this.state === 'hud' && !this.finished) {
          this.go('pause');
        }
      },
      riding: () => this.state === 'hud',
    });
  }

  get world(): World {
    return this.travel.world!;
  }
  get busy() {
    return !this.travel || this.travel.busy;
  }

  async start(models: Models) {
    this.createHero(models);
    this.friends = new Friends(models.skier, this.view.scene);
    this.travel = new Travel(this.view.renderer, models, {
      curtain: (progress) => this.ui.wipe(true, progress),
      reveal: () => void this.ui.wipe(false),
      loaded: (world) => this.enterWorld(world),
    });
    void this.sound.findSong();
    await this.travel.show(0, () => this.showFriends());
    this.go('menu');
    requestAnimationFrame((now) => this.frame(now));
  }

  // --- the skier ---

  private createHero(models: Models) {
    const { sound, chase, snow } = this;
    const hero = new Skier(new SkierModel(models.skier), FLAT, {
      takeoff: () => sound.whoosh(),
      land: (landing) => {
        const { impact } = landing;
        sound.thump(impact / 13);
        chase.bump(impact / 15);
        snow.spray.burst(hero.pos, hero.vel, Math.min(130, 20 + impact * 11), 1.4 + impact * 0.24);
        if (!this.finished) {
          this.run?.land(landing);
        }
      },
      crash: (why) => {
        sound.crash();
        chase.bump(1);
        snow.spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), 60, 3.4);
        this.run?.crash(why);
      },
      thud: (force) => {
        sound.thump(clamp(force / 16, 0.12, 0.8));
        chase.bump(force / 40);
        const grains = Math.min(18, 3 + force * 1.6);
        snow.spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), grains, 1 + force * 0.14);
      },
      up: () => this.ui.pop('Up you get', '', 's'),
    });
    this.hero = hero;
    this.dress();
    this.view.scene.add(hero.model.root);
  }

  private dress() {
    this.hero.model.wear(this.gear);
    this.hero.stats = pick('skis', this.gear.skis).stats!;
  }

  private park(s: number) {
    this.hero.frozen = true;
    this.hero.reset(s);
  }

  // --- from place to place ---

  private enterWorld(world: World) {
    this.view.scene.add(world.group);
    this.view.lightFrom(world.back.env, LOOKS[world.track.def.sky]);
    for (const skier of this.skiers) {
      skier.track = world.track;
      skier.solids = (z, visit) => world.obstacles(z, visit);
    }
    this.snow.trails.clear();
  }

  /** Everyone on the mountain: you first, then the friends from the menu. */
  get skiers() {
    return [this.hero, ...this.friends.skiers];
  }

  /** The menu: friends carving past, seen from the hillside. */
  private showFriends() {
    this.friends.start();
    this.menuCamera.restart();
    this.hero.model.root.visible = this.state === 'gear';
    this.park(GEAR_ROOM);
    this.run = null;
  }

  go(screen: Screen) {
    const before = this.state;
    this.state = screen;
    this.ui.show(screen);
    this.controls.keys.clear();
    if (screen === 'gear') {
      this.hero.model.root.visible = true;
      this.park(GEAR_ROOM);
      this.hero.yaw = 0;
    } else if (screen === 'menu' && before === 'gear') {
      this.hero.model.root.visible = false;
    }
    this.lastFrame = performance.now();
  }

  toMenu() {
    this.finished = 0;
    const before = this.state;
    this.go('menu');
    if (before !== 'gear' && before !== 'none') {
      this.showFriends();
    }
  }

  async ride(track: number) {
    if (this.leaving || !this.travel) {
      return;
    }
    this.leaving = true;
    this.sound.start();
    (document.activeElement as HTMLElement | null)?.blur();
    this.ui.sel = track;
    await this.travel.enter(track, () => this.startRun());
  }

  private startRun() {
    this.leaving = false;
    this.friends.hide();
    this.hero.model.root.visible = true;
    this.park(0);
    this.snow.trails.clear();
    this.chase.snap = true;
    this.count = COUNTDOWN;
    this.finished = 0;
    this.run = new Run(this.world, this.hero, {
      pop: (title, detail, style) => this.ui.pop(title, detail, style),
      clap: (times) => this.sound.clap(times),
      confetti: (at, vel, pieces) => this.confetti.pop(at, vel, pieces),
    });
    this.ui.begin(this.world.track.def, !this.helped);
    this.go('hud');
    if (!this.hasRidden) {
      this.hasRidden = true;
      this.sound.restart();
    }
  }

  private showResult(run: Run) {
    const { def } = this.world.track;
    const score = Math.round(run.score);
    const before = bestScore(def.id);
    if (score > before) {
      saveBestScore(def.id, score);
    }
    this.ui.result({
      score,
      best: Math.max(before, score),
      isBest: score > before,
      medals: medalsFor(def, score),
      isLastTrack: this.ui.sel === TRACKS.length - 1,
      rows: run.summary(),
    });
    this.go('result');
  }

  // --- what the player does ---

  private async addSong(file: File) {
    const { sound, ui } = this;
    sound.start();
    try {
      await sound.use(file, file.name);
      ui.toast(`Playing ${sound.name}, ${Math.round(sound.bpm)} beats a minute`);
    } catch {
      ui.toast('That file couldn’t be played. Try an MP3, M4A or WAV.');
    }
  }

  private toggleSound() {
    this.sound.toggle();
    this.ui.showMute(this.sound.muted);
  }

  private key(e: KeyboardEvent) {
    if (this.leaving) {
      return;
    }
    const { state, ui } = this;
    if (state === 'hud' && (e.code === 'Space' || e.code.startsWith('Arrow'))) {
      e.preventDefault(); // no scrolling
    }
    if (e.repeat) {
      return;
    }
    const riding = state === 'hud' || state === 'pause';
    switch (e.code) {
      case 'KeyM':
        this.toggleSound();
        break;
      case 'Escape':
      case 'KeyP':
        if (riding) {
          this.go(state === 'hud' ? 'pause' : 'hud');
        } else if (state === 'gear' || state === 'result') {
          this.toMenu();
        }
        break;
      case 'KeyR':
        if (riding || state === 'result') {
          void this.ride(ui.sel);
        }
        break;
      default:
        if (state === 'menu') {
          this.menuKey(e);
        }
    }
  }

  private menuKey(e: KeyboardEvent) {
    const { ui } = this;
    if (e.code === 'ArrowRight') {
      ui.select(ui.sel + 1);
    } else if (e.code === 'ArrowLeft') {
      ui.select(ui.sel - 1);
    } else if (e.code === 'KeyG') {
      this.go('gear');
    } else if (e.code === 'Enter' || e.code === 'Space') {
      const onButton = (e.target as HTMLElement).closest?.('button,label,input');
      if (!onButton) {
        e.preventDefault();
        void this.ride(ui.sel);
      }
    }
  }

  // --- every frame ---

  private frame(now: number) {
    requestAnimationFrame((next) => this.frame(next));
    const seconds = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (this.busy || document.hidden || this.manual) {
      return;
    }
    this.tick(clamp(this.pace.even(seconds), 0.001, 0.05));
    this.view.adapt(seconds, this.pace.period);
  }

  /** Moves the game on by `dt` seconds and draws it. */
  tick(dt: number) {
    const { hero, sound, world, view, state } = this;
    const ground = (x: number, s: number) => world.track.height(x, s);
    this.time += dt;
    U.uTime.value = this.time;
    const beat = sound.beat(dt);
    U.uBeat.value = damp(U.uBeat.value, beat, 30, dt);
    this.ui.beat(beat, this.time);

    hero.model.gogglesUp = state === 'gear' || state === 'result' || this.finished > 0.6;
    const riding = state === 'hud';
    if (riding) {
      this.tickRide(this.run!, dt);
      this.chase.update(view.cam, hero, dt, this.time, beat);
    } else if (state === 'menu' || state === 'none') {
      this.tickMenu(dt);
    } else if (state === 'gear') {
      hero.step(dt, noInput());
      hero.model.root.rotateY(Math.PI + Math.sin(this.time * 0.32) * 1.15 - 0.35);
      gearCamera(view.cam, hero.pos, ground);
    } else if (state === 'result') {
      hero.step(dt, noInput());
      hero.model.pose.cheer = 1;
      resultCamera(view.cam, hero.pos, this.time, ground);
    }

    sound.mix(
      {
        speed: hero.speed,
        edge: hero.edge,
        air: !hero.grounded,
        flow: this.run?.flow ?? 0,
        down: hero.crashed > 0 && !hero.rising,
        riding: riding && this.count <= 0,
      },
      dt,
    );
    if (state !== 'pause') {
      this.snow.spray.update(dt, ground);
      this.confetti.update(dt);
      world.props.update(dt, view.cam.position);
    }
    world.show(view.cam);
    const visible = this.skiers.filter((skier) => skier.model.root.visible);
    for (const { model } of visible) {
      model.shade();
    }
    visible[0]?.model.shadeSnow();
    view.aimShadows(ground, world.back.sunDir);
    view.draw(dt, {
      blur: riding ? smooth(17, 40, hero.speed) * 0.095 : 0,
      exposure: LOOKS[world.track.def.sky].exposure,
    });
  }

  private tickMenu(dt: number) {
    const { friends, world } = this;
    this.clock.run(dt, friends.plan(world.track));
    friends.skiers.forEach((skier, i) => {
      this.snow.plough(skier, world.track, dt, i === 0);
    });
    this.menuCamera.update(this.view.cam, friends, world.track, dt);
    if (friends.anyoneNearTheEnd(world.track)) {
      friends.start();
      this.snow.trails.clear();
      this.menuCamera.cut();
    }
  }

  private tickRide(run: Run, dt: number) {
    const { hero, ui, world } = this;
    this.countDown(dt);
    // past the finish line the skier stops on their own
    const input = this.finished
      ? { ...noInput(), brake: hero.speed > 2.5 }
      : this.controls.read(!hero.grounded);
    this.clock.run(dt, () => {
      hero.step(STEP, input);
      if (!this.finished && !hero.frozen) {
        run.update(STEP);
      }
    });
    this.snow.plough(hero, world.track, dt, true);

    const progress = hero.s / world.track.def.length;
    ui.hud(run.score, run.mult, run.flow, hero.speed * 3.6, progress);
    if (!this.helped && progress > 0.09) {
      this.helped = true;
      remember('helped', '1');
      ui.hideHelp();
    }
    if (run.done && !this.finished) {
      this.finished = 0.001;
      this.celebrate();
    }
    const { pose } = hero.model;
    if (!this.finished) {
      pose.cheer = 0;
      return;
    }
    this.finished += dt;
    pose.cheer = damp(pose.cheer, this.finished > 0.9 ? 1 : 0, 5, dt);
    if (this.finished > VICTORY_LAP) {
      this.showResult(run);
    }
  }

  private countDown(dt: number) {
    if (this.count <= 0) {
      return;
    }
    this.count -= dt;
    this.ui.count(this.count > 0 ? String(Math.min(3, Math.ceil(this.count / 0.85))) : '');
    if (this.count <= 0) {
      this.hero.frozen = false;
      this.hero.vel.set(0, 0, -3.5);
      this.sound.whoosh();
    }
  }

  private celebrate() {
    const { pos, vel, s } = this.hero;
    for (const side of [-9, -4, 4, 9]) {
      const at = new THREE.Vector3(this.world.track.centre(s) + side, pos.y + 5, pos.z - 6);
      this.confetti.pop(at, vel.clone().multiplyScalar(0.5), 90);
    }
    this.sound.clap(4);
    this.ui.pop('Finish!', '', 'great');
  }
}

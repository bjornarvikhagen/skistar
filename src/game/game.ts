import * as THREE from 'three';
import { Multiplayer } from '../../multiplayer';
import { Sound } from '../audio/sound';
import { U } from '../gfx';
import { INDOOR_EXPOSURE } from '../indoors';
import { NIGHT_LIGHTS } from '../lamplight';
import { clamp, damp, lerp, smooth } from '../math';
import { lineFor } from '../people/lines';
import type { Person } from '../people/person';
import { loadGear, pick } from '../skier/gear';
import { noInput } from '../skier/input';
import { SkierModel } from '../skier/model';
import { Skier } from '../skier/skier';
import { bestScore, recall, remember, saveBestScore } from '../storage';
import { type Action, type Hint, type Screen, UI } from '../ui/ui';
import { Confetti } from '../world/confetti';
import { diamondDust } from '../world/dust';
import { SKIES, type SkyKey } from '../world/looks';
import { FLAT, Mountain } from '../world/mountain';
import { medalsFor } from '../world/pistes';
import { Snowfall } from '../world/snowfall';
import { Avalanche } from './avalanche';
import { ChaseCamera, gearCamera } from './cameras';
import { STEP, StepClock } from './clock';
import { collide } from './collisions';
import { Controls } from './controls';
import { Crowd } from './crowd';
import { Errands } from './errands';
import { Foley } from './foley';
import { Friends } from './friends';
import { Intro } from './intro';
import { Locals } from './locals';
import { OnFoot } from './on-foot';
import { OnLift } from './on-lift';
import { Pace } from './pace';
import { Party } from './party';
import { Run } from './run';
import { SnowEffects } from './snow';
import { Travel } from './travel';
import type { View } from './view';
import type { Models, World } from './world';

const COUNTDOWN = 2.6;
/** seconds from the finish line to the results */
const RESULTS_AFTER = 1.6;
/** seconds the results stay on the screen by themselves */
const RESULTS_FOR = 26;
/** Skiing past this line on the summit starts a run, metres down. */
const START_LINE = 34;
/** where the gear room is when it is opened from the menu */
const GEAR_ROOM = 26;
/** where you start in the village: this many metres in front of the lodge */
const DOORSTEP = 15;
/** metres from the lift, and the highest speed, for getting on */
const LIFT_REACH = 9;
const SLOW = 4;
/** metres from the map and the gear on the walls of the lodge */
const THING_REACH = 1.6;
/** metres from the door where it opens */
const DOOR_REACH = 4.2;

const above = (at: THREE.Vector3, height: number) => at.clone().setY(at.y + height);
const headAt = (at: THREE.Vector3) => above(at, 1.25);
/** Just over someone's head. */
const headOf = ({ model, activity }: Person) => above(model.root.position, activity === 'sit' ? 1.55 : 2);

/** Ties everything together: which screen we are on, what happens there each frame, and what the player asked for. */
export class Game {
  state: Screen = 'none';
  /** how you get around: `hero` skis, `foot` walks and `lift` rides up */
  mode: 'ski' | 'walk' | 'lift' = 'ski';
  hero!: Skier;
  foot!: OnFoot;
  lift!: OnLift;
  /** the trip down that is being scored */
  run: Run | null = null;
  /** seconds left before the start */
  count = 0;
  /** tests set this and call `tick` themselves */
  manual = false;

  readonly mountain = new Mountain();
  readonly sound = new Sound();
  readonly ui: UI;
  readonly controls: Controls;
  readonly pace = new Pace();
  readonly snow = new SnowEffects();
  private confetti = new Confetti();
  private dust = diamondDust();
  private snowfall = new Snowfall();
  private chase = new ChaseCamera();
  private intro!: Intro;
  private previewLight = true;
  private friends!: Friends;
  private multiplayer!: Multiplayer;
  /** fell while on foot: the skis come off again afterwards */
  private wasKnocked = false;
  /** when a run starts for everyone at once, on the clock of `performance.now()` */
  private startAt?: number;
  private crowd!: Crowd;
  private errands!: Errands;
  private locals!: Locals;
  private avalanche!: Avalanche;
  private party!: Party;
  /** the player dances along at the afterski */
  private isDancing = false;
  private foley!: Foley;
  /** what the person beside the player says on the lift, and where their head is */
  private chat = { chair: -1, next: 0, at: new THREE.Vector3() };
  private travel: Travel;

  private gear = loadGear();
  private time = 0;
  private lastFrame = performance.now();
  /** seconds since the finish line, 0 before it */
  private finished = 0;
  /** seconds the results have been showing */
  private resultsFor = 0;
  /** the curtain is closing for a ride */
  private leaving = false;
  private models!: Models;
  /** the gear room and the map go back to where they were opened */
  private cameFrom: Screen = 'menu';
  private helped = recall('helped') === '1';
  private hasRidden = false;

  constructor(readonly view: View) {
    const { snow, confetti, dust, sound } = this;
    view.scene.add(snow.spray.points, snow.trails.mesh, confetti.mesh, dust, this.snowfall.points);
    view.onResize = (pixels) => {
      snow.spray.setPictureHeight(pixels);
      this.snowfall.setPictureHeight(pixels);
    };
    this.travel = new Travel({
      curtain: (progress) => this.ui.wipe(true, progress),
      reveal: () => void this.ui.wipe(false),
    });
    this.ui = new UI(
      {
        select: (piste) => this.intro.select(piste),
        ride: (piste) => void this.ride(piste),
        village: () => void this.startInVillage(),
        sky: (sky) => this.changeSky(sky),
        weather: (weather) => {
          this.world.setWeather(weather);
          this.showSky();
        },
        nextSky: () => {
          const now = SKIES.findIndex(({ key }) => key === this.world.sky);
          this.changeSky(SKIES[(now + 1) % SKIES.length].key);
        },
        back: () => this.back(),
        screen: (screen) => (screen === 'menu' ? this.toMenu() : this.open(screen)),
        tick: () => sound.tick(),
        mute: () => this.toggleSound(),
        gear: (gear) => {
          this.gear = gear;
          this.dress();
        },
        song: (file) => void this.addSong(file),
        resume: () => this.go('hud'),
        restart: () => void this.ride(this.ui.sel),
      },
      this.gear,
      this.mountain,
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
      playing: () => this.state === 'hud',
      looking: () => this.mode !== 'ski',
    });
  }

  get world(): World {
    return this.travel.world!;
  }
  get busy() {
    return this.travel.busy;
  }

  async start(models: Models) {
    const { mountain, view } = this;
    this.models = models;
    this.createHero(models);
    this.friends = new Friends(models.skier, view.scene, mountain, this.snow);
    void this.sound.findSong().then(() => this.sound.findPartySong());
    await this.travel.load(mountain, view.renderer, models, () => this.settleIn());
    this.multiplayer = new Multiplayer(this, models.skier);
    this.go('menu');
    requestAnimationFrame((now) => this.frame(now));
  }

  /** The mountain is there: let everyone onto it. */
  private async settleIn() {
    const { world, mountain, hero } = this;
    this.view.scene.add(world.group);
    for (const skier of this.skiers) {
      skier.track = mountain;
      skier.solids = (x, z, visit) => world.obstacles(x, z, visit);
      skier.walls = (p, radius) => world.keepOut(p, radius);
    }
    hero.solids = (x, z, visit) => {
      world.obstacles(x, z, visit);
      this.multiplayer?.bodies(visit);
      this.locals.bodies(visit);
      this.party.bodies(x, z, visit);
      this.crowd.bodies(x, z, visit);
    };
    this.crowd = new Crowd(world, this.models);
    this.locals = new Locals(world, this.models);
    this.errands = new Errands(
      {
        ...{ world, crowd: this.crowd, foot: this.foot, model: hero.model },
        gear: () => this.gear,
        wear: (slot, option) => this.ui.change(slot, option),
        says: (name, line, at) => this.ui.says(name, line, at),
        wax: () => {
          hero.waxed = true;
          this.sound.skate();
          this.ui.pop('Fresh wax', 'Faster until the next finish line', 's');
        },
        hasWax: () => hero.waxed,
        nap: () => void this.nap(),
        click: () => this.sound.grab(),
      },
      this.models.lodge,
    );
    this.party = new Party(world.stage, this.models);
    this.avalanche = new Avalanche(world, {
      warn: () => this.ui.pop('Avalanche!', 'Straight down, don’t look back', 'bad'),
      caught: () => hero.crash('Taken by the avalanche'),
      escaped: (closest) => this.run?.outrun(closest),
      shake: (amount) => this.chase.bump(amount),
    });
    this.view.scene.add(this.crowd.group, this.locals.group, this.party.group, this.avalanche.cloud.mesh);
    this.foley = new Foley(this.sound, world);
    this.lift = new OnLift(world.props.lift, hero.model, (x, s) => mountain.height(x, s));
    this.intro = new Intro(this.friends, world);
    this.showFriends();
    this.showSky();
    this.view.lightFrom(world.back.env, world.back.look);
    await this.view.warmUp();
  }

  // --- the skier ---

  private createHero(models: Models) {
    const { sound, chase, snow } = this;
    const hero = new Skier(new SkierModel(models.skier, { mug: true, hungry: true }), FLAT, {
      takeoff: (power) => {
        if (power) {
          sound.jump(power);
        }
      },
      land: (landing) => {
        const { impact, quality } = landing;
        sound.land(impact / 13, this.foley.deep(hero.pos.x, hero.pos.z), quality !== 'sketchy');
        chase.bump(impact / 15);
        snow.spray.burst(hero.pos, hero.vel, Math.min(130, 20 + impact * 11), 1.4 + impact * 0.24);
        if (!this.finished) {
          this.run?.land(landing);
        }
      },
      clank: (force) => {
        sound.clank(force);
        chase.bump(force * 0.25);
      },
      slide: (ride) => {
        if (!this.finished) {
          this.run?.slide(ride);
        }
      },
      crash: (why) => {
        sound.crash();
        chase.bump(1);
        snow.spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), 60, 3.4);
        this.run?.crash(why);
      },
      thud: (force) => {
        sound.thud(force / 16);
        chase.bump(force / 40);
        const grains = Math.min(18, 3 + force * 1.6);
        snow.spray.burst(hero.pos, hero.vel.clone().multiplyScalar(0.3), grains, 1 + force * 0.14);
      },
      up: () => {
        this.ui.pop('Up you get', '', 's');
        if (this.wasKnocked) {
          this.stepOut();
        }
      },
    });
    this.hero = hero;
    this.foot = new OnFoot(hero.model);
    this.dress();
    this.view.scene.add(hero.model.root);
  }

  private dress() {
    this.hero.model.wear(this.gear);
    this.hero.stats = pick('skis', this.gear.skis).stats!;
  }

  /** Everyone who skis: you first, then your friends. */
  get skiers() {
    return [this.hero, ...this.friends.skiers];
  }

  // --- screens ---

  go(screen: Screen) {
    this.state = screen;
    this.ui.show(screen);
    this.controls.keys.clear();
    this.lastFrame = performance.now();
  }

  /** Opens the gear room or the map, or pauses; `back` returns. */
  private open(screen: Screen) {
    if (screen === 'gear' || screen === 'map') {
      this.cameFrom = this.state === 'pause' ? 'hud' : this.state;
    }
    if (screen === 'gear' && this.cameFrom === 'menu') {
      this.hero.model.root.visible = true;
      this.onSkis(GEAR_ROOM, 0);
      this.hero.frozen = true;
    }
    this.go(screen);
  }
  private back() {
    if (this.cameFrom === 'menu') {
      this.hero.model.root.visible = false;
      this.intro.select(this.ui.sel);
    }
    this.go(this.cameFrom);
  }

  /** Back to the film behind the menu. */
  toMenu() {
    this.go('menu');
    this.showFriends();
  }
  private showFriends() {
    this.locals.hide();
    this.intro.select(this.ui.sel);
    this.hero.model.root.visible = false;
    this.hero.frozen = true;
    this.run = null;
    this.finished = 0;
    this.ui.hideResult();
  }

  private changeSky(sky: SkyKey) {
    this.previewLight = false;
    this.world.setSky(sky);
    this.showSky();
  }
  /** The menus say what time it is and what the weather does. */
  private showSky() {
    const { sky, weather } = this.world;
    this.ui.showSky(sky, weather.mode);
  }

  // --- from place to place ---

  /** Behind the curtain: `arrive` puts the player somewhere, and then they play. */
  private async leaveFor(arrive: () => void) {
    if (this.leaving || !this.world) {
      return;
    }
    this.leaving = true;
    this.sound.start();
    (document.activeElement as HTMLElement | null)?.blur();
    await this.travel.go(() => {
      this.leaving = false;
      this.friends.hide();
      this.hero.model.root.visible = true;
      this.snow.trails.clear();
      this.run = null;
      this.avalanche.stop();
      this.finished = this.count = 0;
      this.ui.count('');
      this.ui.hideResult();
      arrive();
      this.meetLocals();
      this.go('hud');
      if (!this.hasRidden) {
        this.hasRidden = true;
        this.sound.restart();
      }
    });
  }

  /** The people who ski here are wherever the player is. In a room the other players take their place. */
  private meetLocals(company?: number) {
    if (this.multiplayer.connected) {
      this.locals.hide();
    } else {
      this.locals.scatter(this.hero.pos, this.mountain.nearest(this.hero.pos.x, this.hero.s).index, company);
    }
  }

  /** To the top of a run, with a countdown. */
  async ride(piste: number, startAt?: number) {
    this.ui.sel = piste;
    await this.leaveFor(() => {
      this.onSkis(2, this.mountain.pistes[piste].centre(2) + this.multiplayer.offset);
      this.startAt = startAt;
      this.hero.frozen = true;
      this.count = COUNTDOWN;
      this.beginRun();
    });
  }

  async startInVillage() {
    await this.leaveFor(() => {
      const { at, yaw } = this.world.lodge.door;
      const x = at.x - Math.sin(yaw) * DOORSTEP + Math.cos(yaw) * this.multiplayer.offset;
      const z = at.z + Math.cos(yaw) * DOORSTEP + Math.sin(yaw) * this.multiplayer.offset;
      this.onFoot(new THREE.Vector3(x, this.world.floor(x, z), z), yaw);
    });
  }

  /** Eyes shut, and it is the next time of day. */
  private async nap() {
    if (this.leaving || this.busy) {
      return;
    }
    this.leaving = true;
    await this.ui.wipe(true, 1);
    const now = SKIES.findIndex(({ key }) => key === this.world.sky);
    const { key, name } = SKIES[(now + 1) % SKIES.length];
    this.changeSky(key);
    await new Promise((done) => setTimeout(done, 700));
    await this.ui.wipe(false);
    this.leaving = false;
    this.ui.pop('Good nap', name, 's');
  }

  private beginRun() {
    this.finished = 0;
    this.run = new Run(this.world, this.hero, {
      pop: (title, detail, style) => this.ui.pop(title, detail, style),
      clap: (times) => this.sound.clap(times),
      confetti: (at, vel, pieces) => this.confetti.pop(at, vel, pieces),
      enter: ({ def, index }) => {
        this.ui.sel = index;
        this.ui.pop(def.name, '', 's');
      },
    });
    this.ui.begin();
  }

  /** Puts the skis on at a place. */
  private onSkis(s: number, x: number) {
    const { hero } = this;
    this.emptyHands();
    this.isDancing = false;
    this.avalanche?.stop();
    this.foot.stop();
    this.wasKnocked = false;
    this.mode = 'ski';
    hero.model.gear = 'on';
    hero.model.pose.walk = hero.model.pose.sit = hero.model.pose.dance = 0;
    hero.frozen = false;
    hero.reset(s, x);
    this.chase.snap = true;
  }
  /** Gets up from a seat and puts the cocoa away, at once. */
  private emptyHands() {
    this.foot.leaveSeat();
    this.errands?.drop();
    this.hero.model.pose.mug = 0;
  }
  private stepIn() {
    this.errands.drop();
    this.foot.stepIn();
  }
  /** The skis that were put on by hand: right here, facing the same way, standing still. */
  private steppedIn() {
    const { hero, foot } = this;
    this.emptyHands();
    this.mode = 'ski';
    hero.model.gear = 'on';
    hero.model.pose.walk = hero.model.pose.dance = 0;
    this.isDancing = false;
    hero.frozen = false;
    hero.stand(foot.walker.pos, foot.walker.yaw);
    this.chase.takeOver(this.view.cam, foot.walker.yaw, hero.pos);
  }
  /** Another player crashed into you: `x` and `z` are what that does to your speed. */
  knock(x: number, z: number, why: string) {
    const { hero, foot, mode, world } = this;
    if (
      this.state !== 'hud' ||
      this.leaving ||
      this.count > 0 ||
      hero.crashed ||
      hero.isSafe ||
      mode === 'lift'
    ) {
      return;
    }
    if (mode === 'walk') {
      const { pos, yaw } = foot.walker;
      if (world.boards(pos.x, pos.z) !== null) {
        return; // nobody skis in there
      }
      foot.stop();
      this.steppedIn();
      hero.yaw = yaw;
      this.wasKnocked = true;
    }
    hero.vel.x += x;
    hero.vel.z += z;
    hero.crash(why);
  }
  /** Takes them off, on the spot. */
  private stepOut() {
    const { hero } = this;
    this.wasKnocked = false;
    const { yaw } = hero;
    this.mode = 'walk';
    hero.stand(hero.pos.clone(), yaw);
    hero.frozen = true;
    this.foot.stepOut(hero.pos.clone(), yaw);
  }
  /** Puts someone down on foot. */
  private onFoot(at: THREE.Vector3, yaw: number, pitch?: number) {
    this.wasKnocked = false;
    this.mode = 'walk';
    this.hero.reset(-at.z, at.x); // nobody walks off in the middle of a fall
    this.hero.frozen = true;
    this.hero.model.gear = 'carried';
    this.foot.start(at, yaw, pitch);
  }
  private onLift() {
    const { hero, foot } = this;
    this.emptyHands();
    const yaw = this.mode === 'walk' ? foot.walker.yaw : hero.yaw;
    this.wasWalking = this.mode === 'walk';
    this.lift.start(hero.pos, yaw);
    this.locals.join(this.lift.chair);
    this.chat.chair = -1;
    this.mode = 'lift';
    this.run = null;
    this.finished = 0;
    hero.frozen = true;
  }
  private wasWalking = false;

  private leaveLift() {
    const { hero, lift } = this;
    if (this.wasWalking) {
      // Walk straight through the opening between the ski racks.
      const { floor } = this.world.stage;
      const yaw = Math.atan2(floor.x - lift.pos.x, lift.pos.z - floor.z);
      this.onFoot(lift.pos, lift.looked ? lift.yaw : yaw, lift.looked ? undefined : -0.04);
      return;
    }
    this.onSkis(-lift.pos.z, lift.pos.x);
    hero.yaw = lift.yaw;
    hero.vel.set(0, 0, -3);
    if (!lift.looked) {
      this.chase.takeOver(this.view.cam, lift.arrivalYaw, hero.pos);
    }
  }
  private skipLift() {
    void this.travel.go(() => {
      this.lift.skip();
      this.hero.pos.copy(this.lift.pos);
      this.meetLocals(this.lift.chair);
    });
  }
  /** Lets go of the chair, and falls down to the snow with the skis on. */
  private jumpOff() {
    const { hero, lift } = this;
    const at = lift.pos.clone();
    // pushing off against the seat takes away some of the speed uphill
    const vel = lift.speed(new THREE.Vector3()).multiplyScalar(0.55);
    this.onSkis(-at.z, at.x);
    hero.model.root.visible = true;
    hero.dropFrom(at, vel, lift.yaw);
    this.chase.takeOver(this.view.cam, hero.yaw, hero.pos);
    this.ui.pop('Geronimo!', '', 's');
  }

  /** The person beside the player has something to say now and then. */
  private chatOnLift(dt: number) {
    const { chat, lift, ui } = this;
    const companion =
      lift.phase === 'riding' && lift.left > 9 ? this.locals.companion(lift.chair) : undefined;
    if (!companion) {
      return;
    }
    const { person } = companion;
    if (chat.chair !== lift.chair) {
      Object.assign(chat, { chair: lift.chair, next: 5 });
    }
    chat.at.copy(companion.at).setY(companion.at.y + 1.5);
    chat.next -= dt;
    person.model.lookAt = chat.next > 40 || chat.next < 1 ? headAt(this.hero.pos) : null;
    if (chat.next <= 0) {
      const { name, line } = lineFor(person);
      ui.says(name, line, chat.at);
      chat.next = 46;
    }
  }

  // --- what the player can do where they are ---

  private actions(): Action[] {
    const { mode, hero, world, lift } = this;
    if (this.count > 0 || hero.crashed || this.leaving || (mode === 'walk' && this.foot.isChanging)) {
      return [];
    }
    if (mode === 'lift') {
      const view = lift.ownEyes ? 'See yourself' : 'Your own eyes';
      const actions: Action[] = [];
      if (lift.phase === 'riding' && lift.left > 12) {
        actions.push(
          { key: 'E', label: view, run: () => lift.switchView() },
          { key: 'Space', label: 'Skip to the top', run: () => this.skipLift() },
        );
      }
      if (lift.canJump) {
        actions.push({ key: 'F', label: 'Jump off', run: () => this.jumpOff() });
      }
      return actions;
    }
    const actions: Action[] = [];
    const speed = mode === 'walk' ? 0 : hero.speed;
    if (hero.pos.distanceTo(world.props.lift.boarding) < LIFT_REACH && speed < SLOW) {
      actions.push({
        key: 'E',
        label: 'Ride the lift',
        at: above(world.props.lift.boarding, 2.1),
        run: () => this.onLift(),
      });
    }
    if (mode === 'walk') {
      const thing = world.lodge.things.find(({ at }) => at.distanceTo(hero.pos) < THING_REACH);
      if (thing?.kind === 'map') {
        actions.push({
          key: 'E',
          label: 'Look at the map',
          at: above(thing.at, 2),
          run: () => this.open('map'),
        });
      } else if (thing) {
        actions.push({
          key: 'E',
          label: 'Change gear',
          at: above(thing.at, 2),
          run: () => this.open('gear'),
        });
      }
      const waiting = actions.length ? undefined : this.locals.near(hero.pos);
      if (waiting) {
        actions.push({
          key: 'E',
          label: 'Talk',
          at: headOf(waiting),
          run: () => {
            const { name, line } = lineFor(waiting, 'queue');
            this.ui.says(name, line, headOf(waiting));
          },
        });
      }
      if (!actions.length && this.party.isOnFloor(hero.pos)) {
        const guest = this.party.near(hero.pos);
        if (guest) {
          actions.push({
            key: 'E',
            label: 'Talk',
            at: headOf(guest),
            run: () => {
              const { name, line } = this.party.talk(guest);
              this.ui.says(name, line, headOf(guest));
            },
          });
        }
        actions.push({
          key: 'Space',
          label: this.isDancing ? 'Stop dancing' : 'Dance',
          run: () => {
            this.isDancing = !this.isDancing;
            hero.model.gear = this.isDancing ? 'off' : 'carried';
          },
        });
      }
      if (!actions.length) {
        actions.push(...this.errands.actions(hero.pos));
      }
      const someone = actions.length ? undefined : this.crowd.near(hero.pos);
      if (someone) {
        actions.push({
          key: 'E',
          label: 'Talk',
          at: headOf(someone),
          run: () => {
            const { name, line } = this.crowd.talk(someone, hero.pos);
            this.ui.says(name, line, headOf(someone));
          },
        });
      }
      if (world.boards(hero.pos.x, hero.pos.z) === null && !this.foot.seat) {
        actions.push({ key: 'F', label: 'Skis on', run: () => this.stepIn() });
      }
    } else if (hero.grounded && speed < 2.5) {
      actions.push(
        { key: 'W', label: Math.abs(hero.yaw) > 1.9 ? 'Climb' : 'Push off', run: () => hero.pushOff() },
        { key: 'F', label: 'Skis off', run: () => this.stepOut() },
      );
    }
    return actions;
  }

  /** One thing to try right now: on the first trip down, and for a moment on the lift. */
  private hint(): Hint | null {
    const { mode, hero, lift, helped, run, mountain } = this;
    if (mode === 'lift') {
      return lift.phase === 'riding' && !lift.looked ? { keys: '← → ↑ ↓', text: 'look around' } : null;
    }
    if (mode !== 'ski' || helped || !run || hero.crashed) {
      return null;
    }
    if (hero.sliding) {
      return { keys: '← →', text: 'turn', more: { keys: 'Space', text: 'jump off' } };
    }
    if (!hero.grounded) {
      return hero.airTime > 0.12 ? { keys: '← →', text: 'spin', more: { keys: '↑ ↓', text: 'flip' } } : null;
    }
    const jump = mountain.jumps.some(
      (j) => j.s > hero.s && j.s - hero.s < 60 && Math.abs(j.x - hero.pos.x) < 14,
    );
    if (jump) {
      return { keys: 'Space', text: 'hold, let go at the edge' };
    }
    return hero.s < 90
      ? { keys: '← →', text: 'carve' }
      : { keys: '↑', text: 'tuck', more: { keys: '↓', text: 'brake' } };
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
    switch (e.code) {
      case 'KeyM':
        this.toggleSound();
        break;
      case 'Escape':
      case 'KeyP':
        if (state === 'hud' || state === 'pause') {
          this.go(state === 'hud' ? 'pause' : 'hud');
        } else if (state === 'gear' || state === 'map') {
          this.back();
        }
        break;
      case 'KeyR':
        if (state === 'hud' || state === 'pause') {
          void this.ride(ui.sel);
        }
        break;
      default:
        if (state === 'menu') {
          this.menuKey(e);
        } else if (state === 'hud') {
          ui.act(e.code.replace('Key', ''));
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
      this.open('gear');
    } else if (e.code === 'KeyL') {
      void this.startInVillage();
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
    if (!this.view.wiped && seconds < this.view.frameTime(this.pace.period) - this.pace.period / 2) {
      return; // the picture stays for another refresh
    }
    this.lastFrame = now;
    if (this.busy || document.hidden || this.manual) {
      return;
    }
    // before drawing: a new resolution wipes the screen
    this.view.adapt(seconds, this.pace.period);
    this.tick(clamp(this.pace.even(seconds), 0.001, 0.05));
  }

  /** Moves the game on by `dt` seconds and draws it. */
  tick(dt: number) {
    const { hero, sound, world, view, state, mountain } = this;
    const ground = (x: number, s: number) => mountain.height(x, s);
    this.time += dt;
    U.uTime.value = this.time;
    const ownBeat = sound.beat(dt);
    // near the DJ everything moves to that song
    const beat = this.state === 'hud' && this.toParty < 60 ? sound.partyBeat(ownBeat) : ownBeat;
    U.uBeat.value = damp(U.uBeat.value, beat, 30, dt);
    this.ui.beat(beat, this.time);

    const filming = state === 'menu' || state === 'none';
    if (state !== 'pause' && state !== 'map') {
      this.snow.spray.update(dt, ground);
      world.move(dt, view.cam.position, hero.pos);
      if (filming) {
        this.intro.update(view.cam, dt, beat);
      }
      const { sky } = world;
      const preview = filming && this.previewLight ? this.intro : undefined;
      world.pass(dt, preview?.light);
      if (world.sky !== sky) {
        this.showSky();
      }
      this.snowfall.update(Math.max(world.weather.snow, preview?.snow ?? 0));
      this.confetti.update(dt);
      const { cabins } = world.village;
      for (const house of [world.lodge, ...cabins.list]) {
        house.someoneAtDoor =
          (this.mode === 'walk' && hero.pos.distanceTo(house.doorway) < DOOR_REACH) ||
          this.multiplayer.nearDoor(house.doorway, DOOR_REACH);
      }
      world.lodge.update(dt, beat, view.cam.position);
      cabins.update(dt, view.cam.position);
      this.party.update(dt, sound.partyBeat(beat), view.cam.position);
      this.crowd.update(dt, U.uBeat.value, view.cam.position, hero.pos);
      this.locals.update(dt, view.cam.position, this.snow, hero.pos, this.mode === 'ski' && hero.speed > 6);
    }
    const skiing = state === 'hud' && this.mode === 'ski';
    hero.model.gogglesUp = !skiing || this.finished > 0.6;
    if (state === 'hud') {
      this.tickPlay(dt, beat);
    } else if (state === 'gear') {
      this.tickGear(dt);
    }

    this.foley.update(dt, {
      mode: this.mode,
      playing: state === 'hud',
      started: this.count <= 0,
      flow: this.run?.flow ?? 0,
      hero,
      walking: this.mode === 'walk' ? this.foot.walker.speed : 0,
      lift: this.lift,
      locals: this.locals,
      toParty: this.toParty,
      onRun: !!this.run && hero.s > START_LINE,
      avalanche: this.avalanche.near,
      cam: view.cam,
    });
    const onMountain =
      state === 'hud' ||
      state === 'pause' ||
      ((state === 'map' || state === 'gear') && this.cameFrom === 'hud');
    this.multiplayer.tick(dt, this.gear, onMountain);
    world.show(view.cam);
    this.dust.visible = !world.isIndoors(view.cam.position);
    const visible = this.skiers.filter((skier) => skier.model.root.visible);
    for (const { model } of visible) {
      model.shade();
    }
    visible[0]?.model.shadeSnow();
    this.lightHeadlamp();
    view.lightFrom(world.back.env, world.back.look);
    view.aimShadows(ground, world.back.sunDir);
    view.draw(dt, {
      blur: skiing ? smooth(17, 40, hero.speed) * 0.095 : filming ? this.intro.blur : 0,
      exposure: lerp(world.back.look.exposure, INDOOR_EXPOSURE, world.howFarIn(view.cam.position)),
    });
  }

  /** Metres to the afterski. */
  private get toParty() {
    return this.party.distance(this.hero.pos);
  }

  /** When it gets dark, a lamp on the helmet shows the way. */
  private lightHeadlamp() {
    const { hero, world, mode, state } = this;
    const { uTorch, uTorchWay } = NIGHT_LIGHTS;
    const player = state === 'hud' && !world.isIndoors(hero.pos);
    const rider = state === 'menu' ? this.intro.skier : player ? hero : undefined;
    const strength = 5.5 * smooth(0.25, 0.8, U.uNight.value);
    if (!rider || !strength) {
      uTorch.value.w = 0;
      return;
    }
    const skiing = rider !== hero || mode === 'ski';
    const yaw = skiing ? rider.yaw + rider.spin : mode === 'walk' ? this.foot.walker.yaw : this.lift.yaw;
    uTorchWay.value.set(Math.sin(yaw), skiing ? -0.42 : -0.3, -Math.cos(yaw)).normalize();
    uTorch.value.set(rider.pos.x, rider.pos.y + 1.75, rider.pos.z, strength);
  }

  private tickGear(dt: number) {
    const { hero, view } = this;
    const ground = (x: number, s: number) => this.mountain.height(x, s);
    if (this.mode === 'ski') {
      const frozen = hero.frozen;
      hero.frozen = true;
      hero.step(dt, noInput());
      hero.frozen = frozen;
      hero.model.root.rotateY(Math.PI + Math.sin(this.time * 0.32) * 1.15 - 0.35);
      gearCamera(view.cam, hero.pos, Math.PI, ground);
    } else {
      // turn away from the rack, towards the room
      const yaw = this.foot.walker.yaw + Math.PI;
      hero.model.root.rotation.set(0, -yaw + Math.sin(this.time * 0.32) * 1.15 - 0.35, 0);
      hero.model.update(dt);
      gearCamera(view.cam, hero.pos, yaw, (x, s) => this.world.floor(x, -s));
    }
  }

  private tickPlay(dt: number, beat: number) {
    const { hero, ui, controls, view, world, mode } = this;
    for (const key of controls.padKeys()) {
      ui.act(key);
    }
    if (mode === 'ski') {
      this.tickSkis(dt, beat);
    } else if (mode === 'walk') {
      const isOnSkis = this.foot.tick(
        dt,
        controls,
        world,
        this.crowd,
        view.cam,
        () => this.sound.click(),
        (p, radius) => {
          this.multiplayer.push(p, radius);
          this.locals.push(p, radius);
          this.party.push(p, radius);
        },
      );
      this.dance(dt);
      this.errands.update(dt);
      hero.pos.copy(this.foot.walker.pos);
      if (isOnSkis) {
        this.steppedIn();
      }
    } else {
      this.lift.seat = this.multiplayer.seat;
      const isOff = this.lift.tick(dt, controls.lookWithKeys(dt), this.time, view.cam);
      hero.pos.copy(this.lift.pos);
      this.chatOnLift(dt);
      if (isOff) {
        this.leaveLift();
      }
    }
    if (this.multiplayer.connected) {
      this.locals.hide();
    }

    ui.youAreHere(hero.pos.x, hero.s);
    ui.prompt(this.actions(), view.cam);
    ui.hint(this.hint());
    if (ui.showsResult) {
      this.resultsFor += dt;
      if (this.resultsFor > RESULTS_FOR) {
        ui.hideResult();
      }
    }
    const { run } = this;
    ui.hud({
      ...(run ? { score: run.score, mult: run.mult, flow: run.flow } : {}),
      kmh: this.mode === 'ski' ? hero.speed * 3.6 : undefined,
    });
  }

  /** On the dance floor with everyone else, until the feet want to go somewhere. */
  private dance(dt: number) {
    const { model } = this.hero;
    if (this.isDancing && (this.foot.walker.speed > 0.3 || !this.party.isOnFloor(this.hero.pos))) {
      this.isDancing = false;
      model.gear = 'carried';
    }
    model.beat = this.party.beats.count;
    model.ease({ dance: this.isDancing ? 1 : 0 }, 5, dt);
  }

  private tickSkis(dt: number, beat: number) {
    const { hero, ui, mountain } = this;
    this.countDown(dt);
    if (!this.run && !hero.frozen && hero.s > START_LINE && hero.s < START_LINE + 30 && hero.vel.z < 0) {
      this.beginRun();
      ui.pop(mountain.nearest(hero.pos.x, hero.s).def.name);
    }
    const { run } = this;
    hero.coasting = !run || this.finished > 0;
    const input = this.controls.read(!hero.grounded && !hero.sliding);
    this.heroClock.run(dt, () => {
      hero.step(STEP, input);
      const near = collide(this.world, hero);
      this.multiplayer.collide(hero, STEP);
      this.locals.collide(hero);
      if (run && !this.finished && !hero.frozen) {
        run.update(STEP);
        run.shave(near);
      }
    });
    this.snow.plough(hero, mountain, dt, true);
    this.avalanche.update(dt, hero, this.snow, !!run && !this.finished && !this.multiplayer.connected);
    if (!this.helped && this.run && hero.s > 330) {
      this.helped = true;
      remember('helped', '1');
    }

    const { pose } = hero.model;
    if (run?.done && !this.finished) {
      this.finished = 0.001;
      this.celebrate();
    }
    if (this.finished) {
      const before = this.finished;
      this.finished += dt;
      if (run && before <= RESULTS_AFTER && this.finished > RESULTS_AFTER) {
        this.showResult(run);
        this.run = null;
      }
    }
    const cheers = this.finished > 0.9 && this.finished < 5 && hero.grounded && !hero.crashed;
    pose.cheer = damp(pose.cheer, cheers ? 1 : 0, 5, dt);
    const { cam } = this.view;
    this.chase.update(cam, hero, dt, this.time, beat);
    // stay on this side of the lodge's walls
    const eyes = above(hero.pos, 1.2);
    const free = this.world.sightLine(eyes, cam.position);
    if (free < 1) {
      cam.position.lerpVectors(eyes, cam.position, Math.max(0.25, free));
    }
  }
  private heroClock = new StepClock();
  /** the number on the screen */
  private counted = '';

  private countDown(dt: number) {
    if (this.count <= 0) {
      return;
    }
    this.count = this.startAt === undefined ? this.count - dt : (this.startAt - performance.now()) / 1000;
    const left = this.count > 0 ? String(Math.min(3, Math.ceil(this.count / 0.85))) : '';
    if (left !== this.counted) {
      this.counted = left;
      this.sound.count(!left);
    }
    this.ui.count(left);
    if (this.count <= 0) {
      this.hero.frozen = false;
      this.hero.vel.set(0, 0, -3.5);
    }
  }

  private celebrate() {
    this.hero.waxed = false;
    const { pos, vel } = this.hero;
    for (const side of [-9, -4, 4, 9]) {
      const at = new THREE.Vector3(pos.x + side, pos.y + 5, pos.z - 6);
      this.confetti.pop(at, vel.clone().multiplyScalar(0.5), 90);
    }
    this.sound.clap(4);
    this.ui.pop('Finish!', '', 'great');
  }

  private showResult(run: Run) {
    const { def } = run.piste;
    const score = Math.round(run.score);
    const before = bestScore(def.id);
    if (score > before) {
      saveBestScore(def.id, score);
    }
    this.resultsFor = 0;
    this.ui.result({
      score,
      best: Math.max(before, score),
      isBest: score > before,
      medals: medalsFor(def, score),
      piste: def.name,
      rows: run.summary(),
    });
  }
}

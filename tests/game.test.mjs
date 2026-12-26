/** Plays the real game in headless Chrome, the way a player would. Run with `npm test`. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { openBrowser } from './browser.mjs';

const root = process.env.GAME_ROOT;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let browser;

/** Runs in the page. */
function isOnTop(selector) {
  const element = document.querySelector(selector);
  element?.scrollIntoView({ block: 'nearest' });
  const box = element?.getBoundingClientRect();
  return !!box && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
}

/** Opens the game in a fresh browser profile, plays, and checks that the page had no errors. */
async function play(options, steps) {
  const { page, errors } = await browser.open(options);
  const game = {
    page,
    read: (expression) => page.evaluate(expression),
    until: (expression) => page.waitForFunction(expression, { timeout: 15_000, polling: 50 }),
    press: (key) => page.keyboard.press(key),
    /** Clicks once the thing can be reached: screens take a moment to fade in. */
    async click(selector) {
      await page.waitForFunction(isOnTop, { timeout: 5000, polling: 50 }, selector);
      await page.click(selector);
    },
    clickMap: (index) => game.click(`.run[data-i="${index}"]`),
    /** At the top of a run, about to start. */
    async isRiding(piste) {
      await this.until(`game.state === 'hud' && !game.busy`);
      assert.equal(await this.read('game.mountain.nearest(game.hero.pos.x, game.hero.s).index'), piste);
      assert.ok(await this.read('game.run && game.count > 0 && game.hero.s < 5'));
      await wait(500);
      assert.equal(await this.read('game.state'), 'hud', 'stays on the run');
    },
    /** In the village, on foot. */
    async walkInVillage() {
      await this.click('#b-village');
      await this.until(`game.state === 'hud' && !game.busy`);
      assert.equal(await this.read('game.mode'), 'walk');
    },
    /** Puts the player on foot at a place, and waits until they are there. */
    async goTo(x, s) {
      await page.evaluate(
        (atX, atS) => {
          const { foot, world, hero } = window.game;
          foot.start(hero.pos.clone().set(atX, world.floor(atX, -atS), -atS), 0);
        },
        x,
        s,
      );
      await this.until(`Math.hypot(game.hero.pos.x - ${x}, game.hero.s - ${s}) < 1`);
    },
    offers: (label) =>
      game.until(`document.querySelector('#prompt').textContent.includes(${JSON.stringify(label)})`),
    /** Skips the countdown. */
    start: () => page.evaluate('game.count = 0.01').then(() => game.until('game.hero.speed > 5')),
  };
  await game.until(`game.state === 'menu'`);
  await steps(game);
  assert.deepEqual(errors, []);
  await page.close();
}

describe('the game', { concurrency: 4 }, () => {
  before(async () => {
    browser = await openBrowser({ root });
  });
  after(() => browser.close());

  describe('entering a run', { concurrency: 4 }, () => {
    test('one click on another run', () =>
      play({}, async (game) => {
        await game.clickMap(2);
        await game.isRiding(2);
      }));

    test('one click on the chosen run', () =>
      play({}, async (game) => {
        await game.clickMap(0);
        await game.isRiding(0);
      }));

    test('changing run quickly, then Enter', () =>
      play({}, async (game) => {
        for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'Enter']) {
          await game.press(key);
          await wait(60);
        }
        await game.isRiding(1);
      }));

    test('arrow keys do not interrupt a ride that is on its way', () =>
      play({}, async (game) => {
        await game.clickMap(1);
        await wait(200);
        await game.press('ArrowRight');
        await game.isRiding(1);
      }));

    test('arrow keys alone stay in the menu', () =>
      play({}, async (game) => {
        await game.press('ArrowRight');
        await wait(500);
        assert.equal(await game.read('game.state'), 'menu');
        assert.equal(await game.read('game.ui.sel'), 1);
      }));
  });

  test('the menu film: land the tricks, ride together, visit the party and loop without changing the run', () =>
    play({}, async (game) => {
      const film = await game.page.evaluate(() => {
        const g = window.game;
        g.manual = true;
        g.view.draw = () => {};
        g.toMenu();
        const seen = new Set();
        const landings = [];
        for (const skier of g.friends.skiers) {
          skier.on.land = ({ flips, spins, grab }) => {
            if (grab > 0.3) {
              landings.push({ flips, spins });
            }
          };
          skier.on.slide = ({ sideways, metres }) => {
            if (sideways && metres > 10) {
              seen.add('rail');
            }
          };
        }
        for (let i = 0; i < 40 * 20; i++) {
          g.tick(1 / 20);
          const friends = g.friends.skiers.filter((skier) => skier.model.root.visible);
          if (friends.some((skier) => skier.crashed)) {
            throw Error('A friend fell');
          }
          if (friends.length === 3 && friends.every((skier) => skier.model.pose.sit)) {
            seen.add('lift');
          }
          if (g.party.group.visible && g.intro.light.night === 1) {
            seen.add('party');
          }
          if (seen.has('party') && friends.some((skier) => skier.flip > 1)) {
            seen.add('loop');
            break;
          }
        }
        return { seen: [...seen], landings, sky: g.world.sky, fresh: g.world.weather.fresh };
      });
      assert.deepEqual(film.seen, ['lift', 'rail', 'party', 'loop']);
      assert.deepEqual(film.landings, [
        { flips: 1, spins: 0 },
        { flips: 0, spins: 2 },
      ]);
      assert.equal(film.sky, 'day');
      assert.equal(film.fresh, 0);
      await game.click('#b-sky');
      await game.press('ArrowLeft');
      await game.read('game.tick(1 / 30)');
      assert.equal(await game.read('game.world.sky'), 'golden');
      assert.equal(
        await game.read('game.world.back.look.exposure'),
        await game.read('game.world.day.look.exposure'),
      );
      assert.equal(
        await game.read('game.mountain.nearest(game.cam.position.x, -game.cam.position.z).index'),
        2,
      );
    }));

  test('keyboard: carve, jump, pause, restart, back to the menu', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await page.keyboard.down('ArrowRight');
      await game.until('game.hero.edge > 0.5');
      await page.keyboard.up('ArrowRight');
      await page.keyboard.down('Space');
      await wait(300);
      await page.keyboard.up('Space');
      await game.until('!game.hero.grounded');

      await game.press('Escape');
      assert.equal(await game.read('game.state'), 'pause');
      const stoppedAt = await game.read('game.hero.s');
      await wait(300);
      assert.equal(await game.read('game.hero.s'), stoppedAt, 'stands still while paused');
      await game.click('#p-go');
      await game.until(`game.hero.s > ${stoppedAt}`);

      await game.press('KeyR');
      await game.until('!game.busy && game.count > 0');
      assert.ok((await game.read('game.hero.s')) < 3, 'starts over from the top');
      await game.press('KeyP');
      await game.click('#p-menu');
      assert.equal(await game.read('game.state'), 'menu');
    }));

  test('gamepad: steer and jump', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await game.read(() => {
        window.pad = { connected: true, axes: [-0.9, 0], buttons: Array(12).fill({ pressed: false }) };
        navigator.getGamepads = () => [null, window.pad];
      });
      await game.until('game.hero.edge < -0.5');
      await game.read('pad.axes = [0, 0]; pad.buttons = pad.buttons.with(0, { pressed: true })');
      await wait(300);
      await game.read('pad.buttons = pad.buttons.with(0, { pressed: false })');
      await game.until('!game.hero.grounded');
    }));

  test('touch: steer low on the screen, jump high up', () =>
    play({ width: 400, height: 800 }, async (game) => {
      const finger = (type, x, y) =>
        game.read(
          `dispatchEvent(new PointerEvent('${type}', { pointerType: 'touch', clientX: ${x}, clientY: ${y} }))`,
        );
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await finger('pointerdown', 350, 700);
      await game.until('game.hero.edge > 0.5');
      await finger('pointerup', 350, 700);
      await finger('pointerdown', 200, 100);
      await wait(300);
      await finger('pointerup', 200, 100);
      await game.until('!game.hero.grounded');
    }));

  test('finishing: the score is saved and the game goes on', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await game.read(() => {
        const { hero, LENGTH, mountain } = window.game;
        hero.reset(LENGTH - 25, mountain.pistes[0].centre(LENGTH - 25));
        hero.vel.set(0, -4, -15);
      });
      await game.until('game.ui.showsResult');
      assert.equal(await game.read('game.state'), 'hud');
      const best = JSON.parse(await game.read(`localStorage.getItem('hoh.best')`));
      assert.ok(best.sunny > 0);
      await game.until('game.hero.speed < 2');
      await game.offers('Skis off');
      await game.press('KeyF');
      await game.until(`game.mode === 'walk'`);
      assert.ok(await game.read('game.ui.showsResult'), 'the results stay beside the game');
      await game.click('#r-ok');
      assert.equal(await game.read('game.ui.showsResult'), false);
    }));

  test('changing to another run on the way: the score counts for the longest part', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await game.read(() => {
        const { hero, mountain } = window.game;
        hero.reset(900, mountain.pistes[2].centre(900));
        hero.vel.set(0, -4, -15);
      });
      await game.until('game.ui.sel === 2');
      await game.until(`game.run.piste.def.id === 'crush'`);
    }));

  test('walking: keys walk where the camera looks, trees and lift towers are solid', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.walkInVillage();
      await game.goTo(40, 2100);
      await page.keyboard.down('KeyW');
      await game.until('game.hero.s > 2102');
      await page.keyboard.up('KeyW');
      await game.read(() => {
        const { world, hero } = window.game;
        window.closest = 99;
        const walked = window.game.foot.walker;
        const post = world.props.obstacles.find((o) => Math.abs(o.x) < 1 && o.z > -1900 && o.z < -300);
        const [x, z] = [post.x, post.z + 4];
        window.game.foot.start(hero.pos.clone().set(x, world.floor(x, z), z), 0);
        const watch = () => {
          window.closest = Math.min(window.closest, Math.hypot(walked.pos.x - post.x, walked.pos.z - post.z));
          window.beyond = walked.pos.z < post.z - 2;
          requestAnimationFrame(watch);
        };
        watch();
        window.postRadius = post.r;
      });
      await page.keyboard.down('KeyW');
      await game.until('window.closest < window.postRadius + 0.6');
      await wait(1000);
      await page.keyboard.up('KeyW');
      assert.ok(await game.read('window.closest > window.postRadius * 0.8'), 'does not walk through it');
    }));

  test('walking: every direction runs, Shift walks', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.walkInVillage();
      const paces = async (...keys) => {
        await game.goTo(40, 2090);
        for (const key of keys) {
          await page.keyboard.down(key);
        }
        await wait(900);
        const pace = await game.read('game.foot.walker.speed');
        for (const key of keys) {
          await page.keyboard.up(key);
        }
        return pace;
      };
      for (const keys of [['KeyW'], ['KeyD'], ['KeyW', 'KeyA']]) {
        assert.ok((await paces(...keys)) > 2.8, `${keys} runs`);
      }
      const slow = await paces('ShiftLeft', 'KeyW');
      assert.ok(slow > 0.8 && slow < 2, 'Shift walks');
    }));

  test('skis: into the stairs of the lodge, fast and slow', () =>
    play({}, async (game) => {
      await game.walkInVillage();
      const skiAt = (speed) =>
        game.page.evaluate((v) => {
          const { hero, world } = window.game;
          const { at, yaw } = world.lodge.door;
          window.game.onSkis(-at.z - Math.cos(yaw) * 9, at.x - Math.sin(yaw) * 9);
          hero.safe = 0;
          hero.yaw = yaw;
          hero.vel.set(Math.sin(yaw) * v, 0, -Math.cos(yaw) * v);
        }, speed);
      const isOutside = 'game.world.lodge.keepOut(game.hero.pos.clone(), 0.01) === false';
      await skiAt(12);
      await game.until('game.hero.crashed');
      await game.until('!game.hero.crashed');
      assert.ok(await game.read(isOutside), 'gets up outside');
      await skiAt(3);
      await wait(2500);
      assert.ok(await game.read(`!game.hero.crashed && ${isOutside}`), 'stops gently');
    }));

  test('skis: turn all the way round and climb the hill', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.walkInVillage();
      await game.read(() => window.game.onSkis(1900, window.game.mountain.pistes[0].centre(1900)));
      await page.keyboard.down('KeyA');
      await game.until('Math.abs(game.hero.yaw) > 2.8');
      await page.keyboard.up('KeyA');
      const from = await game.read('game.hero.s');
      await page.keyboard.down('KeyW');
      await game.until(`game.hero.s < ${from - 6}`);
      await page.keyboard.up('KeyW');
    }));

  test('skis: pushing off is smooth, however long you have played', () =>
    play({}, async (game) => {
      const jump = await game.read(async () => {
        const { game } = window;
        game.manual = true;
        game.post.composer.render = () => {};
        await game.startInVillage();
        const { hero } = game;
        game.onSkis(2040, 20);
        hero.model.time += 1800;
        let most = 0;
        for (let i = 0; i < 180; i++) {
          const before = hero.model.skis.map((ski) => ski.position.clone());
          if (i > 20) {
            game.keys.add('KeyW');
          }
          game.tick(1 / 60);
          if (i > 2) {
            most = Math.max(most, ...hero.model.skis.map((ski, k) => ski.position.distanceTo(before[k])));
          }
        }
        return most;
      });
      assert.ok(jump < 0.05, `a ski moved ${jump} m in one frame`);
    }));

  test('landing: the skis stay the way they land', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.until(`game.state === 'hud' && !game.busy`);
      const landed = await game.read(() => {
        const { game: g } = window;
        const { hero, mountain } = g;
        g.manual = true;
        g.count = 0;
        return [0.4, -0.7, Math.PI, 2 * Math.PI - 0.3].map((spin) => {
          g.onSkis(100, mountain.pistes[0].centre(100));
          hero.vel.set(0, 3, -12);
          hero.pos.y += 1;
          hero.takeOff();
          hero.spin = spin;
          for (let i = 0; i < 300 && !hero.grounded; i++) {
            g.tick(1 / 60);
          }
          const seen = [];
          for (let i = 0; i < 40; i++) {
            g.tick(1 / 60);
            const off = hero.yaw - hero.takeoffYaw - spin;
            seen.push(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))));
          }
          return { spin, crashed: hero.crashed, off: Math.max(...seen), speed: hero.speed };
        });
      });
      for (const { spin, crashed, off, speed } of landed) {
        assert.ok(!crashed && off < 0.02 && speed > 5, `spin ${spin}: turned by ${off}, speed ${speed}`);
      }
    }));

  test('walking: works far up on the mountain, and skis go back on anywhere', () =>
    play({}, async (game) => {
      await game.walkInVillage();
      await game.goTo(70, 1000);
      await game.offers('Skis on');
      const { yaw } = await game.read('({ yaw: game.foot.walker.yaw })');
      await game.press('KeyF');
      await game.until(`game.foot.isChanging`);
      await game.until(`game.mode === 'ski'`);
      await wait(800);
      const stands = await game.read(
        '({ off: Math.hypot(game.hero.pos.x - 70, game.hero.s - 1000), yaw: game.hero.yaw, v: game.hero.speed })',
      );
      assert.ok(stands.off < 0.1 && stands.v === 0, 'stands still in the same place');
      assert.ok(Math.abs(stands.yaw - yaw) < 0.02, 'faces the same way');
      await game.page.keyboard.down('KeyW');
      await game.until('game.hero.speed > 3');
      await game.page.keyboard.up('KeyW');
      assert.equal(await game.read('game.run'), null, 'only a trip from the top is scored');
    }));

  test('the lift: get on, look around, skip to the top and ski off', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.walkInVillage();
      await game.goTo(5, 2060);
      await game.offers('Ride the lift');
      await game.offers('Skis on');
      await game.press('KeyF');
      await game.until(`game.mode === 'ski'`);
      await game.offers('Ride the lift');
      await game.press('KeyE');
      await game.until(`game.mode === 'lift' && game.lift.phase === 'riding'`);
      const before = await game.read('game.cam.position.x - game.hero.pos.x');
      await page.keyboard.down('KeyD');
      await wait(700);
      await page.keyboard.up('KeyD');
      await wait(500);
      const turned = await game.read('game.cam.position.x - game.hero.pos.x');
      const lookedAt = await game.read('game.lift.camera.yaw');
      assert.ok(Math.abs(turned - before) > 0.5, 'the keys look around');
      await page.mouse.move(300, 300);
      await page.mouse.move(700, 320, { steps: 8 });
      await wait(2500);
      const later = await game.read('game.lift.camera.yaw');
      assert.ok(Math.abs(later - lookedAt) < 0.01, 'and the view stays there');
      await game.press('KeyE');
      await game.until('game.lift.ownEyes && game.cam.position.distanceTo(game.hero.pos) < 2');
      await game.click('#prompt button[data-key=Space]');
      await game.until(`!game.busy && game.hero.s < 60`);
      await game.until(`game.mode === 'ski' && game.hero.grounded`);
      assert.ok(await game.read('game.hero.s < 20 && Math.cos(game.hero.yaw) > 0.9'), 'faces the valley');
      await page.keyboard.down('KeyW');
      await game.until('game.run !== null');
      await page.keyboard.up('KeyW');
    }));

  test('the lift: nobody rides alone, and you can jump off on the way', () =>
    play({}, async (game) => {
      await game.walkInVillage();
      await game.goTo(4, 2063);
      await game.offers('Ride the lift');
      await game.press('KeyE');
      await game.until(`game.mode === 'lift' && game.lift.phase === 'riding'`);
      const company = () => game.read('game.locals.companion(game.lift.chair)?.name');
      const name = await company();
      assert.ok(name, 'someone is beside you');
      assert.notEqual(await game.read('game.locals.companion(game.lift.chair).seat'), 1);
      await game.until(`document.querySelector('#says').textContent.includes('${name}')`);
      await game.read('game.world.props.lift.skip(60)');
      await game.offers('Jump off');
      await game.press('KeyF');
      await game.until(`game.mode === 'ski' && !game.hero.grounded`);
      await game.until('game.hero.grounded');
      const landed = await game.read(
        '({ down: game.hero.crashed, turned: Math.cos(game.hero.yaw), seen: game.hero.model.root.visible, run: game.run })',
      );
      assert.equal(landed.down, 0, 'lands on the skis');
      assert.ok(landed.turned > 0.9, 'facing down the hill');
      assert.ok(landed.seen);
      assert.equal(landed.run, null, 'only a trip from the top is scored');
    }));

  test('people ski the runs, queue for the lift, ride it up and ski down again', () =>
    play({}, async (game) => {
      const saw = await game.read(async () => {
        const { game } = window;
        game.manual = true;
        game.post.composer.render = () => {};
        await game.startInVillage();
        const orders = game.locals.all.map(() => ['']);
        for (let i = 0; i < 60 * 100; i++) {
          game.tick(1 / 60);
          for (const [n, { doing }] of game.locals.all.entries()) {
            if (doing !== orders[n].at(-1)) {
              orders[n].push(doing);
            }
          }
        }
        const { lift } = game.world.props;
        const chairs = game.locals.all.filter((one) => one.doing === 'riding');
        return {
          orders: orders.map((order) => order.join(' ')),
          queue: game.locals.queue.length,
          shared: chairs.some((a) => chairs.some((b) => a !== b && a.chair === b.chair && a.seat === b.seat)),
          count: lift.count,
        };
      });
      const all = saw.orders.join('; ');
      assert.match(all, /skiing gliding queueing boarding riding/);
      assert.ok(saw.queue >= 2, 'some always wait, to keep the player company');
      assert.equal(saw.shared, false, 'one person to a seat');
    }));

  test('the lodge: walk in through the door, talk, use the map and the gear rack', () =>
    play({}, async (game) => {
      const { page } = game;
      await game.walkInVillage();
      await game.read(() => {
        const { foot, world } = window.game;
        const { at, yaw } = world.lodge.door;
        foot.start(at, yaw);
      });
      await page.keyboard.down('KeyW');
      await game.until('game.world.isIndoors(game.foot.walker.pos)');
      await page.keyboard.up('KeyW');
      assert.equal(await game.read('game.hero.model.gear'), 'off', 'leaves the skis outside');

      const goTo = (what) =>
        page.evaluate((expression) => {
          const { at, yaw } = new Function('game', `return ${expression}`)(window.game);
          window.game.foot.start(at, yaw);
        }, what);
      await goTo(`game.world.lodge.spots.find((spot) => spot.kind === 'fire')`);
      await game.offers('Talk');
      await game.press('KeyE');
      await game.until(`document.querySelector('#says').classList.contains('on')`);
      assert.ok((await game.read(`document.querySelector('#says').textContent.length`)) > 8);

      await goTo(`game.world.lodge.things.find((thing) => thing.kind === 'map')`);
      await game.offers('Look at the map');
      await game.press('KeyE');
      await game.until(`game.state === 'map'`);
      await game.click('#m-close');

      await goTo(`game.world.lodge.things.find((thing) => thing.kind === 'gear')`);
      await game.offers('Change gear');
      await game.press('KeyE');
      await game.until(`game.state === 'gear'`);
      await game.click('[data-k=jacket][data-i="2"]');
      await game.click('#b-done');
      assert.equal(await game.read('game.state + game.mode'), 'hudwalk', 'back where it was opened');
    }));

  test('the map: change the time of day and go somewhere else', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.press('Escape');
      await game.click('#p-map');
      await game.click('[data-sky="dusk"]');
      await game.until(`!game.busy && game.world.sky === 'dusk'`);
      assert.equal(await game.read('game.state'), 'map');
      await game.click('[data-go="2"]');
      await game.isRiding(2);
      assert.equal(await game.read('game.world.sky'), 'dusk');
    }));

  for (const [width, height] of [
    [1100, 700],
    [1440, 810],
    [400, 800],
  ]) {
    test(`gear: everything can be put on and is saved, ${width}x${height}`, () =>
      play({ width, height }, async (game) => {
        const { page, read } = game;
        assert.ok(await read(`document.documentElement.scrollWidth <= ${width}`), 'no sideways scroll');
        await game.click('#b-gear');
        const options = await page.$$eval('[data-k]', (all) => all.map((e) => [e.dataset.k, +e.dataset.i]));
        assert.ok(options.length > 30);
        for (const [slot, option] of options) {
          await game.click(`[data-k="${slot}"][data-i="${option}"]`);
          assert.equal(JSON.parse(await read(`localStorage.getItem('hoh.gear3')`))[slot], option);
        }
        await game.click('#b-done');
        assert.equal(await read('game.state'), 'menu');
      }));
  }

  test('adding a song: finds the beat and remembers the file', () =>
    play({}, async (game) => {
      const file = join(tmpdir(), `skistar-click-track-${process.pid}.wav`);
      await writeFile(file, clickTrack(120, 20));
      await (await game.page.$('#song')).uploadFile(file);
      await game.until(`document.querySelector('#toast').textContent.includes('Playing')`);
      assert.match(await game.read(`document.querySelector('#toast').textContent`), /120 beats a minute/);
      await game.until('game.sound.playing');
      await game.page.reload();
      await game.until(`window.game?.sound.name.startsWith('skistar-click-track')`);
    }));

  test('sound: the snow is heard on the way down, and falls silent in the air and on pause', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.until('!!game.sound.mixer?.loops');
      const loud = 'game.sound.mixer.loops.glide.volume.gain.value';
      await game.until(`game.hero.speed > 6 && ${loud} > 0.1`);
      await game.read('void (game.hero.pos.y += 25, game.hero.takeOff())');
      await game.until(`!game.hero.grounded && ${loud} < 0.02`);
      await game.until(`game.hero.grounded && !game.hero.crashed && ${loud} > 0.1`);
      await game.press('KeyP');
      await game.until(`game.state === 'pause' && ${loud} < 0.01`);
    }));

  test('plays on when the browser blocks storage', () =>
    play(
      {
        prepare: (page) =>
          page.evaluateOnNewDocument(() => {
            Object.defineProperty(window, 'localStorage', {
              get() {
                throw new Error('blocked');
              },
            });
          }),
      },
      async (game) => {
        await game.press('KeyM');
        await game.click('#b-gear');
        await game.click('[data-k=jacket][data-i="2"]');
        await game.click('#b-done');
        await game.clickMap(1);
        await game.isRiding(1);
      },
    ));

  test('the park: slide a box, turn on a rail, jump off, and pass beside one', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      /** Lets the skier go 14 m in front of a rail, straight at it or `aside` metres to its side. */
      const send = (which, { steer = 0, jump = false, aside = 0 } = {}) =>
        game.page.evaluate(
          (index, turn, hops, side) => {
            const { game: g } = window;
            g.manual = true;
            g.count = 0;
            const { hero } = g;
            const rail = g.mountain.rails[index];
            const from = rail.place(-14, side);
            hero.frozen = false;
            hero.reset(from.s, from.x);
            hero.yaw = rail.yaw;
            hero.vel.set(Math.sin(rail.yaw) * 13, -3, -Math.cos(rail.yaw) * 13);
            const score = g.run.score;
            const seen = { slid: 0, turned: 0, left: 0, crashed: false, least: 99 };
            const still = { steer: 0, flip: 0, tuck: false, brake: false, jump: false, grab: false };
            for (let i = 0; i < 400; i++) {
              const { sliding } = hero;
              const turns = sliding && Math.abs(sliding.turned) < 1.4 ? turn : 0;
              hero.step(1 / 120, { ...still, steer: turns, jump: hops && !!sliding && sliding.along < 8 });
              if (hero.sliding) {
                seen.slid = hero.sliding.metres;
                seen.turned = Math.abs(hero.sliding.turned);
                seen.left = hero.sliding.along;
              } else if (sliding) {
                seen.offAt ??= sliding.along;
              }
              const { along, side: off } = rail.measure(hero.pos.x, hero.s);
              if (along > 0 && along < rail.length && hero.grounded) {
                seen.least = Math.min(seen.least, Math.abs(off));
              }
              seen.crashed ||= hero.crashed > 0;
            }
            return { ...seen, scored: g.run.score - score, length: rail.length };
          },
          which,
          steer,
          jump,
          aside,
        );
      const count = await game.read('game.mountain.rails.length');
      for (let i = 0; i < count; i++) {
        const straight = await send(i);
        assert.ok(
          straight.slid > straight.length * 0.55,
          `rail ${i}: ${straight.slid} of ${straight.length} m`,
        );
        assert.ok(!straight.crashed && straight.scored > 0);
        const across = await send(i, { steer: 1 });
        assert.ok(across.turned > 1.2 && !across.crashed, `rail ${i} across: ${JSON.stringify(across)}`);
        assert.ok(across.scored > straight.scored);
      }
      const off = await send(4, { jump: true });
      assert.ok(off.offAt < 10 && !off.crashed, `jumped off after ${off.offAt} m`);
      const beside = await send(4, { aside: 0.95 });
      assert.ok(beside.slid === 0 && beside.least > 0.2 && !beside.crashed, JSON.stringify(beside));
    }));

  test('an avalanche: comes after fresh snow, takes those who dawdle, and lets the fast ones go', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      const race = (brakes, fresh = 1) =>
        game.page.evaluate(
          (slow, snow) => {
            const { game: g } = window;
            g.manual = true;
            g.count = 0;
            const { hero, controls, world } = g;
            hero.frozen = false;
            hero.reset(420);
            hero.vel.set(0, 0, -20);
            world.weather.fresh = snow;
            const run = world.mountain.nearest(hero.pos.x, hero.s);
            const idle = { steer: 0, flip: 0, tuck: false, brake: false, jump: false, grab: false };
            controls.read = (inAir) => {
              const wanted = Math.atan2(run.centre(hero.s + 18) - hero.pos.x, 18);
              const steer = inAir ? 0 : Math.max(-1, Math.min(1, (wanted - hero.yaw) * 3));
              return { ...idle, steer, tuck: !slow, brake: slow && hero.speed > 7 };
            };
            const said = new Set();
            const pop = g.ui.pop.bind(g.ui);
            g.ui.pop = (title, detail, style) => {
              said.add(title === 'Oof' ? detail : title);
              pop(title, detail, style);
            };
            for (let i = 0; i < 60 * 45 && !said.has('Outran it!') && !hero.crashed; i++) {
              // no pictures needed
              g.tickPlay(1 / 60, 0);
              g.time += 1 / 60;
            }
            g.ui.pop = pop;
            const { isRunning } = g.avalanche;
            g.avalanche.stop();
            return { said: [...said], isRunning, s: hero.s };
          },
          brakes,
          fresh,
        );
      const calm = await race(false, 0);
      assert.ok(!calm.said.includes('Avalanche!'));
      const fast = await race(false);
      assert.ok(fast.said.includes('Avalanche!') && fast.said.includes('Outran it!'), JSON.stringify(fast));
      const slow = await race(true);
      assert.ok(slow.said.includes('Taken by the avalanche'), JSON.stringify(slow));
    }));

  test('the summit: the lift faces the party and every seat has a clear way down', () =>
    play({}, async (game) => {
      const result = await game.read(async () => {
        const g = window.game;
        g.manual = true;
        await g.startInVillage();
        g.view.draw = () => {};
        const { hero, world, lift, party } = g;
        const { stage } = world;
        const chairs = world.props.lift;
        const lane = [];
        for (const seat of [0, 1, 2, 3]) {
          lift.start(chairs.boarding, 0);
          lift.seat = seat;
          chairs.skip(lift.left);
          lift.phase = 'riding';
          for (let i = 0; i < 400; i++) {
            chairs.skip(1 / 60);
            if (lift.tick(1 / 60, { x: 0, y: 0 }, i / 60, g.view.cam)) {
              break;
            }
          }
          const at = lift.pos.clone();
          const open = (p) => {
            const free = p.clone();
            free.y = world.floor(p.x, p.z);
            world.push(free, 0.45, true);
            party.push(free, 0.45);
            return Math.hypot(free.x - p.x, free.z - p.z) < 0.001;
          };
          let clear = true;
          for (let z = at.z; z > 0; z -= 0.25) {
            clear &&= open(at.clone().setZ(z));
          }
          lane.push(clear && at.z > 20 && at.x > chairs.leaving.x + 5);
        }
        // A pedestrian gets off and heads straight for the entrance.
        g.onLift();
        lift.phase = 'riding';
        chairs.skip(lift.left - 1);
        for (let i = 0; i < 350 && g.mode === 'lift'; i++) {
          g.tick(1 / 60);
        }
        g.tick(1 / 60);
        const framed = stage.place(0, 3, 6).project(g.view.cam);
        const distance = hero.pos.distanceTo(stage.floor);
        g.controls.walk = () => ({ x: 0, ahead: 1, run: true });
        for (let i = 0; i < 360 && !party.isOnFloor(hero.pos); i++) {
          g.tick(1 / 60);
        }
        const wall = stage.place(6, 2);
        world.push(wall, 0.3);
        return {
          lane,
          distance,
          framed: framed.toArray(),
          dancing: party.isOnFloor(hero.pos),
          wall: wall.distanceTo(stage.place(6, 2)),
          camera: world.sightLine(stage.place(6, 0, 1.6), stage.place(6, 4, 1.6)),
        };
      });
      assert.deepEqual(result.lane, [true, true, true, true]);
      assert.ok(result.distance < 22, 'the dance floor is a short walk from the chair');
      const [x, y, z] = result.framed;
      assert.ok(Math.abs(x) < 0.5 && Math.abs(y) < 0.7 && Math.abs(z) < 1, 'the chalet is in view');
      assert.ok(result.dancing, 'walk straight into the dance area');
      assert.ok(result.wall > 0.6 && result.camera < 0.5, 'the chalet stops walkers and the camera');
    }));

  test('the afterski: dance on the floor, talk to the DJ, and nobody walks through the stage', () =>
    play({}, async (game) => {
      await game.walkInVillage();
      const at = await game.read('(({ x, z }) => [x, -z])(game.world.stage.floor)');
      await game.goTo(...at);
      await game.offers('Dance');
      await game.press('Space');
      await game.until('game.hero.model.pose.dance > 0.8');
      await game.press('Space');
      await game.until('game.hero.model.pose.dance < 0.2');
      const dj = await game.read('(({name, activity}) => ({name, activity}))(game.party.people[0].person)');
      assert.equal(dj.activity, 'decks');
      const booth = await game.read('(({x,z}) => [x,-z])(game.world.stage.place(0.62,-1.36))');
      await game.goTo(...booth);
      await game.offers('Talk');
      const line = await game.page.evaluate(() => {
        const { party, hero } = window.game;
        return party.talk(party.near(hero.pos));
      });
      assert.equal(line.name, dj.name);
      assert.ok(line.line.length > 5);
      const inside =
        await game.read(`(() => { const p = game.world.stage.place(0, 0.1); game.world.push(p, 0.3);
        const from = game.world.stage.place(0, 0.1); return Math.hypot(p.x - from.x, p.z - from.z); })()`);
      assert.ok(inside > 0.5);
    }));

  test('the half-pipe: up the walls, into the air and down again, wall after wall', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      const ride = await game.page.evaluate(() => {
        const { game: g } = window;
        const { hero, mountain } = g;
        g.manual = true;
        g.view.draw = () => {};
        g.count = 0.01;
        for (let i = 0; i < 4; i++) {
          g.tick(1 / 60);
        }
        const { keys } = g.controls;
        const from = 1735;
        hero.reset(from, mountain.park.centre(from));
        hero.vel.set(0, -4, -15);
        let side = 1;
        let flights = 0;
        let falls = 0;
        let highest = 0;
        let wasUp = false;
        for (let i = 0; i < 1500 && hero.s < 1862; i++) {
          const out = hero.pos.x - mountain.park.centre(hero.s);
          const isUp = !hero.grounded && !hero.crashed;
          if (isUp && !wasUp) {
            flights++;
          }
          if (hero.grounded && out * side > 7) {
            side = -side;
          }
          if (isUp) {
            highest = Math.max(highest, hero.pos.y - mountain.height(hero.pos.x, hero.s));
          }
          wasUp = isUp;
          keys.clear();
          if (hero.grounded && Math.abs(hero.yaw - side * 0.8) > 0.08) {
            keys.add(hero.yaw < side * 0.8 ? 'ArrowRight' : 'ArrowLeft');
          }
          const wasDown = !!hero.crashed;
          g.tick(1 / 60);
          falls += hero.crashed && !wasDown ? 1 : 0;
        }
        keys.clear();
        return { flights, falls, highest, s: hero.s };
      });
      assert.ok(ride.flights >= 3, JSON.stringify(ride));
      assert.equal(ride.falls, 0);
      assert.ok(ride.highest > 0.8 && ride.highest < 3.5, `${ride.highest} m over the snow`);
      assert.ok(ride.s > 1860);
    }));

  test('a new resolution or window size never leaves the screen empty', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      const seen = await game.page.evaluate(() => {
        const { game: g } = window;
        const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        // an empty canvas is see-through, a drawn one never is
        const isDrawn = () => {
          small.clearRect(0, 0, 8, 8);
          small.drawImage(g.renderer.domElement, 0, 0, 8, 8);
          return small.getImageData(4, 4, 1, 1).data[3] === 255;
        };
        const { resolution } = g.view;
        let now = g.lastFrame;
        const results = {};
        resolution.frame = () => {
          resolution.scale *= 0.95;
          return true;
        };
        now += 1000 / 30;
        g.frame(now);
        results.adapted = isDrawn();
        resolution.frame = () => false;
        g.view.scale *= 0.9;
        results.wiped = !isDrawn();
        g.frame(now + 0.5); // too early for a new picture, if there was one
        results.resized = isDrawn();
        return results;
      });
      assert.deepEqual(seen, { adapted: true, wiped: true, resized: true });
    }));

  test('the village: few cabins, clear of the ways through, and every one can be entered', () =>
    play({}, async (game) => {
      const { page } = game;
      const inTheWay = await game.read(`(() => {
        const free = [[36, 2084], [22, 2060], [-24, 2088], [10, 2104], [0, 2066], [30, 2020], [-66, 2020], [96, 2020]];
        const p = game.hero.pos.clone();
        return free.filter(([x, s]) => { p.set(x, 0, -s); game.world.push(p, 0.3);
          return Math.hypot(p.x - x, p.z + s) > 0.6; }); })()`);
      assert.deepEqual(inTheWay, []);
      await game.walkInVillage();
      const visits = await page.evaluate(() => {
        const { game: g } = window;
        g.manual = true;
        const draw = g.view.draw;
        g.view.draw = () => {};
        const { cabins } = g.world.village;
        const seen = cabins.list.map((cabin) => {
          const { kind } = cabin.plan;
          g.foot.start(cabin.door.at, cabin.door.yaw);
          for (let i = 0; i < 40; i++) {
            g.tick(1 / 60);
          }
          g.controls.keys.add('KeyW');
          let steps = 0;
          while (steps++ < 240 && g.world.howFarIn(g.hero.pos) < 1) {
            g.tick(1 / 60);
          }
          for (let i = 0; i < 70; i++) {
            g.tick(1 / 60);
          }
          g.controls.keys.clear();
          const inside = g.world.isIndoors(g.hero.pos);
          const { gear } = g.hero.model;
          for (let i = 0; i < 60; i++) {
            g.tick(1 / 60);
          }
          const camera = g.world.isIndoors(g.view.cam.position);
          const [{ at }] = cabin.people;
          const host = g.crowd.near(at);
          const line = host && g.crowd.talk(host, g.hero.pos).line;
          return { kind, inside, gear, camera, hasRoom: cabin.inside.visible, talks: line?.length > 5 };
        });
        g.view.draw = draw;
        return seen;
      });
      assert.equal(visits.length, 7);
      for (const { kind, ...visit } of visits) {
        assert.deepEqual(
          visit,
          { inside: true, gear: 'off', camera: true, hasRoom: true, talks: true },
          kind,
        );
      }
    }));

  test('night at the afterski: no broken pixels, which the glow would smear into black blocks', () =>
    play({}, async (game) => {
      await game.walkInVillage();
      const broken = await game.page.evaluate(() => {
        const { game: g } = window;
        const { view, world, foot } = g;
        const { renderer: r, post } = view;
        const gl = r.getContext();
        g.manual = true;
        world.setSky('night');
        const [pass] = post.composer.passes;
        const render = pass.render.bind(pass);
        let count = 0;
        let pixels;
        // reads the light itself, before any filter
        pass.render = (renderer, input, ...rest) => {
          render(renderer, input, ...rest);
          const { width, height } = input;
          pixels ??= new Float32Array(width * height * 4);
          const buffer = gl.createFramebuffer();
          const { __webglTexture: picture } = r.properties.get(input.texture);
          gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
          gl.deleteFramebuffer(buffer);
          r.resetState();
          count += pixels.some((value) => !(Math.abs(value) < 6e4)) ? 1 : 0;
        };
        const spots = [
          [7, -4, 0],
          [-5, -8, 0.4],
          [3, -3, -0.5],
          [0, -10, 0],
          [-3, -2.5, 1],
          [6, -9, -0.6],
        ];
        for (let i = 0; i < 48; i++) {
          const [right, back, yaw] = spots[i % spots.length];
          foot.start(world.stage.place(right + Math.sin(i), back + Math.cos(i * 1.3)), yaw);
          g.time += 0.31;
          g.tick(1 / 60);
        }
        return { count, seen: pixels.some((value) => value > 0.05) };
      });
      assert.deepEqual(broken, { count: 0, seen: true });
    }));
});

/** A WAV file with a short thump on every beat. */
function clickTrack(bpm, seconds, rate = 22_050) {
  const samples = new Int16Array(rate * seconds);
  const beat = (60 / bpm) * rate;
  for (let i = 0; i < samples.length; i++) {
    const t = (i % beat) / rate;
    samples[i] = 28_000 * Math.sin(2 * Math.PI * 90 * t) * Math.exp(-t * 30);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); // length of this part
  header.writeUInt16LE(1, 20); // plain samples
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34); // bits
  header.write('data', 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

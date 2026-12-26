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
    async isRiding(track) {
      await this.until(`game.state === 'hud' && !game.busy`);
      assert.equal(await this.read('game.TRACKS.indexOf(game.world.track.def)'), track);
      await wait(500);
      assert.equal(await this.read('game.state'), 'hud', 'stays on the track');
    },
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

  describe('entering a track', { concurrency: 4 }, () => {
    test('one click on another track', () =>
      play({}, async (game) => {
        await game.clickMap(2);
        await game.isRiding(2);
      }));

    test('one click on the chosen track', () =>
      play({}, async (game) => {
        await game.clickMap(0);
        await game.isRiding(0);
      }));

    test('Enter while the track is still loading', () =>
      play({}, async (game) => {
        await game.press('ArrowRight');
        await wait(150);
        await game.press('Enter');
        await game.isRiding(1);
      }));

    test('changing track quickly, then Enter', () =>
      play({}, async (game) => {
        for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'Enter']) {
          await game.press(key);
          await wait(120);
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
        await game.until('!game.busy');
        await wait(500);
        assert.equal(await game.read('game.state'), 'menu');
        assert.equal(await game.read('game.world.track.def.id'), 'sweet');
      }));
  });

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

  test('finishing: the score is saved and the next run starts', () =>
    play({}, async (game) => {
      await game.clickMap(0);
      await game.isRiding(0);
      await game.start();
      await game.read(() => {
        const { hero } = window.game;
        hero.reset(window.game.world.track.def.length - 25);
        hero.vel.set(0, -4, -15);
      });
      await game.until(`game.state === 'result'`);
      const best = JSON.parse(await game.read(`localStorage.getItem('hoh.best')`));
      assert.ok(best.sunny > 0);
      await game.click('#r-next');
      await game.isRiding(1);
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

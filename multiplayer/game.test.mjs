import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openBrowser } from '../tests/browser.mjs';

async function until(page, condition) {
  await page.waitForFunction(condition, { polling: 50, timeout: 12000 }).catch(async (error) => {
    throw new Error(`${condition} — ${await page.evaluate(() => document.body.textContent)}`, {
      cause: error,
    });
  });
}

/** The buttons of the menu can be clicked once it has faded in. */
async function openFromMenu(page) {
  await until(
    page,
    'game.state === "menu" && getComputedStyle(document.querySelector("#menu")).opacity === "1"',
  );
  await page.click('#menu .mp-open');
}

async function openRoom(page) {
  if (await page.evaluate('game.state === "hud"')) {
    await page.keyboard.press('Escape');
  }
  await until(
    page,
    'game.state === "pause" && getComputedStyle(document.querySelector("#pause")).opacity === "1"',
  );
  await page.click('#pause .mp-open');
}

test('two browsers share a start, ski, meet at the lodge and leave', async (t) => {
  const browser = await openBrowser();
  t.after(() => browser.close());
  const { page: a, errors: first } = await browser.open();
  await openFromMenu(a);
  await a.type('#mp-name', 'Meg');
  assert.equal(await a.evaluate('game.state'), 'menu', 'typing a name does not open gear');
  await a.click('#mp-create');
  await until(a, 'game.multiplayer.connected');
  const code = await a.$eval('#mp-key', (el) => el.textContent);
  assert.match(code, /^[A-Z2-9]{6}$/);
  const { page: b, errors: second } = await browser.open({
    prepare: (page) =>
      page.evaluateOnNewDocument((key) => {
        history.replaceState(null, '', `?room=${key}`);
      }, code),
  });
  assert.equal(await b.$eval('#mp-code', (el) => el.value), code);
  await b.type('#mp-name', 'Lars');
  await b.click('#mp-join');
  await until(a, 'document.querySelectorAll("#mp-players li").length === 2');
  await a.select('#mp-place', '1');
  await until(b, 'document.querySelector("#mp-place").value === "1"');
  assert.equal(await b.$eval('#mp-place', (el) => el.disabled), true);
  await a.click('#mp-start');
  for (const [page, other] of [
    [a, 1],
    [b, 0],
  ]) {
    await until(page, `game.state === "hud" && game.multiplayer.riders.get(${other})?.model.root.visible`);
    assert.equal(await page.evaluate('game.ui.sel'), 1);
    assert.equal(await page.$$eval('#route circle', (nodes) => nodes.length), 2);
  }
  const positions = await Promise.all([a, b].map((p) => p.evaluate('game.hero.pos.x')));
  assert.ok(Math.abs(positions[0] - positions[1]) > 1);
  await until(a, 'game.hero.s > 5 && game.multiplayer.riders.get(1).model.root.position.z < -5');
  await until(b, 'game.multiplayer.riders.get(0).latest.score > 0');
  await a.evaluate('game.hero.crash("Test fall")');
  await until(b, 'game.multiplayer.riders.get(0).doll');
  await a.keyboard.press('Escape');
  await until(b, 'game.multiplayer.riders.get(0).latest.paused');
  await openRoom(a);
  await openRoom(b);
  await until(a, 'document.querySelector("#mp-start").textContent === "Start together"');
  await a.select('#mp-place', '-1');
  await a.click('#mp-start');
  await until(
    b,
    'game.state === "hud" && game.mode === "walk" && game.multiplayer.riders.get(0)?.latest?.mode === "walk"',
  );
  await until(a, 'game.multiplayer.riders.get(1)?.model.gear === "carried"');
  await b.evaluate('game.multiplayer.connection.socket.close()');
  await until(a, 'game.multiplayer.riders.size === 0');
  await until(a, 'game.multiplayer.riders.get(1)?.latest?.mode === "walk"');
  await b.keyboard.press('KeyF');
  await until(a, 'game.multiplayer.riders.get(1).model.changing !== null');
  await until(a, 'game.multiplayer.riders.get(1).latest.mode === "ski"');
  await Promise.all(
    [a, b].map((page) =>
      page.evaluate(() => {
        const { world } = window.game;
        const { boarding } = world.props.lift;
        window.game.onSkis(-boarding.z, boarding.x);
        window.game.onLift();
      }),
    ),
  );
  await until(a, 'game.lift.phase === "riding" && game.multiplayer.riders.get(1).latest.chair !== null');
  await until(b, 'game.multiplayer.riders.get(0).model.pose.sit > 0.9');
  assert.notEqual(await a.evaluate('game.lift.seat'), await b.evaluate('game.lift.seat'));
  await openRoom(b);
  await b.click('#mp-leave');
  await until(a, 'game.multiplayer.riders.size === 0 && !document.querySelector(".mp-tag")');
  assert.equal(await b.evaluate('game.multiplayer.connected'), false);
  assert.deepEqual([...first, ...second], []);
});

test('two players crash into each other', async (t) => {
  const browser = await openBrowser();
  t.after(() => browser.close());
  const { page: a, errors: first } = await browser.open();
  const { page: b, errors: second } = await browser.open();
  await openFromMenu(a);
  await a.type('#mp-name', 'Meg');
  await a.click('#mp-create');
  await until(a, 'game.multiplayer.connected');
  await openFromMenu(b);
  await b.type('#mp-name', 'Lars');
  await b.type('#mp-code', await a.$eval('#mp-key', (el) => el.textContent));
  await b.click('#mp-join');
  await until(a, 'document.querySelectorAll("#mp-players li").length === 2');
  await a.select('#mp-place', '-1');
  await a.click('#mp-start');
  for (const page of [a, b]) {
    await until(page, 'game.state === "hud" && game.mode === "walk" && !game.leaving');
  }
  /** On skis on the flat square, from one side, straight at the middle. */
  const ski = (page, side, speed, line = 0) =>
    page.evaluate(
      (from, v, z) => {
        const { game } = window;
        game.onSkis(2060 + z, 30 + from * 5);
        const { hero } = game;
        hero.coasting = true;
        hero.yaw = (-from * Math.PI) / 2;
        hero.vel.set(-from * v, 0, 0);
      },
      side,
      speed,
      line,
    );
  const fell = 'game.hero.crashed > 0';
  const stands = 'game.hero.crashed === 0 && !game.hero.isSafe';

  await Promise.all([ski(a, -1, 9), ski(b, 1, 9)]);
  await Promise.all([until(a, fell), until(b, fell)]);
  await Promise.all([until(a, stands), until(b, stands)]);

  // slowly: they stop against each other and nobody ends up inside the other
  await Promise.all([ski(a, -1, 0), ski(b, 1, 0)]);
  await a.evaluate('game.hero.pos.x = 29.8; game.hero.parked = true');
  await b.evaluate('game.hero.pos.x = 30.2; game.hero.parked = true');
  await until(a, 'game.hero.pos.distanceTo(game.multiplayer.riders.get(1).at) > 0.7');
  assert.equal(await a.evaluate(fell), false);
  assert.equal(await b.evaluate(fell), false);

  // someone on foot is knocked over too, and is on foot again afterwards
  await b.evaluate(() => {
    const { game } = window;
    game.onFoot(game.hero.pos.clone().set(30, game.world.floor(30, -2060), -2060), 0);
  });
  await until(a, 'game.multiplayer.riders.get(1).latest.mode === "walk"');
  await ski(a, -1, 9);
  await Promise.all([until(a, fell), until(b, fell)]);
  await until(b, 'game.mode === "walk" && !game.foot.isChanging');
  assert.deepEqual([...first, ...second], []);
});

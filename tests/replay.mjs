/**
 * Checks that a cleanup did not change the game. Plays every run with fixed randomness and records positions,
 * poses, scores, sounds, interface and pictures.
 *
 *   npm run replay:save   record how the game behaves now
 *   npm run replay        play again and compare
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openBrowser, PROJECT } from './browser.mjs';

const OUT = join(PROJECT, 'tests/.replay');
const fileOf = (index) => join(OUT, `run-${index}.json`);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const save = process.argv.includes('--save');
const root = process.env.GAME_ROOT ?? PROJECT;

/** Runs before the game loads: fixed random numbers, no frames of its own, no music. */
function freeze() {
  let seed = 1;
  window.reseed = (n) => (seed = n);
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  window.requestAnimationFrame = () => 0;
  window.AudioContext = undefined;
  HTMLMediaElement.prototype.play = async () => {};
}

/** Runs in the page: skis one run, then falls, the lift, a walk to the lodge, the menu and the gear room. */
async function play(index) {
  const { game } = window;
  const log = [];
  const pictures = {};
  const near = (n) => Math.round(n * 1e6) / 1e6;
  const spot = (v) => [near(v.x), near(v.y), near(v.z)];
  const sounds = [];
  game.sound.start = () => {};
  for (const name of ['clap', 'jump', 'land', 'thud', 'crash', 'step', 'skate', 'swoosh', 'grab', 'click']) {
    game.sound[name] = (n) => sounds.push([name, near(n ?? 0)]);
  }

  const skier = (k) => ({
    at: spot(k.pos),
    vel: spot(k.vel),
    turn: [k.yaw, k.edge, k.skid, k.spin, k.flip].map(near),
    down: near(k.crashed),
    feet: k.model.feet.map(spot),
    bones: k.model.root.children[0].type === 'Bone' ? bones(k.model.root) : [],
  });
  const bones = (rootNode) => {
    const all = [];
    rootNode.traverse(
      (o) => o.isBone && all.push(...spot(o.position), near(o.quaternion.x), near(o.quaternion.w)),
    );
    return all;
  };
  const note = (what, value) => log.push([what, value]);
  const render = game.post.composer.render;
  const draw = (on) => (game.post.composer.render = on ? render : () => {});
  const picture = (name) => {
    draw(true);
    game.tick(1 / 60);
    pictures[name] = game.renderer.domElement.toDataURL('image/png');
    draw(false);
  };
  const ui = () => document.querySelector('#ui').innerHTML.replace(/\s+/g, ' ').replace(/> </g, '><');
  const run = (frames, each) => {
    for (let i = 0; i < frames; i++) {
      each?.();
      game.tick(1 / 60);
    }
  };

  game.manual = true;
  // everyone breathes to their own random time, which depends on how much was loaded before them
  for (const [i, rider] of game.skiers.entries()) {
    rider.model.time = i * 2.5;
  }
  draw(false);
  reseed(100 + index);
  run(240);
  note('menu camera', spot(game.cam.position));
  picture('menu');
  note('menu ui', ui());

  reseed(200 + index);
  await game.ride(index);
  reseed(300 + index);
  let frame = 0;
  while (!game.ui.showsResult && frame < 60 * 200) {
    autopilot.steer(index);
    game.tick(1 / 60);
    if (frame % 15 === 0) {
      note(`ride ${frame}`, [
        skier(game.hero),
        game.run && [near(game.run.score), near(game.run.flow), game.run.mult],
        spot(game.cam.position),
      ]);
    }
    if ([200, 900, 2400, 4800].includes(frame)) {
      picture(`ride-${frame}`);
    }
    frame++;
  }
  note('finished', [game.state, frame, ui()]);
  run(60);
  picture('result');
  game.keys.clear();

  const { hero } = game;
  const falls = ['Caught an edge', 'Hugged a tree', 'Not quite round'];
  for (let i = 0; i < 6; i++) {
    reseed(400 + i);
    await game.ride(index);
    game.count = 0.01;
    run(4);
    hero.reset(300 + i * 230, game.mountain.pistes[index].centre(300 + i * 230));
    hero.vel.set(i - 3, -4, -10 - i * 3);
    run(20);
    hero.crash(falls[i % 3], i % 3 === 1 ? { x: hero.pos.x + 0.3, z: hero.pos.z - 1 } : undefined);
    for (let k = 0; k < 24; k++) {
      run(15);
      note(`fall ${i}.${k}`, skier(hero));
      if (i < 2 && k === 2) {
        picture(`fall-${i}`);
      }
    }
  }

  // on foot into the lodge, up with the lift, and off at the top
  reseed(450);
  await game.startInVillage();
  const { lodge, props } = game.world;
  const { foot } = game;
  const V = hero.pos.constructor;
  const looks = [lodge.door.at, lodge.things[0].at, lodge.things[1].at];
  for (const [i, at] of looks.entries()) {
    foot.start(at, lodge.door.yaw + i);
    game.keys.add('KeyW');
    run(30);
    game.keys.clear();
    run(90);
    note(`walk ${i}`, [skier(hero), spot(foot.walker.pos), near(foot.walker.yaw), spot(game.cam.position)]);
    picture(`walk-${i}`);
  }
  foot.start(new V().copy(props.lift.boarding), 0);
  run(2);
  game.ui.act('E');
  for (let i = 0; i < 6; i++) {
    run(200);
    note(`lift ${i}`, [game.lift.phase, spot(game.lift.pos), near(game.lift.yaw), spot(game.cam.position)]);
  }
  picture('lift');
  game.lift.skip();
  run(60 * 12);
  note('off the lift', [game.mode, skier(hero), spot(game.cam.position)]);
  picture('top');

  reseed(500);
  game.toMenu();
  game.go('gear');
  for (const options of [0, 1, 2, 3, 4, 5]) {
    for (const slot of document.querySelectorAll('.sw')) {
      slot.children[options]?.click();
    }
    run(40);
    picture(`gear-${options}`);
  }
  note('gear ui', ui());
  note('saved', Object.entries(localStorage).sort());
  note('sounds', sounds);
  return { log, pictures };
}

/** Pictures of the interface itself, on a wide and a narrow window, with the mountain hidden. */
async function photographScreens(page) {
  const pictures = {};
  await page.addStyleTag({
    content: '#view{visibility:hidden} *{transition:none!important;animation:none!important}',
  });
  await pause(1700); // messages from the last ride remove themselves
  for (const [size, width, height] of [
    ['wide', 1100, 700],
    ['narrow', 400, 800],
  ]) {
    await page.setViewport({ width, height });
    for (const screen of ['menu', 'gear', 'hud', 'pause', 'map']) {
      await page.evaluate((name) => {
        game.go(name);
        document.activeElement?.blur();
      }, screen);
      await pause(120);
      const png = await page.screenshot({ encoding: 'base64' });
      pictures[`screen-${screen}-${size}`] = `data:image/png;base64,${png}`;
    }
  }
  return pictures;
}

/** Runs in the page: how many of the numbers in two pictures are more than a shade apart. */
async function difference(before, after) {
  const [a, b] = await Promise.all(
    [before, after].map(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }),
  );
  return a.length === b.length
    ? a.reduce((sum, v, i) => sum + (Math.abs(v - b[i]) > 2 ? 1 : 0), 0)
    : a.length;
}

/**
 * The browser draws the edges of text and of the map on the lodge's wall a little differently every time. That is a few
 * hundred numbers out of two million; anything real changes far more.
 */
const EDGES = 600;
async function changedPictures(page, before, now) {
  const changed = [];
  for (const name of Object.keys(before)) {
    if (before[name] === now[name]) {
      continue;
    }
    if (!now[name] || (await page.evaluate(difference, before[name], now[name])) > EDGES) {
      changed.push(name);
    }
  }
  return changed;
}

async function record(browser, index) {
  const { page, errors } = await browser.open({
    width: 960,
    height: 540,
    async prepare(p) {
      await p.evaluateOnNewDocument(freeze);
      await p.evaluateOnNewDocument(await readFile(join(import.meta.dirname, 'autopilot.js'), 'utf8'));
      await p.setRequestInterception(true);
      p.on('request', (r) => (r.url().includes('/music/') ? r.abort() : r.continue()));
    },
  });
  await page.waitForNetworkIdle({ idleTime: 700 }); // small textures arrive after the game is ready
  const result = await page.evaluate(play, index);
  Object.assign(result.pictures, await photographScreens(page));
  const now = { ...result, errors: errors.filter((e) => !e.includes('ERR_FAILED')) };
  if (save) {
    return { now };
  }
  const before = JSON.parse(await readFile(fileOf(index), 'utf8'));
  return { now, before, changed: await changedPictures(page, before.pictures, now.pictures) };
}

const browser = await openBrowser({ root });
let failed = false;
try {
  await mkdir(OUT, { recursive: true });
  const results = await Promise.all([0, 1, 2].map((index) => record(browser, index)));
  for (const [index, { now, before, changed }] of results.entries()) {
    if (now.errors.length) {
      console.log(`run ${index}: page errors`, now.errors.slice(0, 3));
    }
    failed ||= now.errors.length > 0;
    if (save) {
      await writeFile(fileOf(index), JSON.stringify(now));
      console.log(
        `run ${index}: saved ${now.log.length} records and ${Object.keys(now.pictures).length} pictures`,
      );
      continue;
    }
    const wrong = before.log.flatMap((entry, i) =>
      JSON.stringify(entry) === JSON.stringify(now.log[i]) ? [] : [i],
    );
    for (const name of changed) {
      for (const [when, pictures] of [
        ['before', before.pictures],
        ['after', now.pictures],
      ]) {
        const png = Buffer.from((pictures[name] ?? '').split(',')[1] ?? '', 'base64');
        await writeFile(join(OUT, `${index}-${name}-${when}.png`), png);
      }
    }
    if (!wrong.length && before.log.length === now.log.length && !changed.length) {
      console.log(
        `run ${index}: same (${now.log.length} records, ${Object.keys(now.pictures).length} pictures)`,
      );
      continue;
    }
    failed = true;
    console.log(
      `run ${index}: DIFFERENT. Changed records: ${wrong.length} of ${before.log.length}${wrong.length ? ` (${wrong.slice(0, 8).map((i) => before.log[i][0])})` : ''}. Changed pictures: ${changed.join(', ') || 'none'}`,
    );
    for (const i of wrong.slice(0, 4)) {
      const [a, b] = [before.log[i], now.log[i] ?? []].map((entry) => JSON.stringify(entry[1]) ?? '');
      let from = 0;
      while (a[from] === b[from] && from < a.length) {
        from++;
      }
      from = Math.max(0, from - 60);
      console.log(
        `  ${before.log[i][0]}\n    before ${a.slice(from, from + 200)}\n    now    ${b.slice(from, from + 200)}`,
      );
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);

import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans/index.css';
import { exposeForTests } from './debug';
import { loadModels } from './game/assets';
import { Game } from './game/game';
import { View } from './game/view';

const LOADING_SHARE = 0.36; // how much of the progress bar the models take; the first track takes the rest

async function boot() {
  const game = new Game(new View(document.querySelector<HTMLCanvasElement>('#view')!));
  game.view.resize();
  const loading = loadModels((done) => void game.ui.wipe(true, done * LOADING_SHARE));
  game.pace.measure(loading);
  const models = await loading;
  await game.start(models);
  exposeForTests(game);
}

boot().catch((e) => {
  console.error(e);
  document.querySelector('#wipe b')!.textContent = 'Something didn’t load. Try refreshing.';
});

import type { Game } from './game/game';
import { LENGTH, PISTES } from './world/pistes';

/** `window.game`, for the tests in `tests/` and for poking at the game from the browser console. */
export function exposeForTests(game: Game) {
  const { view, controls } = game;
  Object.assign(game, {
    LENGTH,
    PISTES,
    cam: view.cam,
    keys: controls.keys,
    post: view.post,
    renderer: view.renderer,
  });
  Object.assign(window, { game });
}

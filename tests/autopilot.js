/* Runs inside the page. Skis a whole track by pressing the same keys a player would. */
window.autopilot = {
  /** Holds the keys for one frame: aim for the next gate or jump, and do a trick in the air. */
  steer() {
    const { hero, keys } = game;
    const { track } = game.world;
    const jump = track.jumps.find((j) => j.s > hero.s && j.s - hero.s < 60);
    const gate = track.gates.find((g) => g.s > hero.s + 4) ?? {
      x: track.centre(hero.s + 20),
      s: hero.s + 20,
    };
    const target = jump ? { x: jump.x, s: Math.max(jump.s - 4, hero.s + 6) } : gate;
    const turn = Math.atan2(target.x - hero.pos.x, target.s - hero.s) - hero.yaw;

    keys.clear();
    if (hero.grounded) {
      if (turn > 0.05) {
        keys.add('ArrowRight');
      }
      if (turn < -0.05) {
        keys.add('ArrowLeft');
      }
      if (jump && jump.s - hero.s < 9) {
        keys.add('Space');
      }
    } else if (hero.airTime < 0.62) {
      const jumpsSoFar = track.jumps.filter((j) => j.s < hero.s + 3).length;
      keys.add(['ShiftLeft', 'ArrowRight', 'ArrowDown'][jumpsSoFar % 3]);
    }
  },
};

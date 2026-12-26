/* Runs inside the page. Skis a run by pressing the same keys a player would. */
window.autopilot = {
  /** Holds the keys for one frame: aim for the next gate or jump of a run, and do a trick in the air. */
  steer(index) {
    const { hero, keys, mountain } = game;
    const piste = mountain.pistes[index];
    const jump = piste.jumps.find((j) => j.s > hero.s && j.s - hero.s < 60);
    const gate = piste.gates.find((g) => g.s > hero.s + 4) ?? {
      x: piste.centre(hero.s + 20),
      s: hero.s + 20,
    };
    const target = jump ? { x: jump.x, s: Math.max(jump.s - 4, hero.s + 6) } : gate;
    // backwards after half a turn, the tails lead
    const heading = hero.yaw + (hero.isBackwards ? Math.PI : 0);
    const off = Math.atan2(target.x - hero.pos.x, target.s - hero.s) - heading;
    const turn = Math.atan2(Math.sin(off), Math.cos(off));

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
      const jumpsSoFar = piste.jumps.filter((j) => j.s < hero.s + 3).length;
      const trick = ['ShiftLeft', 'ArrowRight', 'ArrowDown'][jumpsSoFar % 3];
      // a spin goes on for a moment after letting go: stop at half a turn
      if (trick !== 'ArrowRight' || hero.spin + hero.spinSpeed / 4 < Math.PI) {
        keys.add(trick);
      }
    }
  },
};

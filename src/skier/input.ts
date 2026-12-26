/** What the skier is asked to do. Steer: -1 left, 1 right. Flip: -1 forwards, 1 backwards. */
export interface Input {
  steer: number;
  flip: number;
  tuck: boolean;
  brake: boolean;
  jump: boolean;
  grab: boolean;
}

export const noInput = (): Input => ({
  steer: 0,
  flip: 0,
  tuck: false,
  brake: false,
  jump: false,
  grab: false,
});

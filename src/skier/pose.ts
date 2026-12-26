/** Everything the body can be asked to show. Most values go from 0 to 1 and can be mixed freely. */
export interface Pose {
  crouch: number;
  /** into the turn, in radians */
  lean: number;
  /** shoulders against hips, in radians */
  twist: number;
  /** metres per second; the body shakes a little when it is high */
  speed: number;
  /** standing still, looking around */
  idle: number;
  /** pushing off with the poles */
  push: number;
  tuck: number;
  brake: number;
  cheer: number;
  /** off balance after a bad landing */
  wobble: number;

  // in the air
  air: number;
  /** spinning, -1 to 1: arms pull in */
  wrap: number;
  /** curled up in a flip */
  ball: number;
  /** arms thrown up to start a flip */
  reach: number;
  /** opened up, reaching for the snow */
  land: number;
  /** holding a ski, and which grab: neither mute nor tail is a safety grab */
  grab: number;
  mute: number;
  tail: number;
}

export const restPose = (): Pose => ({
  crouch: 0.2,
  lean: 0,
  twist: 0,
  speed: 0,
  idle: 0,
  push: 0,
  tuck: 0,
  brake: 0,
  cheer: 0,
  wobble: 0,
  air: 0,
  wrap: 0,
  ball: 0,
  reach: 0,
  land: 0,
  grab: 0,
  mute: 0,
  tail: 0,
});

/** Where getting up after a fall begins. */
export const FALLEN: Partial<Pose> = {
  crouch: 1,
  lean: 0,
  twist: 0,
  idle: 0,
  push: 0,
  tuck: 0,
  wobble: 0,
  air: 0,
  wrap: 0,
  ball: 0,
  reach: 0,
  land: 0,
  grab: 0,
};

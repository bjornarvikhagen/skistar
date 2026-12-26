import * as THREE from 'three';
import skies from '../../public/assets/skies.json';
import { U } from '../gfx';
import { clamp } from '../math';
import { type Day, NIGHT_TINT, type PhotoKey, photoOf } from './day';
import { LOOKS, type Look, SKIES } from './looks';
import { loadHeights, makePeaks, type Peaks } from './peaks';
import { LightMixer, makeDome, makeSkyLight, type SkyUniforms } from './sky';
import type { Weather } from './weather';

const FULL_TURN = Math.PI * 2;
const WHITE = new THREE.Color(1, 1, 1);
/** the light moves on in steps this small, in radians, so that shadow edges don't crawl all the time */
const STEP = 0.004;
/** how bright grey clouds are, next to the sky they cover */
const GREY = new THREE.Color(0.86, 0.93, 1.02);

/** Everything in the distance: sky, mountains, and the light they give. */
export class Backdrop {
  readonly group = new THREE.Group();
  /** light from all around */
  readonly env: THREE.Texture;
  /** where the light comes from: the sun, or the moon */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  /** the light right now, with the weather in it */
  readonly look: Look = { ...LOOKS.day, sun: new THREE.Color() };

  private constructor(
    private photos: Record<PhotoKey, THREE.Texture>,
    private uniforms: SkyUniforms,
    private peaks: Peaks,
    private lights: LightMixer,
  ) {
    this.group.add(makeDome(uniforms), peaks.group);
    this.env = lights.texture;
  }

  static async make(renderer: THREE.WebGLRenderer) {
    const load = async (key: PhotoKey) => {
      const photo = await new THREE.TextureLoader().loadAsync(
        `${import.meta.env.BASE_URL}assets/sky_${key}.jpg`,
      );
      photo.generateMipmaps = false;
      photo.minFilter = THREE.LinearFilter;
      photo.wrapS = THREE.RepeatWrapping;
      photo.colorSpace = THREE.NoColorSpace;
      return photo;
    };
    const [heights, day, golden, dusk] = await Promise.all([
      loadHeights(),
      load('day'),
      load('golden'),
      load('dusk'),
    ]);
    const photos = { day, golden, dusk };
    const uniforms: SkyUniforms = {
      ...U,
      tSkyA: { value: day },
      tSkyB: { value: day },
      uTurns: { value: new THREE.Vector2() },
      uBlend: { value: 0 },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uGrey: { value: new THREE.Color() },
      uDisc: { value: new THREE.Vector3(0, 1, 0) },
      uMoon: { value: 0 },
    };
    // one light from all around for every time of day, and one for clouds
    const made = SKIES.map(({ key }) => {
      const average = key === 'night' ? NIGHT_TINT.clone().multiplyScalar(1.6) : colour(skies[key].average);
      uniforms.tSkyA.value = photos[photoOf(key)];
      uniforms.uTint.value.copy(key === 'night' ? NIGHT_TINT : WHITE);
      return makeSkyLight(renderer, uniforms, snowBelow(average, LOOKS[key]));
    });
    uniforms.uCloud.value = 1;
    uniforms.uGrey.value.copy(GREY);
    const clouds = () => makeSkyLight(renderer, uniforms, GREY.clone().multiplyScalar(0.7));
    made.push(clouds());
    const mixer = new LightMixer(renderer, made, clouds());
    uniforms.uCloud.value = 0;
    return new Backdrop(photos, uniforms, makePeaks(heights, uniforms), mixer);
  }

  /** Makes the sky and all light look like this moment. */
  light(day: Day, weather: Weather) {
    const { uniforms, look } = this;
    const { cloud } = weather;
    const [a, b] = [day.from.key, day.to.key];
    U.uCloud.value = cloud;
    U.uSnowing.value = weather.snow;
    uniforms.tSkyA.value = this.photos[photoOf(a)];
    uniforms.tSkyB.value = this.photos[photoOf(b)];
    // from dusk to night the photo stays and only gets darker
    uniforms.uBlend.value = photoOf(a) === photoOf(b) ? 0 : day.mix;
    uniforms.uTint.value.copy(WHITE).lerp(NIGHT_TINT, day.night);
    const turn = day.isMoon ? 1.4 : day.azimuth;
    uniforms.uTurns.value.set(
      (skies[photoOf(a)].azimuth - turn) / FULL_TURN,
      (skies[photoOf(b)].azimuth - turn) / FULL_TURN,
    );
    uniforms.uDisc.value.copy(day.disc);
    uniforms.uMoon.value = Number(day.isMoon);
    if (this.sunDir.angleTo(day.light) > STEP) {
      this.sunDir.copy(day.light);
    }

    // how bright the clouds are depends on what is above them
    const bright = Math.max(day.average.g, 0.07) * 0.92;
    const grey = uniforms.uGrey.value.copy(GREY).multiplyScalar(bright);
    Object.assign(look, day.look, { sun: look.sun.copy(day.look.sun).multiplyScalar((1 - cloud) ** 1.6) });
    look.fog = day.look.fog * (1 + 5.5 * weather.snow);
    look.exposure = day.look.exposure * (1 + 0.32 * cloud * (1 - day.night));
    this.share(day, grey);

    const shares = SKIES.map(
      ({ key }) => ((a === key ? 1 - day.mix : 0) + (b === key ? day.mix : 0)) * (1 - cloud),
    );
    this.lights.mix([...shares, cloud * bright]);
  }

  /** Gives every material in the game the light and haze of this moment. */
  private share(day: Day, grey: THREE.Color) {
    const { look } = this;
    const cloud = U.uCloud.value;
    const horizon = day.horizon.clone().lerp(grey, cloud);
    U.uSun.value.copy(this.sunDir);
    U.uSunCol.value.copy(look.sun);
    U.uSky.value.copy(day.average).lerp(grey, cloud);
    U.uFog.value.copy(horizon).multiplyScalar(look.fogMul);
    U.uFogSun.value
      .copy(look.sun)
      .multiplyScalar(look.sunFog / 6)
      .lerp(horizon, clamp(0.25 + cloud, 0, 1));
    U.uFogDen.value = look.fog;
    U.uNight.value = day.night;
  }

  update(view: THREE.Frustum) {
    this.peaks.update(view);
  }
}

const colour = (rgb: number[]) => new THREE.Color().fromArray(rgb);
/** The light that snow under this sky throws back up. */
const snowBelow = (average: THREE.Color, look: Look) =>
  average
    .clone()
    .multiplyScalar(0.62)
    .add(look.sun.clone().multiplyScalar(0.055))
    .multiplyScalar(look.ground);

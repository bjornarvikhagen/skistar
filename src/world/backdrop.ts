import * as THREE from 'three';
import skies from '../../public/assets/skies.json';
import { U } from '../gfx';
import { LOOKS, type Look, type SkyKey } from './looks';
import { loadHeights, makePeaks, type Peaks } from './peaks';
import { makeDome, makeSkyLight } from './sky';

const FULL_TURN = Math.PI * 2;

/** The way to the sun. `azimuth` 0 is straight down the mountain, positive to the right. */
const towards = (azimuth: number, elevation: number) =>
  new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  );

/** Everything in the distance: sky, mountains, and the light they give. */
export class Backdrop {
  private constructor(
    readonly group: THREE.Group,
    /** light from all around */
    readonly env: THREE.Texture,
    readonly sunDir: THREE.Vector3,
    private photo: THREE.Texture,
    private peaks: Peaks,
  ) {}

  static async make(key: SkyKey, renderer: THREE.WebGLRenderer) {
    const sky = skies[key]; // measured from the photo
    const look = LOOKS[key];
    const [photo, heights] = await Promise.all([
      new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}assets/sky_${key}.jpg`),
      loadHeights(),
    ]);
    photo.generateMipmaps = false;
    photo.minFilter = THREE.LinearFilter;
    photo.wrapS = THREE.RepeatWrapping;
    photo.colorSpace = THREE.NoColorSpace;

    // light comes from a little higher than the sun in the photo when that is very low
    const sunDir = towards(look.azimuth, Math.max(sky.elevation, look.minEl));
    const average = new THREE.Color().fromArray(sky.average);
    shareLight(look, sunDir, average, new THREE.Color().fromArray(sky.horizon));
    const uniforms = {
      ...U,
      tSky: { value: photo },
      uTurn: { value: sky.azimuth / FULL_TURN - look.azimuth / FULL_TURN },
      uDisc: { value: towards(look.azimuth, sky.elevation) },
    };
    const dome = makeDome(uniforms);
    const env = makeSkyLight(renderer, dome, uniforms, average, look);
    const peaks = makePeaks(heights, uniforms);
    const group = new THREE.Group().add(dome, peaks.group);
    return new Backdrop(group, env, sunDir, photo, peaks);
  }

  update(view: THREE.Frustum) {
    this.peaks.update(view);
  }

  dispose() {
    this.env.dispose();
    this.photo.dispose();
    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    });
  }
}

/** Gives every material in the game the light and haze of this time of day. */
function shareLight(look: Look, sunDir: THREE.Vector3, average: THREE.Color, horizon: THREE.Color) {
  U.uSun.value.copy(sunDir);
  U.uSunCol.value.copy(look.sun);
  U.uSky.value.copy(average);
  U.uFog.value.copy(horizon).multiplyScalar(look.fogMul);
  U.uFogSun.value
    .copy(look.sun)
    .multiplyScalar(look.sunFog / 6)
    .lerp(horizon, 0.25);
  U.uFogDen.value = look.fog;
}

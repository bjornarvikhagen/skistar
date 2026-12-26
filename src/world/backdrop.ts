import * as THREE from 'three';
import skies from '../../public/assets/skies.json';
import { U } from '../gfx';
import { LOOKS, type Look } from './looks';
import { loadHeights, type Mountains, makeMountains } from './mountains';
import { makeDome, makeSkyLight } from './sky';
import type { TrackDef } from './track';

const FULL_TURN = Math.PI * 2;

/** The way to the sun. `azimuth` 0 is straight down the track, positive to the right. */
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
    private mountains: Mountains,
  ) {}

  static async make(def: TrackDef, renderer: THREE.WebGLRenderer) {
    const sky = skies[def.sky]; // measured from the photo
    const look = LOOKS[def.sky];
    const [photo, heights] = await Promise.all([
      new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}assets/sky_${def.sky}.jpg`),
      loadHeights(),
    ]);
    photo.generateMipmaps = false;
    photo.minFilter = THREE.LinearFilter;
    photo.wrapS = THREE.RepeatWrapping;
    photo.colorSpace = THREE.NoColorSpace;

    // light comes from a little higher than the sun in the photo when that is very low
    const sunDir = towards(def.sunAz, Math.max(sky.elevation, look.minEl));
    const average = new THREE.Color().fromArray(sky.average);
    shareLight(look, sunDir, average, new THREE.Color().fromArray(sky.horizon));
    const uniforms = {
      ...U,
      tSky: { value: photo },
      uTurn: { value: sky.azimuth / FULL_TURN - def.sunAz / FULL_TURN },
      uDisc: { value: towards(def.sunAz, sky.elevation) },
    };
    const dome = makeDome(uniforms);
    const env = makeSkyLight(renderer, dome, uniforms, average, look);
    const mountains = makeMountains(def, heights, uniforms);
    const group = new THREE.Group().add(dome, mountains.group);
    return new Backdrop(group, env, sunDir, photo, mountains);
  }

  update(view: THREE.Frustum) {
    this.mountains.update(view);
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

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadHeads } from '../people/shapes';
import { lighterReady } from '../world/lighter';
import { loadLodge } from '../world/lodge/lodge';
import type { Models } from './world';

/** Fetches the 3D models and the title font. `progress` goes from 0 to 1. */
export async function loadModels(progress: (done: number) => void): Promise<Models> {
  const loader = new GLTFLoader();
  let loaded = 0;
  const count = async <T>(loading: Promise<T>) => {
    const model = await loading;
    progress(++loaded / 5);
    return model;
  };
  const load = (name: string) => count(loader.loadAsync(`${import.meta.env.BASE_URL}assets/${name}`));
  const [skier, trees, rocks, lodge, heads] = await Promise.all([
    load('rider.glb'),
    load('trees.glb'),
    load('rocks.glb'),
    count(loadLodge()),
    count(loadHeads()),
    lighterReady,
    document.fonts.load('900 40px "Anybody Variable"'), // painted on the finish arch
  ]);
  return { skier, trees, rocks, lodge, heads };
}

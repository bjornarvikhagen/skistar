import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lighterReady } from '../world/lighter';
import type { Models } from './world';

/** Fetches the 3D models and the title font. `progress` goes from 0 to 1. */
export async function loadModels(progress: (done: number) => void): Promise<Models> {
  const loader = new GLTFLoader();
  let loaded = 0;
  const load = async (name: string) => {
    const model = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/${name}`);
    progress(++loaded / 3);
    return model;
  };
  const [skier, trees, rocks] = await Promise.all([
    load('rider.glb'),
    load('trees.glb'),
    load('rocks.glb'),
    lighterReady,
    document.fonts.load('900 40px "Anybody Variable"'), // painted on the finish arch
  ]);
  return { skier, trees, rocks };
}

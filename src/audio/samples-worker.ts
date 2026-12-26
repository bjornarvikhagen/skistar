import { makeSamples } from './samples';

// on its own thread, so that the game doesn't wait
const samples = makeSamples();
const buffers = [...Object.values(samples.loops), ...Object.values(samples.hits).flat()].map(
  ({ buffer }) => buffer,
);
postMessage(samples, { transfer: buffers });

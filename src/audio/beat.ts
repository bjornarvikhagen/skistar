/** Short pieces of sound per second. */
const PIECES = 100;

export interface Beat {
  /** beats per minute */
  bpm: number;
  /** seconds from the start of the song to a beat */
  phase: number;
}

/** Finds the tempo and beat of a song: first where sounds begin, then the steady pulse that explains them best. */
export function findBeat(samples: Float32Array, rate: number): Beat {
  const onsets = findOnsets(samples, rate);
  // a minute and a half is enough; skip the intro
  const from = Math.floor(onsets.length * 0.08);
  const to = Math.min(onsets.length, from + PIECES * 90);
  let best = { bpm: 120, phase: 0, score: -Infinity };
  const tryRange = (low: number, high: number, step: number) => {
    for (let bpm = low; bpm <= high; bpm += step) {
      const { strength, phase } = foldOver(onsets, from, to, bpm);
      const likely = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.7) ** 2); // songs are mostly around 125
      if (strength * likely > best.score) {
        best = { bpm, phase, score: strength * likely };
      }
    }
  };
  tryRange(78, 176, 0.1);
  tryRange(best.bpm - 0.12, best.bpm + 0.12, 0.01);
  const { bpm, phase } = best;
  return { bpm: bpm > 145 ? bpm / 2 : bpm, phase }; // feel the slower pulse, not every eighth note
}

/** How much louder each piece is than just before, with the bass counting most. */
function findOnsets(samples: Float32Array, rate: number) {
  const length = Math.round(rate / PIECES);
  const count = Math.floor(samples.length / length);
  const bass = new Float32Array(count);
  const all = new Float32Array(count);
  const smoothing = 1 - Math.exp((-2 * Math.PI * 150) / rate); // keeps what is below 150 Hz
  let low = 0;
  for (let i = 0; i < count; i++) {
    let bassEnergy = 0;
    let energy = 0;
    for (let k = i * length; k < (i + 1) * length; k++) {
      low += smoothing * (samples[k] - low);
      bassEnergy += low * low;
      energy += samples[k] * samples[k];
    }
    bass[i] = Math.log(1e-5 + bassEnergy / length);
    all[i] = Math.log(1e-5 + energy / length);
  }
  const onsets = new Float32Array(count);
  for (let i = 2; i < count; i++) {
    onsets[i] = Math.max(0, bass[i] - bass[i - 2]) + 0.6 * Math.max(0, all[i] - all[i - 2]);
  }
  const mean = onsets.reduce((sum, v) => sum + v / count, 0);
  return onsets.map((v) => Math.min(v, mean * 8) - mean);
}

/** Lays all beats of a tempo on top of each other. If the tempo is right, the onsets pile up in one place. */
function foldOver(onsets: Float32Array, from: number, to: number, bpm: number) {
  const bins = 48;
  const beat = (60 * PIECES) / bpm;
  const pile = new Float32Array(bins);
  for (let i = from; i < to; i++) {
    pile[Math.floor(((i % beat) / beat) * bins) % bins] += onsets[i];
  }
  const withNeighbours = (i: number) => pile[i] + 0.5 * (pile[(i + 1) % bins] + pile[(i + bins - 1) % bins]);
  let top = 0;
  for (let i = 1; i < bins; i++) {
    if (withNeighbours(i) > withNeighbours(top)) {
      top = i;
    }
  }
  return { strength: withNeighbours(top), phase: ((top + 0.5) / bins) * (beat / PIECES) };
}

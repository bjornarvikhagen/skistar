/**
 * What the game remembers between visits. A browser can block storage or hold a broken save; the game then plays on
 * with its defaults. The names start with "hoh." because of an earlier title. Keep them, so old saves still work.
 */
type Key = 'best' | 'gear2' | 'gear3' | 'helped' | 'mute';

export function recall(key: Key): string | null {
  try {
    return localStorage.getItem(`hoh.${key}`);
  } catch {
    return null;
  }
}

export function remember(key: Key, value: string) {
  try {
    localStorage.setItem(`hoh.${key}`, value);
  } catch {
    // blocked or full: forget it
  }
}

/** Reads a saved object, or an empty one if there is nothing usable. */
export function recallObject(key: Key): Record<string, unknown> {
  try {
    const value = JSON.parse(recall(key) ?? '{}');
    return typeof value === 'object' && value ? value : {};
  } catch {
    return {};
  }
}

export function bestScore(track: string): number {
  return Number(recallObject('best')[track]) || 0;
}

export function saveBestScore(track: string, score: number) {
  remember('best', JSON.stringify({ ...recallObject('best'), [track]: score }));
}

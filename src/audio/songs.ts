/** Finds the player's song, and keeps one they dropped onto the game for next time. */

export interface Song {
  name: string;
  data: Blob;
}

const DATABASE = 'hoh-music'; // from an earlier title; keep it, so saved songs are still found
const STORE = 'f';
const KEY = 'song';

function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const request = use(database.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => {
        resolve(request.result);
        database.close();
      };
      request.onerror = () => reject(request.error);
    };
  });
}

export function keepSong(data: Blob) {
  withStore('readwrite', (store) => store.put(data, KEY)).catch(() => {
    // private browsing: it still plays, just not next time
  });
}

async function keptSong(): Promise<Song | null> {
  const data = await withStore<Blob | undefined>('readonly', (store) => store.get(KEY));
  return data ? { data, name: (data as File).name || 'Your song' } : null;
}

/** The dev server lists audio files from the project folder; see `localMusic` in vite.config.ts. */
async function songInFolder(which = 0): Promise<Song | null> {
  const folder = `${import.meta.env.BASE_URL}music/`;
  const names: string[] = await (await fetch(`${folder}index.json`)).json();
  if (!names[which]) {
    return null;
  }
  const file = await fetch(folder + encodeURIComponent(names[which]));
  return file.ok ? { name: names[which], data: await file.blob() } : null;
}

/** What the DJ on the summit plays: the second song in the folder, by name. */
export const findPartySong = () => songInFolder(1).catch(() => null);

/** Songs to try, best first: one the player dropped in earlier wins over one in the folder. */
export async function* findSongs(): AsyncGenerator<Song> {
  for (const look of [keptSong, () => songInFolder()]) {
    const song = await look().catch(() => null);
    if (song) {
      yield song;
    }
  }
}

import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { attachMultiplayer } from './multiplayer/server.ts';

const AUDIO: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};
const ext = (f: string) => f.split('.').pop()!.toLowerCase();

/** Offers any audio file in ./music or the project root to the game. Builds leave it out unless WITH_MUSIC=1. */
function localMusic(): Plugin {
  const root = import.meta.dirname;
  const dirs = [join(root, 'music'), root];
  const songs = () =>
    dirs.flatMap((d) =>
      existsSync(d)
        ? readdirSync(d)
            .filter((f) => ext(f) in AUDIO)
            .sort()
            .map((f) => join(d, f))
        : [],
    );
  return {
    name: 'local-music',
    configureServer(s) {
      s.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (!path.startsWith('/music/')) {
          return next();
        }
        if (path === '/music/index.json') {
          res.setHeader('content-type', 'application/json');
          return res.end(JSON.stringify(songs().map((f) => basename(f))));
        }
        let want = '';
        try {
          want = decodeURIComponent(path.slice(7));
        } catch {
          /* bad url */
        }
        const f = songs().find((x) => basename(x) === want);
        if (!f) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader('content-type', AUDIO[ext(f)]);
        res.setHeader('content-length', statSync(f).size);
        createReadStream(f).pipe(res);
      });
    },
    writeBundle(o) {
      const out = join(o.dir ?? 'dist', 'music');
      const list = process.env.WITH_MUSIC ? songs() : [];
      mkdirSync(out, { recursive: true });
      for (const f of list) {
        copyFileSync(f, join(out, basename(f)));
      }
      writeFileSync(join(out, 'index.json'), JSON.stringify(list.map((f) => basename(f))));
    },
  };
}
const multiplayer: Plugin = {
  name: 'multiplayer',
  configureServer({ httpServer }) {
    if (httpServer) {
      attachMultiplayer(httpServer);
    }
  },
  configurePreviewServer({ httpServer }) {
    attachMultiplayer(httpServer);
  },
};

export default defineConfig({
  base: './',
  plugins: [localMusic(), multiplayer],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});

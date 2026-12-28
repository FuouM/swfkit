// Draws the frames of a movie, without mods and with them, in a headless Chrome (site/wide.html), and writes the pixels
// to a file: for each tick the frame of the movie, then the frame with the mods, `width` x `height` RGB, in the box of the
// mods. Chrome needs no GPU (SwiftShader draws).
import { existsSync, mkdtempSync, openSync, closeSync, writeSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

export interface Capture { movie: string; mods: string; from: number; to: number; width: number; height: number }

const SITE = path.resolve(import.meta.dir, '../../site');
const CHROMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];

function chrome(): string {
  const env = process.env.CHROME;
  if (env) return env;
  for (const c of CHROMES) {
    const p = Bun.which(c);
    if (p) return p;
  }
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  throw new Error('no Chrome found: set the environment variable CHROME to its path');
}

/** Draws the ticks of `c` into `file` with `jobs` pages, each with a part of the ticks. */
export async function capture(c: Capture, file: string, jobs: number, progress: (done: number, all: number) => void): Promise<void> {
  const bin = chrome(), size = c.width * c.height * 3, all = c.to - c.from + 1;
  const profiles = mkdtempSync(path.join(tmpdir(), 'swfkit-wide-'));
  const fd = openSync(file, 'w');
  let done = 0, open = 0;
  const ended = Promise.withResolvers<void>();
  const server = await createServer({
    configFile: false, root: SITE, logLevel: 'error', cacheDir: path.join(profiles, 'vite'),
    optimizeDeps: { entries: ['wide.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
    plugins: [{
      name: 'swfkit-wide',
      configureServer(v) {
        v.middlewares.use((req, res, next) => {
          if (req.method !== 'POST') return next();
          const parts: Buffer[] = [];
          req.on('data', (d: Buffer) => parts.push(d));
          req.on('end', () => {
            const body = Buffer.concat(parts), frames = /^\/frames\/(\d+)$/.exec(req.url ?? '');
            if (frames) {
              writeSync(fd, body, 0, body.length, (Number(frames[1]) - c.from) * 2 * size);
              done += body.length / size / 2;
              progress(done, all);
            } else if (req.url === '/done') {
              if (--open === 0) ended.resolve();
            } else ended.reject(new Error(`the page failed: ${body.toString()}`));
            res.end();
          });
        });
      },
    }],
  });
  const pages: Bun.Subprocess[] = [];
  try {
    await server.listen();
    const address = server.httpServer!.address();
    if (!address || typeof address === 'string') throw new Error('the server has no port');
    const n = Math.min(jobs, all);
    open = n;
    for (let i = 0; i < n; i++) {
      const q = new URLSearchParams({
        m: c.movie, mods: c.mods, w: String(c.width), h: String(c.height),
        from: String(c.from + Math.floor((all * i) / n)), to: String(c.from + Math.floor((all * (i + 1)) / n) - 1),
      });
      const page = Bun.spawn([
        bin, '--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        `--user-data-dir=${path.join(profiles, String(i))}`, `http://127.0.0.1:${address.port}/wide.html?${q}`,
      ], { stdout: 'ignore', stderr: 'ignore' });
      pages.push(page);
      void page.exited.then((code) => ended.reject(new Error(`Chrome ended before the last frame (code ${code})`)));
    }
    await ended.promise;
  } finally {
    ended.promise.catch(() => {});
    for (const p of pages) p.kill();
    await Promise.all(pages.map((p) => p.exited));
    await server.close();
    closeSync(fd);
    rmSync(profiles, { recursive: true, force: true, maxRetries: 5 });
  }
}

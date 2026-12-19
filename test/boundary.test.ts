// swfkit stands alone: its sources import only themselves, three and node built-ins, so the package can leave the pve
// repository unchanged.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dir, '..');
const files = ['src', 'test', 'bench', 'mods'].flatMap((d) => readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts')).map((f) => path.join(d, f)));

test.each(files)('%s imports nothing outside swfkit', (f) => {
  const src = readFileSync(path.join(ROOT, f), 'utf8');
  const specs = [...src.matchAll(/(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]!);
  const outside = specs.filter((s) => {
    if (s === 'three' || s.startsWith('node:') || s.startsWith('bun:')) return false;
    if (!s.startsWith('.')) return true;
    return path.relative(ROOT, path.resolve(path.dirname(path.join(ROOT, f)), s)).startsWith('..');
  });
  expect(outside).toEqual([]);
});

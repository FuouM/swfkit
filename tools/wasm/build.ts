// Compiles wasm/scan.ts (AssemblyScript) into src/scanwasm.ts, the module as base64 text: a host needs no build step
// and no extra file to load, on the main thread, in a worker and in Bun.
//
//   bun run build:wasm           writes src/scanwasm.ts
//   bun run build:wasm --check   fails when src/scanwasm.ts is not the module of wasm/scan.ts (CI)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import asc from 'assemblyscript/asc';

const root = path.resolve(import.meta.dir, '../..');
const OUT = path.join(root, 'src/scanwasm.ts');

let wasm: Uint8Array | undefined;
const { error, stderr } = await asc.main(
  ['wasm/scan.ts', '-o', 'scan.wasm', '-O3', '--converge', '--noAssert', '--runtime', 'stub', '--enable', 'simd', '--use', 'abort=', '--baseDir', root],
  { writeFile: (_name: string, data: Uint8Array | string) => { if (typeof data !== 'string') wasm = data; } },
);
if (error || !wasm) {
  console.error(stderr.toString() || error);
  process.exit(1);
}
const text = `// Made by \`bun run build:wasm\` from wasm/scan.ts. Do not edit.
export const SCAN_WASM =
  '${Buffer.from(wasm).toString('base64')}';
`;
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('src/scanwasm.ts is not the module of wasm/scan.ts: run `bun run build:wasm`');
    process.exit(1);
  }
  console.log(`src/scanwasm.ts is up to date (${wasm.length} bytes)`);
} else {
  writeFileSync(OUT, text);
  console.log(`src/scanwasm.ts: ${wasm.length} bytes`);
}

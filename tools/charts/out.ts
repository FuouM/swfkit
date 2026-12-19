// The output folder of the chart generators. Give `--out <dir>` to set it. Without it, the generators write to
// out/charts under the swfkit root.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const at = process.argv.indexOf('--out');
const dir = at > 1 ? resolve(process.argv[at + 1]!) : resolve(import.meta.dir, '../../out/charts');
mkdirSync(dir, { recursive: true });

/** The path of a file in the output folder. */
export const out = (name: string): string => join(dir, name);

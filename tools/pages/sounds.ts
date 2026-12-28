// Writes event sounds of a Flash movie into its converted folder as `sounds/<id>.mp3`, for the clicks on its surprises
// (`sound` in mods/surprise.ts). The sound of the movie itself is in sound.webm.
//
//   bun tools/pages/sounds.ts <file.swf> <movie folder> <sound id>...
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readMovie } from '../../src/format/index';

const [swf, folder, ...ids] = Bun.argv.slice(2);
if (!swf || !folder || !ids.length) {
  console.error('usage: bun tools/pages/sounds.ts <file.swf> <movie folder> <sound id>...');
  process.exit(2);
}
const movie = readMovie(new Uint8Array(readFileSync(swf)));
mkdirSync(path.join(folder, 'sounds'), { recursive: true });
for (const id of ids) {
  const c = movie.characters.get(Number(id));
  if (c?.kind !== 'sound') throw new Error(`sounds: character ${id} is not a sound`);
  if (c.format.codec !== 2) throw new Error(`sounds: sound ${id} is not MP3`);
  const out = path.join(folder, 'sounds', `${id}.mp3`);
  writeFileSync(out, c.data);
  console.log(`${out}: ${c.data.length} bytes`);
}

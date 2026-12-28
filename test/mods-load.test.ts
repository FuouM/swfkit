// The mods that the web player loads for one movie (mods/load.ts) are those of the list of all movies (mods/index.ts).
import { expect, test } from 'bun:test';
import { MODS, SURPRISES } from '../mods/index';
import { loadMods, modsOf } from '../mods/load';

test.each(Object.keys(MODS))('%s loads its mods', async (name) => {
  expect(modsOf(name).mods).toEqual([]);
  const got = await loadMods(name);
  expect(got.mods).toBe(MODS[name]!);
  expect(got.surprises).toBe(SURPRISES[name]!);
  expect(modsOf(name)).toBe(got);
  for (const m of got.mods) expect(m.movie).toBe(name);
});

test('a movie without mods has none', async () => {
  expect(await loadMods('no_such_movie')).toEqual({ mods: [] });
});

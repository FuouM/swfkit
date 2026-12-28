# swfkit

swfkit reads Flash movies (SWF) as data and plays them in the browser as Adobe Flash Player draws them, pixel for pixel where it can. It runs no ActionScript.

- `swfkit/format`: the parser. It reads a SWF file into a movie document (`SwfDoc` of `swfkit/format/doc`): shapes, morphs, fonts, texts, bitmaps (with a JPEG decoder as Flash Player decodes), sounds, video, the timelines and the frame scripts as data. It runs in Bun and Node. `swfkit/format/oracle` holds the file layout of the Flash Player reference frames.
- `swfkit/play`: the player. It gives the display list of any frame as a pure function of the frame.
- `swfkit/mod`: mods. A `ModPlayer` shows a movie with changes: a different box (16:9), new characters (texts in a font of the mod), edits of the display list of each tick.
- `swfkit/gpu`: the GPU renderer (three.js, WebGL2), measured against Flash Player. Its shader texts are in `swfkit/glsl`, its three.js parts in `swfkit/gl`, its filter chain in `swfkit/gpufilter` and its texture cache in `swfkit/gputex`. `swfkit/draw`: the Canvas2D renderer. It draws on the CPU with the byte rules of the GPU renderer (raster in `swfkit/soft`), and its frames differ from Flash Player as little as those of the GPU renderer. A frame of 960 x 720 takes about 0.1 s, one of 1920 x 1080 about 0.2 s (more with large blurs).
- `swfkit/library`: loads a movie folder (the document and its bitmaps and video) for a renderer, and gives its symbols to code.
- The rules of the rasteriser: `swfkit/scan` (fills), `swfkit/stroker` (lines), `swfkit/spans` (span runs), `swfkit/saffron` (advanced anti-aliased text), `swfkit/bitmap`, `swfkit/gradient`, `swfkit/filter`, `swfkit/geom`, `swfkit/fixed` (the fixed-point rounding of the plugin). `swfkit/walk` holds the walks over shapes, glyphs, masks and edit text that both renderers share.
- Tools that run in Bun (`swfkit/node/*`, they need ffmpeg on the PATH):
  - `swfkit/node/import`: writes a movie folder (`movie.json`, bitmaps, video, sound) from a SWF file. `swfInfo` gives a summary of a SWF file.
  - `swfkit/node/audio`: mixes the sound as the movie plays it, frame by frame.
  - `swfkit/node/oracle`: records the frames of Adobe Flash Player (the NPAPI plugin in Pale Moon, which swfkit does not include) for a range of ticks. The caller gives the browser, the plugin folder, a profile folder and the output folder.
  - `swfkit/node/probe`: the display list of a movie folder at a time, as rows.
  - `swfkit/node/png`: the PNG writer of the tools.
- `swfkit/parity`: a browser module that compares the frames of a renderer with the frames of the oracle, tick by tick, and makes sheets of the worst ticks. A host page (such as the pve CLI) loads it and calls it.

Docs:

- [docs/FORMAT.md](docs/FORMAT.md): the movie document, the characters, the frame scripts and motion tweens.
- [docs/RENDERING.md](docs/RENDERING.md): the rules of the player and the renderers, each with how it is known (how Flash Player behaves, or measured against its frames).
- [docs/MODS.md](docs/MODS.md): how to write a mod, the mod API, the font tool, how the web player picks mods.

swfkit contains no code of Adobe Flash Player. The plugin is only an outside reference: its frames are compared with the frames of swfkit, and its behaviour is the reference for new code.

## Web player

`site/` is a small web app that plays converted movies (the movie folders that `swfkit/node/import` writes). It has a movie list, play and pause, a seek bar, and a choice of renderer: GPU (WebGL2) or Canvas2D. The Canvas2D renderer draws on the CPU, so it is much slower than the GPU, above all at 2160p. It draws in workers (`site/src/softdraw.ts`), so the page goes on meanwhile. Playback and video renders use several, each on a frame of its own (up to 6, fewer for large frames and on a CPU with few cores). Playback shows the frames that the CPU gives, at even distances. Steady lines is on by default: the lines take the pen `exact` ([docs/MODS.md](docs/MODS.md)), so a straight line moves smoothly with its figure. With it off, the lines draw as in Flash Player, which puts long upright and level lines of 1 to 3 px on whole px, so that they jitter in slow moves. The sound of the movie (`sound.webm`) is the clock. The player reads `movies/index.json` and loads `movies/<name>/`. On a phone (a narrow window, a phone held sideways or a touch tablet) the page is one column: the picture at the width of the screen, then the movies, with 44px touch targets. The Theme menu sets the layout: Auto (the screen decides), Desktop or Mobile. A tap on the picture plays or pauses; in fullscreen a tap first shows the transport. Safari on iPhone has no element fullscreen, so there the picture covers the window instead. While a movie plays on a phone held sideways, the picture covers the window. The speed, the renderer, the resolution, Steady lines and Play next at end are in a sheet that the Settings button opens. SoulWindow (`attachPlayer()`) does the taps, the fullscreen and the sheet.

The movies are not in the repository. They go to the GitHub release `movies`, one zip archive per movie:

1. Pack the movie folders: `bun tools/pages/pack.ts <movie folder>...`. This writes `out/movies/<name>.zip` for each folder, with the folder and only the files that the player loads.
2. Upload the archives. The first time, make the release: `gh release create movies --title movies --notes "Movies of the web player"`. Then: `gh release upload movies out/movies/<name>.zip --clobber` for each new or changed movie. A movie that you upload again replaces its old archive. The other archives stay.
3. Run the workflow Pages by hand (Actions > Pages > Run workflow). It downloads all zip archives of the release and unpacks them into `site/public/movies/` with `tools/pages/unpack.ts`. That tool also writes the movie list `index.json`: the titles and their order come from `tools/pages/titles.json`, and a movie that is not in that file shows its folder name, after the others. Then the workflow builds the site with the base path `/<repo>/` and deploys it to GitHub Pages. It does not run on push. Before the first run, set Settings > Pages > Source to "GitHub Actions".

GitHub Pages on a private repository needs a paid GitHub plan. The Pages site is public, also when the repository is private: everyone can see the movies of the release.

## Mods

A mod changes a movie while it plays, for example English texts in place of Japanese texts, or a 16:9 view of a 4:3 movie. The mods of a movie are TypeScript modules in `mods/<movie>/` (their list is `mods/<movie>/index.ts`; the player loads only those of the open movie). The web player has a Mods menu: Original, and a check box for each mod of the open movie. The checked mods apply together, in the order of the list. `&mods=english,wide` in the URL turns mods on. A movie with hidden parts that a click shows has a Surprises menu, which can highlight them ([docs/MODS.md](docs/MODS.md)). Without mods the player draws as before.

- `src/mod.ts`: `defineMod`, `modPlayback` (a playback with mods), `ModFrame` (the copy-on-write edits of a tick: `edit`, `remove`, `swap`, `add`), `text` (a static text in a font of a mod).
- `tools/fonts/font.ts`: converts a TrueType or OpenType font into a font of the document, so that the text of a mod draws as the text of the movie. `mods/fonts/round.ts` is Varela Round (SIL Open Font License 1.1, `mods/fonts/OFL.txt`) under the name "Swfkit Round". The display fonts of the lettering (`mods/letter.ts`) and their licenses are listed in `docs/MODS.md`.
- `mods/kit.ts`: helpers that the mods share: English texts that fit the box of a Japanese text, lines that show glyph by glyph, outlines, and new shapes from parts of the shapes of a movie.
- `site/sheet.html?m=<movie>&mods=<ids>&ticks=0..3797/60`: a contact sheet of the movie with mods, to check a mod on every shot.
- `bun tools/wide/check.ts <movie> --sheets`: looks for the common bugs of a `wide` mod on every tick (objects that pop in at the sides, art that ends inside the picture). See [docs/MODS.md](docs/MODS.md#check-a-mod).
- Nine movies have mods. Each has `english` (its Japanese texts in English). All but usatei have `wide` (16:9). chirumiru, iosys_d3_necromancer, iosys_d4_hinacle, iosys_toho9_sansuukyoushitsu, iosys_toho11_kyuukyokuyakinikurestaurant and lroom_marisa_stole also have `clean` (no lyric line).

See [docs/MODS.md](docs/MODS.md).

## Development

- `bun install` installs the dependencies.
- `bun run typecheck` checks the types of the package (`tsc -p .`) and of the web player and its tools (`tsc -p site`).
- `bun test` runs the tests.
- `bun run build:wasm` compiles the scanner `wasm/scan.ts` (AssemblyScript) into `src/scanwasm.ts`. That file is in the repository, so a host needs no build step. A change of a scan rule goes into `src/scan.ts` and `wasm/scan.ts`: `test/scanwasm.test.ts` compares the two.
- `bun run site:dev` serves the web player on your machine. It plays the movies in `site/public/movies/` (git ignores that folder). To fill it, unpack movie archives there: `bun tools/pages/unpack.ts out/movies/*.zip --titles tools/pages/titles.json`.
- `bun run site:build` builds the web player into `out/site/`. The environment variable `SITE_BASE` sets its base path (default `/`).
- `site/perf.html?m=<movie>&mods=<ids>&ticks=a..b` measures the time of each frame at movie speed: CPU, GPU (a timer query) and the sum. It holds the first tick for 1 s (`warm=<s>`), as a paused player does. `workers=0` draws without `ScanAhead`, `wasm=0` scans in TypeScript (without the workers), `raster=0` leaves out the work of the GPU (to measure the CPU alone), `repeats=0` draws the ticks too that repeat the picture before them (the player leaves them out), `hash=1` gives a hash of each frame (to compare frames with and without workers; every tick draws), `h` sets the frame height (default 1080). The result is JSON in `document.body.dataset.result`.
- The workflow CI runs the typecheck and the tests and builds the web player (without movies) on each push and pull request.

## Benchmarks

`bench/` holds the benchmarks of the renderers, the symbol library and the text code, with a synthetic movie (`bench/movie.ts`). Each benchmark says what its host must give (`bench/types.ts`): a WebGL renderer, a Canvas2D context or nothing. `bun run bench` runs the benchmarks that need no browser and adds one line per benchmark to `bench/results.jsonl`. A host with a browser runs the others (pve wraps them in its benchmark registry).

## Rules for this package

- swfkit imports only itself, `three` (a peer dependency) and the built-in modules of Bun and Node (`test/boundary.test.ts`).
- `bun test` runs its tests. `bun run typecheck` checks its types.
- Code that a host project does not need to change goes here. A host keeps only its own side (its project paths, its scenes, its UI).

## License

MIT OR Apache-2.0, at your choice: [LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE).

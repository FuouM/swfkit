# Mods

A mod changes a converted movie while it plays. The web player applies it in real time. The movie folder does not change.

A mod can do these things:

- Show a different box than the stage. A 16:9 mod shows a 16:9 box. The box can change on each tick (a crop or a pan).
- Add characters to the document: texts in a font of the mod, shapes, sprites.
- Edit the display list of each tick: remove objects, change objects (matrix, colour transform, filters, visibility, character), replace characters, add objects.

Mods compose. A list of mods applies in order: each mod edits the display list that the mods before it made.

## Rules

- The edit of a tick is a function of the tick only. Do not keep state from one tick to the next. Then a seek shows the same picture as playback.
- Do not change the objects of the display list directly. Use the edits of `ModFrame`. They copy an object before they change it (copy on write), so the movie's own player stays correct.
- Do the slow work once in `load` (layout of texts, new characters, sets of ids). The edit of a tick must be fast: it runs on each frame.
- Without mods the player uses the movie's own player, with no change.

## Write a mod

A mod is a module in `mods/<movie>/<name>.ts`. Its default export is the result of `defineMod` (`src/mod.ts`):

```ts
import { defineMod } from '../../src/mod';

export default defineMod({
  id: 'clean',              // the name in the URL: a-z, 0-9 and -
  title: 'No lyrics',       // the name in the Mods menu
  movie: 'chirumiru',       // the folder name of the movie
  load: (define, doc) => (tick, f) => {
    if (tick > 224) f.remove({ path: [256] });
  },
});
```

Then add the mod to the list of its movie in `mods/<movie>/index.ts`. The order of that list is the order in which the mods apply. The first mod of a movie also needs a line for the movie in `mods/index.ts` (the mods of all movies, for tools and tests) and one in `mods/load.ts` (the player loads the mods of a movie when it opens). `test/mods-load.test.ts` compares the two.

The fields of a mod:

- `stage`: a box in twips in place of the stage. Its aspect sets the size of the drawing buffer. The player shows it when the mod has no `view`. The stage of the last mod with a stage applies.
- `clip`: the box (twips) that the renderers fill with the background colour and clip the movie to. Default: `stage`. Make it larger than `stage` when `view` goes outside `stage`.
- `view(tick)`: the box (twips, the aspect of `stage`) that a tick shows. Default: `stage`. The view of the last mod with a view applies.
- `pen`: the pen of the lines. Default: the pen of Flash Player, whose width is a whole number of samples. With `exact` the width and the points of a line keep their fractions, and only the points of its outline go to whole samples. Then a line that scales slowly does not get thinner or thicker by a whole sample at one tick. A long upright or level line that moves goes along with its shape: the pen of Flash Player puts such a line 1, 2 or 3 px wide on the px grid, so it moves in steps of 1 px. One mod with `exact` sets it for all lines.
- `load(define, doc, replace)`: runs once when the playback starts. `define(c)` adds character `c` to the document and returns it with its new id (the ids come after those of the movie). `replace(id, c)` puts character `c` in place of character `id`: the objects keep their character id, and the mods after this one see `c`. `doc` has the characters of the movie and of the mods. `load` returns the edit of a tick: `(tick, f) => void`. Tick 0 shows the first frame to play.

## The edits of a tick

`f` is a `ModFrame`. Its edits select objects with a `Match`:

- `path`: the depths from the root. `[87, 13]` is the object at depth 13 in the object at depth 87 of the root.
- `under`: without `path`, the edit looks at all objects below the object at these depths. Default: the whole display list.
- `char`: a character id or a set of ids.
- `name`: the instance name of the object.

The edits:

- `f.edit(match, fn)`: `fn` gets a copy of each matched object and changes it. An object of a 3D motion tween has `persp`, a homography from its twips to the twips of its parent. The renderers then draw it by `persp` and do not use `matrix`, so change `persp` to move or scale it.
- `f.remove(match)`: removes the matched objects and their children.
- `f.swap(map)`: gives the objects of each character `k` of the map the character `map.get(k)`. The object keeps its place, colour transform, filters and frames. Use it for characters of the same kind (a text for a text).
- `f.add(obj, under)`: adds an object as a child of the object at the depths `under` (default: the root). Make the object once in `load` with `object({ char, depth, matrix })`.
- `f.at(path)` and `f.root`: read the display list. Do not change what they give.

## Text

`text(str, font, x, y, style)` makes a static text: lines split at `\n`, the first baseline at `y`, each line placed at `x` by `style.align` (stage px). `style.size` is the em in px, `style.leading` the distance of two baselines, `style.colors` a colour for each line. Define the font first, then the text: `const t = define(text('Hello', define(FONT), 0, 0, { size: 20, color: [255, 255, 255, 255] }))`. `textWidth(line, font, size)` gives the width of a line in px.

The text draws through the same glyph code as the texts of the movie.

### The kit of the mods

`mods/kit.ts` has the helpers that the mods of this repository share:

- `layout(en, font, area, size, align, colors, keep)`: an English text in the box of a Japanese text. It keeps the baselines of the Japanese lines (`keep`), or it shrinks and wraps the text to fit the box. `linesOf(t)` gives the baselines, colours and ems of the lines of a Japanese text.
- `revealSteps(t, lines, total)`: the texts of a line that shows glyph by glyph, one text for each step.
- `textOf(doc, id, who)` and `shapeOf(doc, id, who)`: a character of the movie of the right kind, or an error.
- `glow(color, blur, strength)`: an outline as a glow filter.
- `subset(shape, keep)`: a shape with only some of its contours, for example without the contours of Japanese glyphs.
- `composer(define, composed, filters)`: an edit that puts a sprite in place of each object of some shapes. `composed` gives the children of each sprite (`children` and `kid`), for example the art of the shape without its glyphs and an English text. `filters` gives more filters for the sprite of a shape. Each sprite gets its own list of children, so a later edit of one sprite does not change the others.
- `widen(shape, cx, k, part)`: a shape that is `k` times wider about `cx`. `part` is one contour or a set of contours that widen together.
- `fontOf(doc, id, who)`: a font of the movie with a layout. When a font of the movie has all Latin letters, its English texts look as the texts of the movie do.

### Lettering

`mods/letter.ts` makes logos and big words: `lettering(str, style)` gives a shape of the glyph outlines of `str`, centred on `style.x`, `style.y` (px).

- `face`: a colour, or a linear gradient (`{ stops, angle }`) over the box of the lettering. `faceOf(i)` gives another face to some letters.
- `edges`: outlines under the face, the lowest first. Each edge is `px` wide outside the face, and can move (`dx`, `dy`: a shadow) or repeat in `steps` (an extrusion). An edge of the colour of the face makes thin letters bold.
- `slant`, `turn`, `warp`: an italic lean, a turn of the whole, a change of each point. `each(i)` moves, turns and scales one letter.
- `width` shrinks the lettering to a width. `lineScale` gives each line its own size. `wordSpace` sets the width of a space.
- Each glyph fills by the nonzero rule, as fonts do, so strokes that overlap stay filled.

`letterShapes(str, style)` gives one shape for each letter, at its place in the lettering: for words that build up letter by letter. `joinShapes(shapes)` draws shapes as one.

### Fonts

`tools/fonts/font.ts` converts a TrueType or OpenType file into a font of the document (glyph outlines, codes, advances; 20480 units an em, as DefineFont3). It writes a TypeScript module:

```sh
bun tools/fonts/font.ts tools/fonts/VarelaRound-Regular.ttf mods/fonts/round.ts --name ROUND --family "Swfkit Round" --license "<copyright and license line>"
```

- `--chars` sets the characters to keep. Default: printable ASCII, Latin-1 and common typographic punctuation. The tool names the characters that the font does not have.
- Cubic curves become quadratic curves. Kerning is not kept.
- Use only fonts with a license that allows this, such as the SIL Open Font License. Keep the license file with the output. When the font has a Reserved Font Name, give the output a new name (`--family`): a converted subset is a Modified Version.

The bundled font `mods/fonts/round.ts` ("Swfkit Round") has the glyphs of Varela Round (Copyright 2023 The Varela Round Project Authors), SIL Open Font License 1.1. The license is in `mods/fonts/OFL.txt`. The source file is in `tools/fonts/`.

The display fonts for lettering are subsets of fonts from Google Fonts, each with its license file in `mods/fonts/`:

| Module | Name | Source | License |
|---|---|---|---|
| `heavy.ts` | Swfkit Heavy | Dela Gothic One | SIL OFL 1.1 (`OFL-DelaGothic.txt`) |
| `pop.ts` | Swfkit Pop | Mochiy Pop One | SIL OFL 1.1 (`OFL-Mochiypop.txt`) |
| `cute.ts` | Swfkit Cute | Hachi Maru Pop | SIL OFL 1.1 (`OFL-HachiMaruPop.txt`) |
| `hand.ts` | Swfkit Hand | Yomogi | SIL OFL 1.1 (`OFL-Yomogi.txt`) |
| `marker.ts` | Swfkit Marker | Permanent Marker | Apache License 2.0 (`LICENSE-PermanentMarker.txt`) |
| `mincho.ts` | Swfkit Mincho | Shippori Mincho B1 ExtraBold | SIL OFL 1.1 (`OFL-ShipporiMincho.txt`) |

The source files are large (they have the Japanese glyphs) and are not in the repository. Get them from `https://github.com/google/fonts` (`ofl/<name>/` or `apache/<name>/`) to convert them again.

### Text that belongs to the picture

An English text looks like a part of the movie when its letters have the character of the Japanese letters: a brush for a brush, a mincho for a mincho, a heavy gothic for a heavy gothic, with the same weight, colours and edges.

- `lettering` (`mods/letter.ts`) draws a word as a shape with a face, edges, a tilt or a warp. `bold` makes the thin strokes of a font heavier.
- `restyle` turns a static text into such a shape. The letters keep their places, sizes and colours. Use it with `inPlace` to set the English text on the lines of the Japanese text and then give it a weight and edges.
- `subtitle` (`mods/sub.ts`) sets a lyric line. Each movie has its style in `mods/<movie>/sub.ts`. `*` marks the words in the accent colour. `\n` makes two lines.
- `relook` (`mods/sub.ts`) gives the lyric lines of the movie the face and the edges of the same style. The `wide` mods use it, because there the line is on the picture and not on a black bar.

| Movie | Lyric line |
|---|---|
| chirumiru | white ice, blue edge, dark rim; ice blue accent |
| lroom_marisa_stole | white, pink edge, slate rim; yellow accent |
| lroom_overdrive | white round letters, pink edge, dark rim; yellow accent |
| iosys_toho9_sansuukyoushitsu | blue, white edge, thin blue rim (`LYRIC_LOOK` in `english.ts`) |
| iosys_d4_hinacle | white pen letters, thin dark rim, on the dark bar of the movie |
| iosys_d3_necromancer | white handwriting, deep red edge, ink rim; moon yellow accent; a mincho in the slow verse |
| iosys_toho11_kyuukyokuyakinikurestaurant | thin red hand letters, thick white edge, thin dark rim |

Look at the English text and the Japanese text side by side at the size of the player. An edge does not shrink with the letters: make a long line two lines before the letters become small.

## Surprises

Some movies have hidden parts that a click shows. Their scripts are ActionScript, which swfkit does not run. A module `mods/<movie>/surprises.ts` describes them (`Surprises` in `mods/surprise.ts`), and `mods/<movie>/index.ts` exports it as `surprises` (`SURPRISES` in `mods/index.ts` lists them).

- `list`: the surprises in the order of the movie, each with a title and the ticks on which a click counts.
- `targets(doc, root)`: the places that take a click on a tick, found in its display list. `hit` is the click area. `mark` is the place of the highlight, when it is not the click area. `sound` is a sound character that the click plays.
- `mod(clicks)`: the edits that show what the clicks did. It is the last mod of the playback. `clicks` has the ticks of the clicks on each target. The edit of a tick is a function of the tick and of `clicks`: a seek to a tick before a click shows the movie before that click. When `clicks` changes, call `refresh` of the `ModPlayer`.
- `clip(doc, id, from)` plays a sprite by itself from frame `from`: use it for a clip that waits for a click on its first frame.

The player has a Surprises menu when the open movie has surprises. It shows how many are found, and a choice goes to the start of a surprise. Highlight them draws a dashed line round the places of the surprises and puts marks on the seek bar. Reset takes the clicks back. A rendered video shows what the clicks did, but it does not have the sounds of the clicks.

A click sound is the file `sounds/<id>.mp3` of the movie folder. `bun tools/pages/sounds.ts <file.swf> <movie folder> <sound id>` writes it. Then pack the folder again.

### The surprises of iosys_d4_hinacle

The note at the start of the movie says that it has hidden surprises. Its scripts count five:

| Time | Click | What it shows |
|---|---|---|
| 0:13 to 0:18 | the offering box | a coin falls (a sound), and a number over the box counts the coins |
| 0:43 to 0:47 | the picture (the moon) | a UFO comes out from behind the moon |
| 1:46 to 1:49 | the picture (the daisy of Marisa) | the daisy dances and hums |
| 2:01 to 2:10 | the picture (the hills) | Unzan rises behind the hills, and goes after 3 s |
| 2:37 to 2:49 | each daisy of the wreath | the daisy hums, and dances after the arrow passes at 2:49 |

The movie was a part of the game Mesopotamia 04. It sent messages to the game, and these show nothing in the movie: with all five found, the spell card "Next episode: Hina and the Mysterious Sign" at 3:14, and with the lyrics off at 3:02, the spell card "空桶" ("empty tub", a pun on karaoke). It also had places where the game could take good photos.

## The web player

- The Mods menu in the menu bar shows Original and the mods of the open movie. Original turns all mods off. A check box turns one mod on or off. The mods apply in the order of the menu.
- The player keeps the choice for each movie.
- `&mods=english,wide` in the URL turns on these mods. `&mods=` turns them all off.

## Check a mod

`site/sheet.html` draws a contact sheet with the GPU renderer: `sheet.html?m=<movie>&mods=<id,id>&ticks=0..3797/60&w=320`. `ticks` is a list (`10,20,30`) or a range with a step. Look at every shot of the movie with the mods on.

A contact sheet misses what lasts one tick. `tools/wide/check.ts` looks at every tick of a `wide` mod:

```sh
bun tools/wide/check.ts iosys_d3_necromancer --sheets
bun tools/wide/check.ts iosys_d3_necromancer --ticks 2540..2600 --rules pop,empty
```

It draws the movie with and without the mods in a headless Chrome (no GPU needed; set `CHROME` to its path when it is not on the PATH), compares the sides with the old picture, and lists places to look at, with the objects that came, went or end there. `--sheets` writes a picture of each place: the ticks before, at and after it, the movie above and the mod below. `--cached` uses the frames of the last run again. The movie must be in `site/public/movies/`. All output is in `out/wide/<movie>/`. A movie of 100 s takes about 3 minutes on 4 cores and 1 GB of disk.

| Rule | What it finds | The usual cause |
|---|---|---|
| `pop` | the side changes and the picture beside it does not | an object starts or ends just outside the 4:3 stage, inside the wide picture: start it further out |
| `flash` | the side is another picture for one tick | a loop that starts again inside the wide picture |
| `empty` | the art ends in a straight cut, with black or the stage colour beyond | a background that ends near the stage: make it longer |
| `seam` | a long straight edge in the side or at the edge of the old picture | the same, or two parts that do not meet |
| `line` | the outermost row or column of pixels has another colour for 3 ticks or more | a background that starts a quarter of a pixel inside the box, or stops 2 px before its edge |
| `still` | the picture moves and the side does not | a ground that was scaled to the box and lost its zoom |
| `changed` | the mod changes the old picture itself | an edit that hits more than the sides |

These are places to look at, not errors: a door post is a seam, and a figure that runs out of the picture is a pop. Look at the sheets.

## The 16:9 mod of lroom_overdrive

`wide` shows the whole stage height and widens the 4:3 stage to 16:9 (640 x 360 px). The comments of `mods/lroom_overdrive/wide.ts` say how each background, row and figure reaches the sides.

- `mods/lroom_overdrive/art.ts` has the art that the sides of the stage hid and that the movie does not have: the shoulder and the long hair of the two players in their close-ups, the ends of their hair behind them, the hair down the back of the girl at 76 s, the end of the bat and the bushes at 38 s, more folds of the curtain and more floor in the room of the doctor, longer lines of the burst. `replace` puts these shapes in place of those of the movie, so the other rules still find them by their id.
- Rows of icons and Tewis and the strips of words get copies at the distance of the row. The mod finds them by their place op, because the `english` and `hq` mods give some of them other characters.
- Objects that fly in start further out, so that they do not appear in the middle of the wider picture, and the hopping girl falls on until she is out of it.

## The mods of chirumiru

- `english`: English texts in place of all Japanese static texts: the lyric line, the speech bubbles, the credits, the game screens, the end card. An English text gets the place, motion, colour transform, filters and frames of the Japanese text. The `Type` constants in `english.ts` give each kind of Japanese letters its English letters. The lines that show glyph by glyph show the English line letter by letter at the same rate. Where the glyphs shake (the shout at 80 s), the English text shakes with them (`rest` in `REVEALS`).
- `clean`: no lyric line.
- `wide`: 16:9. The mod extends the picture. It does not crop or zoom. The movie draws its picture in a 16:9 band (y 48..336 px) between two black bars. The mod removes the bars and the black frame round the stage, and shows more of the movie round the band. Each shot has its own box (`FRAMES` in `wide.ts`), and each box holds the whole band. The box never moves inside a shot: it changes only where the movie cuts, so the only camera is that of the movie. Where the movie has art under the band, the box is the whole stage height (683 x 384 px), so the band is in the middle. Where the figures end in a straight cut just under the band, the box is the stage from its top to 338 px. Where the art stops at the band, the bottom of the band is the bottom of the picture, and all of the extra room is above it. Where a figure is higher than the stage (a ribbon, a hat, a raised card), the box goes up past the top of the stage, so the figure is whole. It goes up no more than the figure needs, and down to the end of the art, so the figure does not sit low behind the lyric line. Where whole figures and cut ones share a shot (the chorus, the night), the box is the whole stage height, so the whole figures stay in the middle as in the movie, and the cut figures go down until their cut is under the picture (`LOWERED`).
  - An English lyric line of two lines is one line (`oneLine` in `mods/sub.ts`): the wide picture has the room.
  - The big words of the shout at 80 s grow and move to the middle of the white space beside Cirno, in both languages.
  - Plain boxes and gradients that reach the edges of the band stretch to the edges of the picture. Art keeps its form: a list names how each detailed shape grows (evenly: word walls, painted backgrounds, pictures; about the centre: rays and stripes; at its outer edges only: frames, the room, the TV). There are no blurred copies.
  - A shape inside a sprite that the `english` mod composes (a picture with patches and English labels) grows with the whole sprite, so the labels stay on the picture.
  - Patterns repeat at their own period: each row of the 9s gets copies one row length to each side, and more rows above the band.
  - Speech bubbles keep their form, so the text stays in the middle of the bubble.
  - Scenery behind figures (the lake, the night with the moon, the violet glow) keeps its height on the picture: the horizon and the moon stay where the figures need them, and the sky goes on above.
  - Upright stripes keep their width and go on at the sides.
  - Art that the bars or the stage edges hid, and that the movie does not have, is added in `mods/chirumiru/art.ts` and in the edits of `wide.ts`: the right half of Reimu (58 s), the ribbon of Cirno in her close up (80 s), her fists (92 and 93 s), a wing, a forearm. Reimu is drawn by hand (`draw`: a path from drawing commands) round the face of Marisa beside her, whose jaw is the same. The other parts come from the art of the movie: a ribbon or a fist of another shape, a line that goes on.
  - The lyric line moves up into the bottom of the picture, with the edges of `sub.ts`. Two lines move up more than one. In shots with text at the bottom of the picture (dialogue, a numbered list), it goes to the top. A line never changes its place while it shows. The note "This work is fiction" goes to the lower left corner.
  - The end card uses the whole stage. There the mod shows the stage height, widened to 16:9.
  - What starts just outside the band and comes in (the brain of Cirno, the curtain) starts further out, at the edge of the wide picture (`ENTRIES`). It stops at the tick and the place of the movie.

## The mods of iosys_toho9_sansuukyoushitsu

- `clean`: no lyric line. The movie has a switch for the line at its top right, which its scripts work. The mod shows what the switch shows: the line goes and the switch says "Lyric off". With `wide`, the captions stay where the movie has them.
- `wide`: 16:9. The mod removes the two bars and shows the whole picture (y 23..336 px) and 38 px more on each side.
  - A background that ends near the edge of the stage stretches a little. The garden, the forest behind Suwako and the wall with the octagonal window keep their form (`sides.ts`): the garden already fills the picture, the forest goes on with the long forest of the first shot, and the wall gets more panel and rail.
  - The movie drops some objects at the edge of its stage while they still move: Marisa on the title, the bus, the passengers, Eirin, Cirno. `TRAVELS` in `sides.ts` lists them. They go on at their speed to the edge of the 16:9 box.
  - The lyric line moves up into the bottom of the picture, and in the chorus over the band of "◎バカ". Captions at the bottom of the picture move up over it (`CAPTIONS` in `wide.ts`).

## The mods of lroom_marisa_stole

- `clean`: no lyric lines. The line under the picture and the captions over the shot of the straw doll go. Words that are part of the picture stay (the count, the speech bubbles, the big words). It applies before `english`, because it finds the captions by the characters of the movie. With `wide`, the big words at 84 s keep their size, as there is no line to make room for.

## The mods of iosys_d4_hinacle

- `english`: English shapes in place of the shapes of the lyric line, the credits, the small line of the logo and the signs. The credits have two drawings of each text, as in the movie, so their letters shake a little. The pen font has no "∞": the mod takes the one that the movie draws.
- `hq`: the movie has two pieces of flat art as bitmaps: the zodiac behind Hina and the arrows that fly by. The mod draws them as vectors at the same place and size (`zodiac.ts`, `hq.ts`). The measures come from fits against the pixels of the bitmaps.
- `clean`: no lyric line. The clip with the line and its bar goes. The credits and the signs stay.
- `smooth`: no texture of paper. The texture is a bitmap over the whole picture, in the blend mode darken.
- `wide`: 16:9. The movie shows a 4:3 picture in a grey frame line on white margins. The mod removes the frame line and the mask, and shows the height of the picture (683 x 384 px): the whole picture and 85 px more on each side. In the shots with the wreath of daisies (157..182 s), which lies on the margins, it shows the whole stage height (853 x 480 px). The box changes only where the movie cuts.
  - `ART` in `wide.ts` says how each background goes on, with the tools of `land.ts`: a ground gets longer (`spread`), hills and woods go on as in a mirror (`mirror`), a pattern repeats (`repeat`), a cut line goes on in its own direction (`onward`).
  - The wreath has 20 daisies on a wider oval, at the distance of the 16 of the movie. The zodiac has one more ring, the diamonds have one more column on each side, and the opening of the pink frames is wider. The nights with the moon have more stars at the sides (`NIGHTS`): copies of a star of the movie, which twinkle and move with it.
  - `STRIDES` lists what leaves or enters through the side of the picture. It goes a longer way, to the side of the box.
  - The lyric line stays on its bar. The bar is as much wider as the picture.
  - The box starts a quarter of a pixel lower than the corner of the frame line, where the backgrounds start. Higher, the white stage shows as a light line at the top.

## The mods of iosys_d3_necromancer

- `clean`: no lyric line. It applies before `english`, because it finds the lines by the characters of the movie. The "Replay" button is at the same depth and stays.
- `english`: all texts of the movie are shapes. The credits use a thin mincho (`thin.ts`: Shippori Mincho Regular, SIL OFL 1.1, `mods/fonts/OFL-ShipporiMincho.txt`). The title keeps its pun: "Nekoromancer" has the cat ("neko"), as ネコロマンサー does. The movie cuts the characters of its notes and of the logo out of their paper, so the mod fills the holes first. The words that are Latin letters in the movie (STEP, COKKING, Flash, Replay) stay.
- `wide`: 16:9. The mod removes the bars and shows the whole height of the stage (683 x 384 px) in all shots. The box never moves.
  - Plain grounds go on in their own colours (`GROUNDS`). Art with a straight cut goes on past the cut (`CUTS`). Rows of grass, earth and flames get a copy at each side (`ROWS`).
  - The tables name the shapes by their character id. Two shapes that change places on each tick need the same rule.
  - The cooking signs slide one picture width, not one stage width.
  - `parts.ts` has the parts that no general rule gives: the next window of the room of Satori, the seats of the cinema, the bush, the hair and the dress of the sunset, the stocking.
  - The movie draws the room of Satori half clear. There, parts must not overlap.
  - The lyric line keeps its place, which is now in the bottom of the picture.
  - What comes in from a side starts at the side of the wide picture (`ENTRIES`), and the camera that moves back into the room of Satori starts closer (`ZOOM`). Both stop at the tick and the place of the movie.
  - The corridor that rushes by at the end is longer at both ends (`corridor` in `parts.ts`), because its loop starts again inside the wide picture.

## The mods of iosys_toho11_kyuukyokuyakinikurestaurant

- `english`: the movie draws all texts as shapes. The mod puts an English shape in place of each of them with `replace`, so the objects keep their id, place and motion. `labels.ts` has the tools: `erase` takes the glyphs and their holes out of a label, `seal` sets the seal of the restaurant (aprons, curtain, framed sign), `bottles` finds the three columns of a bottle label and their turn. The album cover on the end card is a bitmap and stays as it is.
- `clean`: no lyric line, and the switch at the top right says "Lyric off". The button "Re" of the end card has the depth of the line and stays.
- `wide`: 16:9. The mod removes the two bars and shows the whole picture (y 23..336 px) and 38 px more on each side.
  - Backgrounds that end near the edge of the stage are longer (`sides.ts`). The art inside does not change: only the points at the ends move out, along the lines that they end (`goOn`). Tiles repeat at their period. The cloth with the waves stretches.
  - Objects that the movie drops at the edge of its stage go on to the edge of the 16:9 box (`TRAVELS`): the doors at the start, the arm of Orin, a piece of meat, Keine, Ran.
  - The straight ends of the fists of Suwako and Kanako were outside the stage. The mod makes them round.
  - The lyric line moves up into the bottom of the picture, and the credits at the start make room for it. In the shot with the order of the court (ticks 2958..3004), the paper fills the picture. There the box is a little larger, down to y 362 px, and the line stays under the paper.

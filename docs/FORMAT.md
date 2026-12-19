# The movie document

`swfkit/format` reads a SWF file as data into a movie document (`SwfDoc` of `swfkit/format/doc`). No ActionScript runs.

## Safety

A SWF file is untrusted input.

- No ActionScript runs. swfkit does not run AS1, AS2 or AS3 code.
- The parser checks every read against the end of its data. A bad file gives a `SwfError`. The uncompressed size has a limit (256 MB), and so has the tag count.
- A broken definition (one shape, one bitmap) becomes a warning. The other definitions still load.
- `decodeJpeg` decodes the JPEG bitmaps as Flash Player decodes them. A JPEG that is not baseline or extended sequential (a progressive JPEG) gives a `SwfError`.
- LZMA files (`ZWS`) are not read yet.

## The characters

- `shape`: fill and line styles, and paths. A fill path is a set of closed contours (`0 x y` move, `1 x y` line, `2 cx cy x y` curve, in twips). The parser joins the edges of each fill style into contours with one winding.
- `morph`: the start and end paths have the same commands. The place ratio blends them. An edge that is straight in both the start and the end shape stays straight (`1`): Flash Player draws it as a straight edge, and its edge builder never cuts such an edge in half. A colour of a morph at the 16-bit place ratio R is (a * (65536 - R) + b * R + 32768) >> 16 for each byte. This rule is measured on iosys_toho5_usatei (a black fade: tick 3150 went from a mean of 0.74 levels to 0.06), not derived from Flash Player behaviour. In that fade, ratio 37137 gives alpha 144 (144.4997) and ratio 15292 gives 60 (59.502): a divisor of 65535 or a rounding down fails one of them.
  - The points of a morph blend in whole samples, not in twips. Flash Player takes each point of the start and of the end edge through the matrix to whole samples. A straight edge gets the control point (p0 + p2) >> 1 in samples. Then each blended value is p + (((q - p) * R + 0x8000) >> 16). An edge is straight only when it is straight in both shapes. The importer writes a straight edge that pairs with a curve as a curve with its control exactly in the middle: the renderers take such a control as the middle in samples (`midControl` of `src/scan.ts`). Their fills (`scanFill`) and lines (the stroker) follow this rule.
  - iosys_d1_udongein ticks 820-860 (rotated bars) went from 0.05-0.12 levels to 0.003, ticks 3330-3550 from about 0.035 to 0.007. iosys_d3_nekomiko tick 1620 went from 0.097 to 0.001. iosys_toho5_usatei tick 2190 went from 0.063 to 0.022. iosys_d4_hinacle ticks 4560-4630 went from up to 0.070 to 0.003.
  - The importer joins the edges of a fill into contours by their start points. Where two joined edges do not meet in the end shape, the path has a move in both the start and the end path: Flash Player draws each edge by itself, so the blended shape has a gap there and no edge across it. The scanner of fills (`scanFill`) also takes each edge by itself, so both renderers keep the gap. Before, the next edge started at the end of the one before: the arrows of iosys_d1_udongein ticks 3330-3540 had a row of wrong px (0.18 levels to 0.05).
- `font`, `text`: glyph outlines and glyph runs. A text with CSMTextSettings (advanced anti-aliasing) keeps its settings, and a font keeps the table hint of its DefineFontAlignZones. `edittext`: the text field with its initial text.
- `sprite`: a timeline. `button`: the up state is drawn. Its clips play as the children of a sprite do, from the tick the button appears.
- `bitmap`: the size, `opaque` (no px with alpha below 255) and `file`, the name of a straight-alpha PNG file that the importer writes. `half` names the half-size decode of a JPEG (see "JPEG" in RENDERING.md).
- `video`: the size, the frame count and `file`, the name of a video file that the importer writes. A placed video shows the frame that its place ratio names.

The parser reads character 0 under a free id: the id 0 is the root of the player.

## Frame scripts

The parser reads AS3 bytecode (DoABC) and AS1/AS2 actions (DoAction) as data. It finds the timeline calls: `stop`, `play`, `gotoAndPlay`, `gotoAndStop`, `nextFrame` and `prevFrame`, on the clip or on a named child, with constant arguments. The player does these calls. A script that does more is `opaque`: its other instructions do not run, and `code` lists them. An agent can read them to decide what the frame needs.

Two more patterns of AS1/AS2 are read as data:

- A choice by chance: `if (random(n) == k) { calls } else { calls }` (a star that sparkles now and then). The player makes the choice with a hash of the tick, so a time of the video always shows the same picture. Flash Player gives other numbers on each run, so these objects differ from the frames of `pve swf oracle`.
- A clip whose load event (`onClipEvent(load)`) sets `this._visible`: the clip is placed with that value. A panel that shows only while the mouse is over it stays hidden, as in Flash Player without a mouse.
- A frame script of a clip that sets `this._visible = true` or `false` where it runs each time: the player sets the clip so when the frame script runs. A clip that only holds code (a controller, a marker) hides itself this way. The statement is not read after a loop, a `with` or a `return`.
- A function that a frame script defines does not run with the frame. The reader does not take the calls in its body, and the script is `opaque`.
- A test on a variable that only the code of a mouse or key event writes (a button action, a mouse or key event of a clip, a function stored as `onRelease` or a handler like it): the movie plays alone, so the variable is undefined. The reader takes the case that then runs: `if (flag == true) { nextFrame(); } else { stop(); }` is `stop()`.
- An `if` with any other test: the reader takes the calls of neither case, and the script is `opaque`.

The root does not run its own scripts: the video moves the root one frame per frame.

### Motion tweens

Flash CS4 and later write a 3D motion tween as code: the constructor of the timeline class builds an `fl.motion` `MotionBase` from arrays of literal values, one value per frame (x, y, z, scale, skew, rotation about x, y and z, colour, filters), and gives it to an `AnimatorFactory3D` with the instance name of the target and its start frame. `pve swf` reads these constants statically into `motions` of the movie record (by the character id of the timeline). It reads the perspective projection that a script sets on the root (`projection`: field of view and centre) the same way. Nothing runs.

The player follows the `fl.motion` classes that Flash compiles into the movie: on frame `start + t` of the timeline, the target shows tween frame `t`. After the last frame, a target that the timeline still shows keeps the last frame. The tween starts from the matrix that placed the target: the timeline moves of a target under a tween do not apply. The transform is the one of `Animator3D`: initial position plus the offset, the rotations about z, y and x, then scale and skew about the transformation point. The root projection maps it to the plane of the parent. The default projection is the one of Flash Player: a field of view of 55 degrees over the stage width, centred on the stage.


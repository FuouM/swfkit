# Test charts

The test charts measure the renderers against Flash Player. Each chart is a small SWF that asks one question about one rule, for example where an edge puts its coverage, or how a colour transform rounds.

Use a chart in three steps:

1. Write the SWF: `bun tools/charts/<name>.ts`. The SWF goes to `out/charts/` under the swfkit root. Give `--out <dir>` to write it to a different folder.
2. Capture the frames of the SWF in Flash Player with an oracle (see `src/node/oracle.ts`).
3. Draw the same frames with the swfkit renderers and compare them with the Flash Player frames, px by px.

Some generators also write a JSON file next to the SWF. It tells what each frame, row or cell holds, so that a compare script can find each case.

`swfw.ts` is a small SWF writer for the charts: shapes (DefineShape4), bitmaps, JPEGs, sprites, filters, blend modes and colour transforms. All units are twips (20 to a px). `out.ts` holds the output folder.

## Charts

| File | SWF | What the chart measures |
| --- | --- | --- |
| `charts.ts` | `chart.swf` | The rasteriser: edges of squares, triangles and discs at sub-px offsets, and lines with caps, joins and pixel hinting. |
| `acharts.ts` | `achart.swf` | Edges of fills with alpha, and fills with alpha that share an edge. |
| `acharts2.ts` | `achart2.swf` | Edges of shapes under an alpha colour transform. |
| `bancharts.ts` | `banchart.swf` | One shape of a movie alone (default: the banner shape 263 of iosys_cirnoeng), opaque and under alpha. Needs the SWF of the movie: `bun tools/charts/bancharts.ts <swf> [shape id]`. |
| `bcharts.ts` | `bchart.swf` | Bitmap fills: where a fill samples its bitmap, smooth and not smooth, repeated and clipped, at many matrices. |
| `b2charts.ts` | `b2chart.swf` | Mirrored and downscaled smooth bitmap fills. |
| `bmcharts.ts` | `bmchart.swf` | Blend modes over an opaque background: opaque source, source with alpha, and source under an alpha colour transform. |
| `ccharts.ts` | `cchart.swf` | The bitmap that Flash Player keeps of an object with filters or cacheAsBitmap while the object moves. |
| `fcharts.ts` | `fchart.swf` | Blur, glow and drop shadow filters: the kernel, the strength and the offset. |
| `gcharts.ts` | `gchart.swf` | Linear, radial and focal gradients, with the spread modes. |
| `jcharts.ts` | `jchart.swf` | The JPEG decoder at 4:2:0, 4:2:2 and 4:4:4 chroma. Needs ffmpeg on the PATH to write the JPEGs. |
| `jphoto.ts` | `jphoto.swf` | One JPEG bitmap tag of a SWF, drawn 1:1: `bun tools/charts/jphoto.ts <swf> <id>`. It also writes `jphoto.jpg` for the next two charts. |
| `jphoto2.ts` | `jphoto2.swf` | The JPEG of `jphoto.ts` in smooth fills that are turned and scaled down. |
| `jphoto3.ts` | `jphoto3.swf` | The JPEG of `jphoto.ts` at scale 1/2, 1/4 and 1/8: the half-size bitmaps of Flash Player. |
| `lcharts.ts` | `lchart.swf` | Solid colours with alpha, with and without blend mode layer. |
| `rcharts.ts` | `rchart.swf` | The run length of a bitmap span under a colour transform, over stripes of 1 to 21 px. |
| `rcharts2.ts` | `rchart2.swf` | Which edges end a run: edges at parts of a px, slanted edges, lines, fills with alpha 0, opaque covers. |
| `rcharts3.ts` | `rchart3.swf` | More run rules: stripes with alpha 1 and alpha 0 above and below the bitmap, a cover with alpha 128. |
| `xcharts.ts` | `xchart.swf` | Colour transforms on bitmap fills, opaque and with alpha, over black and white. |

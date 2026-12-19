// The public names of swfkit/format: read a SWF file, make its movie document, decode its bitmaps and video.
// The model types of the document come from swfkit/format/doc (that module has no Node imports).
export { Reader, SwfError } from './reader.ts';
export { DEFAULT_LIMITS, readSwf, readTags, type Limits } from './file.ts';
export { TAG, tagName, type Tag } from './tags.ts';
export { readMovie, movieDoc, type Movie } from './movie.ts';
export { decodeJpeg } from './jpeg.ts';
export { jpegHalf, unpremultiply, type Bitmap } from './bitmap.ts';
export { toFlv, VIDEO_CODEC } from './video.ts';
export { readPlace, type SoundFormat } from './timeline.ts';
export { readActions, scriptNames } from './as2.ts';
export { readMotions } from './motion.ts';
export type { Ins } from './abc.ts';
export {
  bitmapFile, halfFile, playRange, SOUND_FILE, STREAM_FILE, videoFile,
  type PlayRange, type ScriptAction, type Shape, type SwfDoc,
} from './doc.ts';
export { ORACLE_FILE, oracleDir, type OracleFrame, type SwfOracle } from './oracle.ts';

// The player transport, copied from pve (app/src/ui/fs-controls.ts): the seek bar (SoulWindow seekBar over the movie in
// deciseconds, section starts as marks), the transport button icons and the time text. The look is controls.css on
// SoulWindow primitives.
import { seekBar } from 'soulwindow/vanilla';
const svg = (path: string, size = 12, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="currentColor" ${extra}>${path}</svg>`;

export const ICON = {
  start: svg('<path d="M4 4h2v8H4V4zm7.5 4L7 4.5v7l4.5-3.5z"/>'),
  prev: svg('<path d="M10.5 4L6 8l4.5 4V4z"/>'),
  next: svg('<path d="M5.5 4L10 8l-4.5 4V4z"/>'),
  frameBack: svg('<path d="M4 4h1.5v8H4V4zm7 0L6.5 8l4.5 4V4z"/>'),
  frameFwd: svg('<path d="M10.5 4H12v8h-1.5V4zM5 4l4.5 4L5 12V4z"/>'),
  play: svg('<path d="M5 3.5v9l7-4.5-7-4.5z"/>', 14),
  pause: svg('<path d="M4 3.5h3v9H4v-9zm5 0h3v9H9v-9z"/>', 14),
  loop: svg('<path d="M11 1v2A5 5 0 0 0 6 8h2a3 3 0 0 1 3-3V7l4-3-4-3zm-6 8a3 3 0 0 1-3 3V10L1 13l4 3v-2a5 5 0 0 0 5-5H8z"/>'),
  vol: svg('<path d="M2 6v4h3l4 3V3L5 6H2z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" stroke-width="1.2"/>'),
  mute: svg('<path d="M2 6v4h3l4 3V3L5 6H2z"/><path d="M11 6l4 4m0-4l-4 4" fill="none" stroke="currentColor" stroke-width="1.2"/>'),
  fsOn: svg('<path d="M1.5 1a.5.5 0 0 0-.5.5v4a.5.5 0 0 0 1 0V2h3.5a.5.5 0 0 0 0-1h-4zm13 0h-4a.5.5 0 0 0 0 1H14v3.5a.5.5 0 0 0 1 0v-4a.5.5 0 0 0-.5-.5zm-13 14a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 0-1H2v-3.5a.5.5 0 0 0-1 0v4zm13.5 0v-4a.5.5 0 0 0-1 0V14h-3.5a.5.5 0 0 0 0 1h4a.5.5 0 0 0 .5-.5z"/>'),
  fsOff: svg('<path d="M5.5 0a.5.5 0 0 1 .5.5v4A1.5 1.5 0 0 1 4.5 6h-4a.5.5 0 0 1 0-1h4a.5.5 0 0 0 .5-.5v-4a.5.5 0 0 1 .5-.5zm5 0a.5.5 0 0 1 .5.5v4a.5.5 0 0 0 .5.5h4a.5.5 0 0 1 0 1h-4A1.5 1.5 0 0 1 10 4.5v-4a.5.5 0 0 1 .5-.5zM0 10.5a.5.5 0 0 1 .5-.5h4A1.5 1.5 0 0 1 6 11.5v4a.5.5 0 0 1-1 0v-4a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 1-.5-.5zm10 1a1.5 1.5 0 0 1 1.5-1.5h4a.5.5 0 0 1 0 1h-4a.5.5 0 0 0-.5.5v4a.5.5 0 0 1-1 0v-4z"/>'),
};

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Seek bar positions per second: the bar works on integer positions, a tenth of a second is fine enough for a song. */
export const SEEK_RES = 10;

/** The section that holds time `t` (the last that starts at or before it). */
export function sectionAt<S extends { start: number }>(sections: readonly S[], t: number): S | undefined {
  let found: S | undefined;
  for (const s of sections) if (s.start <= t) found = s;
  return found;
}

export interface TimeSeek {
  /** The bar, to put on the page. */
  readonly el: HTMLElement;
  /** The song: its length in seconds and its sections (each start after the first is a mark; the tip names the section). */
  setSong(duration: number, sections: readonly { name: string; start: number }[]): void;
  /** Moves the fill to time `t` (seconds). */
  setTime(t: number): void;
}

/** A seek bar over a song in seconds (positions: deciseconds, SEEK_RES). After a drag the bar gives the keyboard focus back,
 *  so the arrows keep the page's own steps. */
export function timeSeek(o: { id: string; onSeek: (t: number) => void; onScrubStart: () => void; onScrubEnd: () => void }): TimeSeek {
  let sections: readonly { name: string; start: number }[] = [];
  let shown = -1;
  const tip = (v: number) => {
    const t = v / SEEK_RES;
    const s = sectionAt(sections, t);
    return s ? `${fmtTime(t)}  ${s.name}` : fmtTime(t);
  };
  const el = seekBar({
    max: 0,
    class: 'pl-seek',
    ariaLabel: 'Seek',
    format: tip,
    onInput: (v) => {
      shown = v; // the bar has moved itself
      o.onSeek(v / SEEK_RES);
    },
    onScrubStart: o.onScrubStart,
    onScrubEnd: () => {
      el.blur();
      o.onScrubEnd();
    },
  });
  el.id = o.id;
  return {
    el,
    setSong(duration, list) {
      sections = list;
      shown = -1;
      el.setMax(Math.max(0, Math.floor(duration * SEEK_RES)));
      el.setMarks(list.slice(1).map((s) => ({ value: Math.round(s.start * SEEK_RES), title: s.name })));
    },
    setTime(t) {
      // the epsilon keeps v/SEEK_RES (a seek from the bar) on its own position
      const v = Math.floor(t * SEEK_RES + 1e-6);
      if (v === shown) return;
      shown = v;
      el.set(v);
    },
  };
}

// The surprises of a movie in the player (mods/surprise.ts): an SVG over the picture with the places that take a click on the shown
// tick, and the "Surprises" menu of the menu bar with the highlight, the surprises (a choice goes to its first tick) and how many are
// found. The SVG has the shown box in twips as its view box and fits as the canvas does, so its shapes lie on the picture.
// Its shapes take only their own clicks: a click beside them plays or pauses as before.
import { formatTime } from 'soulwindow/runtime';
import { barMenu } from 'soulwindow/vanilla';
import type { Box } from '../../src/mod';
import type { Area, Surprises, Target } from '../../mods/surprise';

const NS = 'http://www.w3.org/2000/svg';

export interface SurprisesUi {
  /** Shows the surprises of the open movie (null: it has none) and which are found. `clicks`: there are clicks to forget. */
  set(list: Surprises['list'] | null, fps: number, found: ReadonlySet<string>, clicks: boolean): void;
  /** Shows the targets of a tick in the shown box `box` (twips). */
  show(targets: readonly Target[], box: Box): void;
  readonly highlight: boolean;
}

export interface SurprisesUiOptions {
  /** The picture area and the menu bar. */
  view: HTMLElement;
  bar: HTMLElement;
  highlight: boolean;
  onHighlight(on: boolean): void;
  onClick(target: Target): void;
  /** Goes to a tick. */
  onSeek(tick: number): void;
  /** Takes all clicks back. */
  onForget(): void;
}

/** An SVG shape for the box or the oval of `a`. */
function shapeOf(a: Area, cls: string): SVGElement {
  const e = document.createElementNS(NS, a.oval ? 'ellipse' : 'rect'), b = a.box, w = b.xmax - b.xmin, h = b.ymax - b.ymin;
  const at = a.oval ? { cx: b.xmin + w / 2, cy: b.ymin + h / 2, rx: w / 2, ry: h / 2 } : { x: b.xmin, y: b.ymin, width: w, height: h };
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v));
  e.setAttribute('class', cls);
  return e;
}
const place = (e: SVGElement, { matrix: m }: Area) => e.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx} ${m.ty})`);

export function mountSurprises(o: SurprisesUiOptions): SurprisesUi {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'swf-surprises');
  o.view.append(svg);
  // the highlights lie over all click areas and take no click
  const hits = svg.appendChild(document.createElementNS(NS, 'g')), marks = svg.appendChild(document.createElementNS(NS, 'g'));

  let highlight = o.highlight;
  let list: Surprises['list'] = [], fps = 30, found: ReadonlySet<string> = new Set(), clicks = false;
  /** The shown targets by key, with their shapes. */
  const shown = new Map<string, { target: Target; hit: SVGElement; mark: SVGElement }>();
  let boxText = '';

  const menu = barMenu({
    label: 'Surprises',
    keepOpen: true,
    title: 'Hidden parts of the movie that a click shows',
    items: () => [
      { label: 'Highlight them', checked: highlight, action: () => { highlight = !highlight; render(); o.onHighlight(highlight); } },
      'separator',
      // the names stay secret until they are found or highlighted
      ...list.map((s) => ({
        label: `${formatTime(s.from / fps)}  ${highlight || found.has(s.id) ? s.title : '???'}`,
        checked: found.has(s.id),
        action: () => o.onSeek(s.from),
      })),
      'separator',
      { label: 'Reset', disabled: !clicks, action: o.onForget },
    ],
  });
  o.bar.append(menu);

  function render() {
    menu.hidden = !list.length;
    menu.button.textContent = `Surprises ${found.size}/${list.length}`;
    menu.button.classList.toggle('daw-on', highlight);
    svg.classList.toggle('is-lit', highlight);
    menu.refresh();
  }
  render();

  return {
    get highlight() { return highlight; },
    set(next, rate, ids, some) {
      list = next ?? [];
      fps = rate;
      found = ids;
      clicks = some;
      render();
    },
    show(targets, box) {
      if (!targets.length && !shown.size) return;
      const text = `${box.x} ${box.y} ${box.width} ${box.height}`;
      if (text !== boxText) svg.setAttribute('viewBox', boxText = text);
      const keys = new Set(targets.map((t) => t.key));
      for (const [key, s] of shown) {
        if (keys.has(key)) continue;
        s.hit.remove();
        s.mark.remove();
        shown.delete(key);
      }
      for (const target of targets) {
        let s = shown.get(target.key);
        if (!s) {
          const made = { target, hit: shapeOf(target.hit, 'swf-hit'), mark: shapeOf(target.mark ?? target.hit, 'swf-mark') };
          made.hit.addEventListener('click', () => o.onClick(made.target));
          hits.append(made.hit);
          marks.append(made.mark);
          shown.set(target.key, s = made);
        }
        s.target = target;
        place(s.hit, target.hit);
        place(s.mark, target.mark ?? target.hit);
      }
    },
  };
}

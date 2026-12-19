// "Theme" drop-down of the menu bar (SoulWindow pro `.daw-menu`), copied from pve (app/src/ui/theme-menu.ts). It also
// holds the layout choice of SoulWindow: Auto follows the screen.
import type { LayoutPref } from 'soulwindow/runtime';
import { sw } from './soulwindow';

const LAYOUTS: { pref: LayoutPref; label: string }[] = [
  { pref: 'auto', label: 'Layout: Auto' },
  { pref: 'desktop', label: 'Layout: Desktop' },
  { pref: 'mobile', label: 'Layout: Mobile' },
];

/** Builds the menu and puts it into `host` (a `.daw-menubar` or a group in it). */
export function mountThemeMenu(host: HTMLElement): void {
  const menu = document.createElement('div');
  menu.className = 'daw-menu';
  const btn = document.createElement('button');
  btn.className = 'daw-menu-btn';
  btn.textContent = 'Theme';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  const pop = document.createElement('div');
  pop.className = 'daw-menu-pop sw-hidden';
  pop.setAttribute('role', 'menu');
  menu.append(btn, pop);
  host.append(menu);

  const radio = (text: string, on: () => boolean, pick: () => void) => {
    const item = document.createElement('button');
    item.className = 'daw-menu-item';
    item.setAttribute('role', 'menuitemradio');
    const check = document.createElement('span');
    check.className = 'daw-menu-check';
    const label = document.createElement('span');
    label.textContent = text;
    item.append(check, label, document.createElement('span'));
    item.addEventListener('click', () => {
      pick();
      close();
    });
    pop.append(item);
    return { item, check, on };
  };

  // "System" follows the OS theme until the user picks one
  const items = [
    radio('System', () => sw.themePref() === 'system', () => sw.setTheme('system')),
    ...Object.entries(sw.themes).map(([id, def]) => radio(def.label, () => sw.themePref() === id, () => sw.setTheme(id))),
  ];
  const sep = document.createElement('div');
  sep.className = 'daw-menu-sep';
  sep.setAttribute('role', 'separator');
  pop.append(sep);
  for (const { pref, label } of LAYOUTS) items.push(radio(label, () => sw.layoutPref() === pref, () => sw.setLayout(pref)));

  const sync = () => {
    for (const { item, check, on } of items) {
      const v = on();
      item.setAttribute('aria-checked', String(v));
      check.textContent = v ? '✓' : '';
    }
  };
  const open = () => {
    sync();
    pop.classList.remove('sw-hidden');
    btn.classList.add('daw-menu-btn--open');
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
  };
  const close = () => {
    pop.classList.add('sw-hidden');
    btn.classList.remove('daw-menu-btn--open');
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const onOutside = (ev: PointerEvent) => {
    if (!(ev.target instanceof Node && menu.contains(ev.target))) close();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    close();
    btn.focus();
  };
  btn.addEventListener('click', () => (pop.classList.contains('sw-hidden') ? open() : close()));
  sw.subscribe(sync);
}

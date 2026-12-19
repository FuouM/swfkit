// "Mods" drop-down of the menu bar: Original (no mod) and a check box for each mod of the open movie (mods/index.ts).
// The checked mods apply in the order of the list.
import type { Mod } from '../../src/mod';

export interface ModsMenu {
  /** Shows the mods of the open movie and which of them are on. */
  set(mods: readonly Mod[], on: readonly string[]): void;
}

/** Builds the menu into `host`. `change` gets the ids of the checked mods, in the order of the list. */
export function mountModsMenu(host: HTMLElement, change: (on: string[]) => void): ModsMenu {
  const menu = document.createElement('div');
  menu.className = 'daw-menu';
  const btn = document.createElement('button');
  btn.className = 'daw-menu-btn';
  btn.type = 'button';
  btn.title = 'Mods of the movie: changes that the player applies while it plays';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  const pop = document.createElement('div');
  pop.className = 'daw-menu-pop sw-hidden';
  pop.setAttribute('role', 'menu');
  menu.append(btn, pop);
  host.append(menu);

  let mods: readonly Mod[] = [];
  let on = new Set<string>();

  const item = (label: string, role: string, checked: boolean, click: () => void) => {
    const b = document.createElement('button');
    b.className = 'daw-menu-item';
    b.type = 'button';
    b.setAttribute('role', role);
    b.setAttribute('aria-checked', String(checked));
    const check = document.createElement('span');
    check.className = 'daw-menu-check';
    check.textContent = checked ? '\u2713' : '';
    const text = document.createElement('span');
    text.textContent = label;
    b.append(check, text, document.createElement('span'));
    b.addEventListener('click', click);
    return b;
  };

  const render = () => {
    const names = mods.filter((m) => on.has(m.id)).map((m) => m.title);
    btn.textContent = names.length ? `Mods: ${names.join(' + ')}` : 'Mods';
    btn.classList.toggle('daw-on', names.length > 0);
    btn.disabled = !mods.length;
    btn.title = mods.length ? 'Mods of the movie: changes that the player applies while it plays' : 'This movie has no mods';
    pop.replaceChildren(
      item('Original', 'menuitemradio', !on.size, () => pick(new Set())),
      ...mods.map((m) => item(m.title, 'menuitemcheckbox', on.has(m.id), () => {
        const next = new Set(on);
        if (!next.delete(m.id)) next.add(m.id);
        pick(next);
      })),
    );
  };
  const pick = (next: Set<string>) => {
    on = next;
    render();
    change(mods.filter((m) => on.has(m.id)).map((m) => m.id));
  };

  const open = () => {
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
  };
  btn.addEventListener('click', () => (pop.classList.contains('sw-hidden') ? open() : close()));
  render();

  return {
    set(list, ids) {
      mods = list;
      on = new Set(ids.filter((id) => list.some((m) => m.id === id)));
      render();
    },
  };
}

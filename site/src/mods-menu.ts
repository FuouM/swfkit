// "Mods" drop-down of the menu bar: Original (no mod) and a check box for each mod of the open movie (mods/index.ts).
// The checked mods apply in the order of the list.
import { barMenu } from 'soulwindow/vanilla';
import type { Mod } from '../../src/mod';

export interface ModsMenu {
  /** Shows the mods of the open movie and which of them are on. */
  set(mods: readonly Mod[], on: readonly string[]): void;
}

/** Builds the menu into `host`. `change` gets the ids of the checked mods, in the order of the list. */
export function mountModsMenu(host: HTMLElement, change: (on: string[]) => void): ModsMenu {
  let mods: readonly Mod[] = [];
  let on = new Set<string>();
  const menu = barMenu({
    label: 'Mods',
    keepOpen: true,
    items: () => [
      { label: 'Original', radio: true, checked: !on.size, action: () => pick(new Set()) },
      ...mods.map((m) => ({
        label: m.title,
        checked: on.has(m.id),
        action: () => {
          const next = new Set(on);
          if (!next.delete(m.id)) next.add(m.id);
          pick(next);
        },
      })),
    ],
  });
  host.append(menu);

  const render = () => {
    const names = mods.filter((m) => on.has(m.id)).map((m) => m.title);
    const btn = menu.button;
    btn.textContent = names.length ? `Mods: ${names.join(' + ')}` : 'Mods';
    btn.classList.toggle('daw-on', names.length > 0);
    btn.disabled = !mods.length;
    btn.title = mods.length ? 'Mods of the movie: changes that the player applies while it plays' : 'This movie has no mods';
    menu.refresh();
  };
  const pick = (next: Set<string>) => {
    on = next;
    render();
    change(mods.filter((m) => on.has(m.id)).map((m) => m.id));
  };
  render();

  return {
    set(list, ids) {
      mods = list;
      on = new Set(ids.filter((id) => list.some((m) => m.id === id)));
      render();
    },
  };
}

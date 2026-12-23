// The SoulWindow theme / accent / density controller, created once per page (copied from pve: app/src/ui/soulwindow.ts).
import { createSoulWindow, themeMenuItems, type LayoutPref } from 'soulwindow/runtime';
import { barMenu } from 'soulwindow/vanilla';
import { SW_OPTIONS } from './sw-options';

export const sw = createSoulWindow(SW_OPTIONS);

/** The layouts of the page (sw-options.ts); Auto follows the screen. */
const LAYOUTS: { pref: LayoutPref; label: string }[] = [
  { pref: 'auto', label: 'Layout: Auto' },
  { pref: 'desktop', label: 'Layout: Desktop' },
  { pref: 'mobile', label: 'Layout: Mobile' },
];

/** The "Theme" menu of the menu bar: System (the OS theme until the user picks one), the themes and the layouts. */
export const themeMenu = () => barMenu({ label: 'Theme', items: () => themeMenuItems(sw, { layouts: LAYOUTS }) });

// SoulWindow options, shared by the runtime controller (main.ts) and the Vite plugin's pre-paint boot script
// (vite.config.ts). The player has the dark theme and the compact density of pve's pages. The layout (`data-layout` on
// <html>) is "desktop" or "mobile": Auto takes "mobile" on the screens of SoulWindow's MOBILE_QUERY, and the Theme menu
// can set one. The player has no "mobile-dense" design, so no option leads to it (no older layout key to read).
import type { SoulWindowOptions } from 'soulwindow/runtime';

export const SW_OPTIONS: SoulWindowOptions = {
  storagePrefix: 'swfkit-',
  defaultTheme: 'dark',
  density: 'compact',
  layout: 'auto',
  autoMobile: 'mobile',
  legacyLayoutKey: null,
};

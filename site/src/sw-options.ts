// SoulWindow options, shared by the runtime controller (main.ts) and the Vite plugin's pre-paint boot script
// (vite.config.ts). The player has the dark theme and the compact density of pve's pages.
import type { SoulWindowOptions } from 'soulwindow/runtime';

export const SW_OPTIONS: SoulWindowOptions = { storagePrefix: 'swfkit-', defaultTheme: 'dark', density: 'compact' };

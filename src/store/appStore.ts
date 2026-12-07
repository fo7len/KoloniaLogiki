import { create } from 'zustand';
import { loadSettings } from '../settings';
import type { Language, ViewMode } from '../settings';

/** Ekrany: menu główne, lista poziomów kampanii i plansza (sandbox albo poziom). */
export type Screen = 'menu' | 'campaign' | 'sandbox';

interface AppState {
  screen: Screen;
  language: Language;
  viewMode: ViewMode;
  settingsOpen: boolean;
  go: (screen: Screen) => void;
  setLanguage: (language: Language) => void;
  setViewMode: (mode: ViewMode) => void;
  openSettings: () => void;
  closeSettings: () => void;
}

const initial = loadSettings();

export const useApp = create<AppState>()((set) => ({
  screen: 'menu',
  language: initial.language,
  viewMode: initial.viewMode,
  settingsOpen: false,
  go: (screen) => set({ screen }),
  setLanguage: (language) => set({ language }),
  setViewMode: (viewMode) => set({ viewMode }),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
}));

/** Czy jest otwarte okno ustawień: wtedy skróty planszy nie działają. */
export const dialogOpen = () => useApp.getState().settingsOpen;

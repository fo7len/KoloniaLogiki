export type Language = 'pl' | 'en';

/** Układ sandboxa: warstwy jedna nad drugą (przełączane) albo świat i logika obok siebie. */
export type ViewMode = 'layers' | 'split';

export interface Settings {
  language: Language;
  viewMode: ViewMode;
}

const STORAGE_KEY = 'logic-colony.settings';

/** Ustawienia zapisane w przeglądarce; przy pierwszym uruchomieniu wartości domyślne. */
export function loadSettings(): Settings {
  const defaults: Settings = { language: 'pl', viewMode: 'layers' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      language: parsed.language === 'pl' || parsed.language === 'en' ? parsed.language : defaults.language,
      viewMode: parsed.viewMode === 'layers' || parsed.viewMode === 'split' ? parsed.viewMode : defaults.viewMode,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Zapis może być zablokowany (tryb prywatny); ustawienia po prostu nie przetrwają odświeżenia.
  }
}

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { loadSettings } from '../settings';
import { en } from './en';
import { pl } from './pl';

/** Obietnica gotowości tłumaczeń: aplikacja jest renderowana dopiero po jej spełnieniu. */
export const i18nReady = i18n.use(initReactI18next).init({
  resources: {
    pl: { translation: pl },
    en: { translation: en },
  },
  lng: loadSettings().language,
  fallbackLng: 'pl',
  interpolation: { escapeValue: false },
});

export default i18n;

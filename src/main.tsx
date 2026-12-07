import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { i18nReady } from './i18n';
import { startAutosave } from './store/persist';
import './styles.css';

// Ostatni stan sandboxa wraca po odświeżeniu strony.
startAutosave();

// Renderowanie dopiero po załadowaniu tłumaczeń, żeby nie mignęły klucze zamiast tekstów.
void i18nReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});

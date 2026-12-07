import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';
import { useDialog } from './useDialog';

export function SettingsDialog() {
  const { t } = useTranslation();
  const open = useApp((s) => s.settingsOpen);
  const language = useApp((s) => s.language);
  const setLanguage = useApp((s) => s.setLanguage);
  const viewMode = useApp((s) => s.viewMode);
  const setViewMode = useApp((s) => s.setViewMode);
  const close = useApp((s) => s.closeSettings);

  const { dialogRef, closeRef } = useDialog(open, close);

  if (!open) return null;

  return (
    <div
      className="overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <h2 id="settings-title">{t('settings.title')}</h2>

        <fieldset className="seg-group">
          <legend>{t('settings.language')}</legend>
          <div className="seg">
            <label>
              <input type="radio" name="language" checked={language === 'pl'} onChange={() => setLanguage('pl')} />
              <span>Polski</span>
            </label>
            <label>
              <input type="radio" name="language" checked={language === 'en'} onChange={() => setLanguage('en')} />
              <span>English</span>
            </label>
          </div>
        </fieldset>

        <fieldset className="seg-group">
          <legend>{t('settings.view')}</legend>
          <div className="seg">
            {(['layers', 'split'] as const).map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="view-mode"
                  checked={viewMode === mode}
                  onChange={() => setViewMode(mode)}
                />
                <span>{t(`settings.viewMode.${mode}`)}</span>
              </label>
            ))}
          </div>
          <small className="seg-hint">{t(`settings.viewHint.${viewMode}`)}</small>
        </fieldset>

        <button ref={closeRef} type="button" className="btn primary" onClick={close}>
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}

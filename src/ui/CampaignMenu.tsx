import { useTranslation } from 'react-i18next';
import { LEVELS } from '../campaign/levels';
import { useApp } from '../store/appStore';
import { openLevel } from '../store/persist';

/**
 * Lista poziomów kampanii: numer, tytuł i zadanie. Gra nie sprawdza wykonania zadań,
 * więc wszystkie poziomy są dostępne od razu.
 */
export function CampaignMenu() {
  const { t } = useTranslation();
  const go = useApp((s) => s.go);

  const start = (index: number, fresh = false) => {
    openLevel(LEVELS[index], fresh);
    go('sandbox');
  };

  return (
    <main className="campaign">
      <header className="campaign-top">
        <button type="button" className="btn" onClick={() => go('menu')}>
          ← {t('sandbox.menu')}
        </button>
        <h1>{t('campaign.title')}</h1>
      </header>
      <ol className="level-list">
        {LEVELS.map((level, i) => (
          <li key={level.id} className="level-card">
            <button type="button" className="level-open" onClick={() => start(i)}>
              <span className="level-no" aria-hidden="true">
                {i + 1}
              </span>
              <span className="level-text">
                <strong>{t(`levels.${level.id}.title`)}</strong>
                <small>{t(`levels.${level.id}.goal`)}</small>
              </span>
            </button>
            <button type="button" className="btn small" onClick={() => start(i, true)}>
              ↺ {t('campaign.restart')}
            </button>
          </li>
        ))}
      </ol>
    </main>
  );
}

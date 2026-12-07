import { useTranslation } from 'react-i18next';
import { nextLevel } from '../campaign/levels';
import { useSandbox } from '../store/sandboxStore';
import { openLevel } from '../store/persist';

/**
 * Pasek zadania poziomu (pod górnym paskiem): opis zadania, wynik sprawdzania w bieżącym biegu
 * i przejście do następnego poziomu (dostępne zawsze).
 */
export function GoalBanner() {
  const { t } = useTranslation();
  const level = useSandbox((s) => s.level);
  const check = useSandbox((s) => s.check);
  if (!level) return null;
  const next = nextLevel(level.id);
  const goal = level.goal;
  const result = check?.result;

  let status: { tone: 'good' | 'bad' | 'wait'; text: string } | null = null;
  if (result?.ok) {
    status = { tone: 'good', text: t('check.done') };
  } else if (result && result.reason === 'logic') {
    const row = result.show.map((s) => `${s.label.includes('.') ? t(s.label) : s.label} = ${s.value}`).join(', ');
    status = { tone: 'bad', text: t('check.logic', { row }) };
  } else if (result) {
    status = { tone: 'bad', text: t(`check.${result.reason}`, { value: result.value }) };
  } else if (goal.type === 'deliver' && check) {
    const done = check.counts.reduce((a, b, i) => a + Math.min(b, goal.need[i]), 0);
    const need = goal.need.reduce((a, b) => a + b, 0);
    status = { tone: 'wait', text: t('check.progress', { done, need }) };
  }

  return (
    <section className="goal-banner" aria-label={t('campaign.goal')}>
      <p className="goal-text">
        <strong>{t(`levels.${level.id}.title`)}:</strong> {t(`levels.${level.id}.goal`)}
      </p>
      {status && (
        <p className={`goal-status ${status.tone}`} role="status">
          {status.text}
        </p>
      )}
      {next && (
        <button type="button" className={`btn small${result?.ok ? ' primary' : ''}`} onClick={() => openLevel(next)}>
          {t('campaign.next')} →
        </button>
      )}
    </section>
  );
}

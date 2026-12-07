import { useTranslation } from 'react-i18next';
import { useSandbox } from '../store/sandboxStore';
import type { Layer } from '../store/sandboxStore';

/**
 * Winda: jedyne miejsce zmiany warstwy. Powierzchnia jest na górze, podziemie na dole,
 * a aktywne piętro świeci.
 */
export function LayerLift({ layer }: { layer: Layer }) {
  const { t } = useTranslation();
  const floors: { id: Layer; icon: string; arrow: string }[] = [
    { id: 'surface', icon: '⛰', arrow: '▲' },
    { id: 'underground', icon: '⛏', arrow: '▼' },
  ];
  return (
    <div className="layer-lift" role="group" aria-label={t('sandbox.layerSwitch')}>
      <div className={`lift-shaft at-${layer}`}>
        {floors.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`lift-floor${layer === f.id ? ' active' : ''}`}
            data-floor={f.id}
            aria-pressed={layer === f.id}
            // Na telefonie podpis jest schowany, więc nazwa idzie w aria-label.
            aria-label={t(`sandbox.layer.${f.id}`)}
            title={t('sandbox.layerSwitch')}
            onClick={() => useSandbox.getState().setLayer(f.id)}
          >
            <span className="lift-icon" aria-hidden="true">
              {f.icon}
            </span>
            <span className="lift-label">{t(`sandbox.layer.${f.id}`)}</span>
            <span className="lift-arrow" aria-hidden="true">
              {f.arrow}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

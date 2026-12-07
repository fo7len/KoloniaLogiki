import { useTranslation } from 'react-i18next';
import { groupParts } from '../game/selection';
import { useSandbox } from '../store/sandboxStore';
import type { Layer } from '../store/sandboxStore';

const actions = () => useSandbox.getState();

/**
 * Panel zaznaczonej grupy (na piętrze, które widać): usuwanie, a dla klocków logiki kopiowanie
 * i powielanie. Rzeczy ze świata (maszyny, pojemniki) przesuwa się przeciąganiem razem z resztą grupy.
 */
export function GroupPanel({ layer }: { layer: Layer }) {
  const { t } = useTranslation();
  const multi = useSandbox((s) => s.multi);
  const circuit = useSandbox((s) => s.circuit);
  const world = useSandbox((s) => s.world);
  const hasClipboard = useSandbox((s) => s.clipboard !== null);
  const shownLayer = useSandbox((s) => s.layer);
  if (shownLayer !== layer) return null;
  const count = multi.length;
  // Schowek z klockami logiki wkleja się tylko w podziemiu.
  const paste = hasClipboard && layer === 'underground';
  if (count < 2 && !(count === 0 && paste)) return null;

  const logic = groupParts({ circuit, world }, multi).components.length > 0;

  return (
    <section className="inspector group-panel" aria-label={t('group.title')}>
      {count >= 2 && <h3>{t('group.count', { count })}</h3>}
      <div className="swap-buttons">
        {count >= 2 && logic && (
          <>
            <button type="button" className="pill" title="Ctrl+C" onClick={() => actions().copySelection()}>
              ⧉ {t('group.copy')}
            </button>
            <button type="button" className="pill" title="Ctrl+D" onClick={() => actions().duplicate()}>
              ⊕ {t('group.duplicate')}
            </button>
          </>
        )}
        {paste && (
          <button type="button" className="pill" title="Ctrl+V" onClick={() => actions().paste()}>
            📋 {t('group.paste')}
          </button>
        )}
        {count >= 2 && (
          <button type="button" className="pill danger" title="Delete" onClick={() => actions().removeSelected()}>
            ✕ {t('group.delete')}
          </button>
        )}
      </div>
      {count >= 2 && <p className="tool-note">{t('group.hint')}</p>}
    </section>
  );
}

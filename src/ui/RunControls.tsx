import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSandbox } from '../store/sandboxStore';
import type { Speed } from '../store/sandboxStore';
import { MachineArt } from './worldSymbols';

/** Ile kroków świata na sekundę przy prędkości 1×. */
export const TICKS_PER_SECOND = 3;

const actions = () => useSandbox.getState();

/** Sterowanie przebiegiem świata: start, pauza, krok, reset, prędkość i licznik dostaw. */
export function RunControls() {
  const { t } = useTranslation();
  const running = useSandbox((s) => s.running);
  const speed = useSandbox((s) => s.speed);
  const tick = useSandbox((s) => s.run.tick);
  const delivered = useSandbox((s) => s.run.delivered);
  const hasStorage = useSandbox((s) => s.world.machines.some((m) => m.kind === 'STORAGE'));
  const speeds: Speed[] = [1, 2, 0.5];
  const nextSpeed = speeds[(speeds.indexOf(speed) + 1) % speeds.length] ?? 1;

  // Pętla przebiegu żyje w interfejsie, a nie w silniku: silnik liczy tylko pojedyncze kroki.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => actions().tick(), 1000 / (TICKS_PER_SECOND * speed));
    return () => window.clearInterval(timer);
  }, [running, speed]);

  return (
    <div className="run-controls" role="toolbar" aria-label={t('run.label')}>
      {running ? (
        <button type="button" className="btn run-btn" onClick={() => actions().pause()}>
          ⏸ {t('run.pause')}
        </button>
      ) : (
        <button type="button" className="btn run-btn primary" onClick={() => actions().play()}>
          ▶ {t('run.play')}
        </button>
      )}
      <button type="button" className="btn" onClick={() => actions().stepOnce()}>
        ⏭ {t('run.step')}
      </button>
      <button
        type="button"
        className="btn"
        disabled={tick === 0}
        onClick={() => actions().resetSimulation()}
      >
        ⟲ {t('run.reset')}
      </button>
      <button
        type="button"
        className="btn"
        aria-pressed={speed !== 1}
        // Jeden przycisk, po kolei: 1× -> 2× -> ½× -> 1×.
        onClick={() => actions().setSpeed(nextSpeed)}
      >
        {speed === 0.5 ? '½×' : `${speed}×`} <span className="sr-only">{t('run.speed')}</span>
      </button>
      {/* Licznik od startu („Od nowa” go zeruje): pojemniki dostarczone do magazynów. */}
      {hasStorage && (
        <span className="run-counter" aria-live="polite">
          <span className="run-count">
            <svg viewBox="0 0 56 56" aria-hidden="true" focusable="false">
              <MachineArt kind="STORAGE" active={false} uid="count-storage" />
            </svg>
            <span className="sr-only">{t('run.delivered')}</span>
            {delivered}
          </span>
        </span>
      )}
    </div>
  );
}

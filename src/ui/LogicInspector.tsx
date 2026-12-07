import { useTranslation } from 'react-i18next';
import {
  DEFAULT_DELAY,
  DEFAULT_PUSH_HOLD,
  MAX_PUSH_HOLD,
  DEFAULT_TIMER,
  GATE_KINDS,
  MAX_DELAY,
  MAX_GATE_INPUTS,
  MULTI_INPUT_GATES,
  findComponent,
  isGate,
  pinCounts,
} from '../engine';
import { useSandbox } from '../store/sandboxStore';
import { Stepper } from './Stepper';

const actions = () => useSandbox.getState();

/**
 * Panel zaznaczonego elementu na planszy logiki: ustawienia zegara, timera (opóźnienia), czasu
 * wciśnięcia przycisku, liczby wejść bramki i zamiana bramki.
 */
export function LogicInspector() {
  const { t } = useTranslation();
  const selection = useSandbox((s) => s.selection);
  const circuit = useSandbox((s) => s.circuit);
  const component = selection?.type === 'component' ? findComponent(circuit, selection.id) : undefined;
  if (!component || component.machineId) return null;

  const id = component.id;
  const timer = component.kind === 'TIMER' ? (component.timer ?? DEFAULT_TIMER) : null;
  const gate = isGate(component.kind);
  const inputs = pinCounts(component).inputs;

  return (
    <section className="inspector logic-inspector" aria-label={t('inspector.title')}>
      <h3>{t(`components.${component.kind}.name`)}</h3>
      {timer && (
        <>
          <Stepper label={t('inspector.timerOn')} value={timer.on} onChange={(on) => actions().setTimer(id, { ...timer, on })} />
          <Stepper label={t('inspector.timerOff')} value={timer.off} onChange={(off) => actions().setTimer(id, { ...timer, off })} />
        </>
      )}
      {component.kind === 'DELAY' && (
        <Stepper
          label={t('inspector.delay')}
          value={component.delay ?? DEFAULT_DELAY}
          max={MAX_DELAY}
          onChange={(steps) => actions().setDelay(id, steps)}
        />
      )}
      {component.kind === 'PUSH' && (
        <Stepper
          label={t('inspector.buttonHold')}
          value={component.hold ?? DEFAULT_PUSH_HOLD}
          max={MAX_PUSH_HOLD}
          onChange={(steps) => actions().setPushHold(id, steps)}
        />
      )}
      {MULTI_INPUT_GATES.includes(component.kind) && (
        <Stepper
          label={t('inspector.inputs')}
          value={inputs}
          min={2}
          max={MAX_GATE_INPUTS}
          onChange={(n) => actions().setGateInputs(id, n)}
        />
      )}
      {gate && (
        <div className="swap-row" role="group" aria-label={t('inspector.swap')}>
          <span className="stepper-label">{t('inspector.swap')}</span>
          <div className="swap-buttons">
            {GATE_KINDS.filter((k) => k !== component.kind).map((k) => (
              <button
                key={k}
                type="button"
                className="pill"
                title={t(`components.${k}.name`)}
                onClick={() => actions().swapGate(id, k)}
              >
                {t(`gate.${k}`)}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

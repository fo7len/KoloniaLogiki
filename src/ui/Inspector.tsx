import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CRATE_VALUES, findMachine } from '../world';
import { useSandbox } from '../store/sandboxStore';
import { CELL, CrateArt } from './worldSymbols';
import { useCamera } from './camera';
import { describeCrate } from './crates';

const actions = () => useSandbox.getState();

/** Wybór liczby pojemnika (siatka 0-15); `selected` mówi, które są zaznaczone. */
function ValuePicker({ selected, onPick, label }: { selected: (v: number) => boolean; onPick: (v: number) => void; label: string }) {
  const { t } = useTranslation();
  return (
    <div className="crate-grid" role="group" aria-label={label}>
      {CRATE_VALUES.map((v) => (
        <button
          key={v}
          type="button"
          className={`crate-pick${selected(v) ? ' on' : ''}`}
          aria-pressed={selected(v)}
          aria-label={describeCrate(v, t)}
          onClick={() => onPick(v)}
        >
          <svg viewBox={`0 0 ${CELL} ${CELL}`} aria-hidden="true" focusable="false">
            <CrateArt value={v} />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** Przycisk „każda liczba” nad siatką (dok: losuje ze wszystkich, magazyn: przyjmuje każdy pojemnik). */
function AnyButton({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="seg small" role="group" aria-label={label}>
      <button type="button" className={`pill${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
        {t('inspector.anyValue')}
      </button>
    </div>
  );
}

/**
 * Panel ustawień rzeczy na powierzchni: liczba nowego albo zaznaczonego pojemnika, liczby, które
 * losuje dok, i liczba, którą przyjmuje magazyn.
 */
export function Inspector() {
  const { t } = useTranslation();
  const tool = useSandbox((s) => s.worldTool);
  const template = useSandbox((s) => s.crateTemplate);
  const selection = useSandbox((s) => s.selection);
  const world = useSandbox((s) => s.world);
  // Przy zaznaczonej grupie ustawienia pokazuje panel grupy.
  const grouped = useSandbox((s) => s.multi.length > 1);
  // Panel nie może zasłaniać zaznaczonej rzeczy: wtedy przechodzi na prawą stronę,
  // a gdy i tam by ją zasłaniał (wąski ekran), na górę.
  useCamera((s) => s.camera);
  const ref = useRef<HTMLElement>(null);
  const [side, setSide] = useState<'left' | 'right' | 'top'>('left');
  const naturalWidth = useRef(0);
  useLayoutEffect(() => {
    const box = ref.current;
    const sel = document.querySelector('.world-wrap .world-selection');
    const area = box?.parentElement?.getBoundingClientRect();
    if (!box || !sel || !area) {
      setSide('left');
      return;
    }
    const s = sel.getBoundingClientRect();
    const measured = box.getBoundingClientRect();
    // U góry panel jest rozciągnięty na całą szerokość: szerokość jest liczona z ostatniego położenia z boku.
    if (side !== 'top') naturalWidth.current = measured.width;
    const b = { width: side === 'top' ? naturalWidth.current || measured.width : measured.width, height: measured.height };
    // Miejsca panelu na dole po lewej i po prawej, niezależnie od tego, gdzie stoi teraz.
    const bottom = area.bottom - 12;
    const hits = (x0: number) =>
      s.left < x0 + b.width && s.right > x0 && s.top < bottom && s.bottom > bottom - b.height;
    const left = area.left + 12;
    // W trybie warstw po prawej stoi winda pięter (stała szerokość): panel staje obok niej.
    const lift = box.closest('.mode-layers')?.querySelector('.layer-lift')?.getBoundingClientRect().width ?? 0;
    const right = area.right - 12 - b.width - (lift > 0 ? lift + 12 : 0);
    setSide(!hits(left) ? 'left' : !hits(right) ? 'right' : 'top');
  });

  let title: string | null = null;
  let body: ReactNode = null;

  if (tool === 'CRATE') {
    title = t('inspector.newCrate');
    body = <ValuePicker label={t('crate.valueLabel')} selected={(v) => template === v} onPick={(v) => actions().setCrateTemplate(v)} />;
  } else if (selection?.type === 'crate') {
    const crate = world.crates.find((c) => c.id === selection.id);
    if (crate) {
      title = t('world.tools.CRATE.name');
      body = <ValuePicker label={t('crate.valueLabel')} selected={(v) => crate.value === v} onPick={(v) => actions().setCrateValue(crate.id, v)} />;
    }
  } else if (selection?.type === 'machine') {
    const machine = findMachine(world, selection.id);
    if (machine?.kind === 'DISPENSER') {
      // Dok losuje spośród zaznaczonych liczb. Bez wyboru losuje ze wszystkich; wtedy kliknięcie
      // wybiera tylko tę jedną liczbę, a potem kolejne kliknięcia dokładają albo zdejmują liczby.
      const own = machine.config?.pick ?? [];
      title = t('machines.DISPENSER.name');
      body = (
        <>
          <AnyButton label={t('inspector.pick')} on={own.length === 0} onClick={() => actions().setMachineConfig(machine.id, { pick: undefined })} />
          <ValuePicker
            label={t('inspector.pick')}
            selected={(v) => own.includes(v)}
            onPick={(v) => {
              const next = own.includes(v) ? own.filter((x) => x !== v) : [...own, v];
              actions().setMachineConfig(machine.id, { pick: next.length > 0 ? next : undefined });
            }}
          />
        </>
      );
    } else if (machine?.kind === 'STORAGE') {
      // Magazyn przyjmuje każdy pojemnik albo tylko jedną liczbę.
      const want = machine.config?.accept ?? null;
      title = t('machines.STORAGE.name');
      body = (
        <>
          <AnyButton label={t('inspector.order')} on={want === null} onClick={() => actions().setMachineConfig(machine.id, { accept: undefined })} />
          <ValuePicker label={t('inspector.order')} selected={(v) => want === v} onPick={(v) => actions().setMachineConfig(machine.id, { accept: v })} />
        </>
      );
    }
  }

  if (!body || grouped) return null;
  return (
    <section ref={ref} className={`inspector${side === 'left' ? '' : ` ${side}`}`} aria-label={title ?? undefined}>
      <h3>{title}</h3>
      {body}
    </section>
  );
}

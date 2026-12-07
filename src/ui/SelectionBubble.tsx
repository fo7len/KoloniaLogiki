import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findComponent } from '../engine';
import { isDirectional } from '../world';
import { useSandbox } from '../store/sandboxStore';
import type { Layer } from '../store/sandboxStore';
import { useCamera } from './camera';

/** Element na ekranie, przy którym stoi dymek (zaznaczony klocek, maszyna, pojemnik albo przewód). */
function anchorOf(type: string, layers: Layer[]): Element | null {
  if (type === 'machine' || type === 'crate') {
    return layers.includes('surface') ? document.querySelector('.world-wrap .world-selection') : null;
  }
  if (!layers.includes('underground')) return null;
  if (type === 'wire') return document.querySelector('.board-wrap .wire-halo');
  return document.querySelector('.board-wrap .component.selected .sel-rect');
}

/** Przejście na drugie piętro: zaznacza powiązany element i ustawia na nim kamerę. */
function goTo(layer: Layer, selection: { type: 'machine' | 'component'; id: string }, fx: number, fy: number) {
  const s = useSandbox.getState();
  s.setLayer(layer);
  s.select(selection);
  useCamera.getState().centerOn(fx, fy);
}

/**
 * Dymek czynności przy zaznaczeniu: Usuń, Obróć (maszyna), Powiel (klocek).
 * Najczęstsze czynności są pod palcem, bez szukania ich na pasku narzędzi.
 * `container` to element, względem którego liczone jest położenie (panel z planszami).
 */
export function SelectionBubble({ layers, container }: { layers: Layer[]; container: { current: HTMLElement | null } }) {
  const { t } = useTranslation();
  const selection = useSandbox((s) => s.selection);
  const multi = useSandbox((s) => s.multi.length);
  const circuit = useSandbox((s) => s.circuit);
  const world = useSandbox((s) => s.world);
  const run = useSandbox((s) => s.run);
  const camera = useCamera((s) => s.camera);
  // W czasie przeciągania dymek się chowa.
  const hidden = useSandbox((s) => s.dragStart !== null);
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!selection || multi > 1 || hidden) {
      setPos(null);
      return;
    }
    // Po zmianie kadru albo układu pomiar następuje po narysowaniu planszy.
    const frame = requestAnimationFrame(() => {
      const anchor = anchorOf(selection.type, layers);
      const box = container.current?.getBoundingClientRect();
      if (!anchor || !box) {
        setPos(null);
        return;
      }
      const r = anchor.getBoundingClientRect();
      const below = r.top - box.top < 70;
      setPos({ x: r.left + r.width / 2 - box.left, y: (below ? r.bottom : r.top) - box.top, below });
    });
    return () => cancelAnimationFrame(frame);
  }, [selection, multi, circuit, world, run, camera, layers.join(), container, hidden]);

  if (!selection || !pos || hidden) return null;
  const s = useSandbox.getState();

  let canDelete = true;
  let canRotate = false;
  let canCopy = false;
  // Powiązany element na drugim piętrze: maszyna <-> jej klocek w podziemiu.
  let linked: (() => void) | null = null;
  if (selection.type === 'component') {
    const c = findComponent(circuit, selection.id);
    if (!c) return null;
    canDelete = !c.machineId;
    canCopy = !c.machineId;
    const m = c.machineId ? world.machines.find((x) => x.id === c.machineId) : undefined;
    if (m) linked = () => goTo('surface', { type: 'machine', id: m.id }, (m.x + 0.5) / world.width, (m.y + 0.5) / world.height);
  } else if (selection.type === 'machine') {
    const m = world.machines.find((x) => x.id === selection.id);
    canRotate = !!m && isDirectional(m.kind);
    const port = m && circuit.components.find((c) => c.machineId === m.id);
    if (m && port) linked = () => goTo('underground', { type: 'component', id: port.id }, (m.x + 0.5) / world.width, (m.y + 0.5) / world.height);
  }
  if (!canDelete && !canRotate && !canCopy && !linked) return null;

  return (
    <div
      className={`selection-bubble${pos.below ? ' below' : ''}`}
      style={{ left: pos.x, top: pos.y }}
      role="toolbar"
      aria-label={t('bubble.label')}
      // Kliknięcia w dymek nie mogą trafić do planszy pod spodem (odznaczenie, ramka zaznaczenia).
      onPointerDown={(e) => e.stopPropagation()}
    >
      {linked && (
        <button type="button" onClick={linked} title={t('bubble.linked')} aria-label={t('bubble.linked')}>
          ⇅
        </button>
      )}
      {canRotate && (
        <button type="button" onClick={() => s.rotateSelected()} title={`${t('sandbox.rotate')} (R)`} aria-label={t('sandbox.rotate')}>
          ↻
        </button>
      )}
      {canCopy && (
        <button type="button" onClick={() => s.duplicate()} title={`${t('group.duplicate')} (Ctrl+D)`} aria-label={t('group.duplicate')}>
          ⧉
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          className="danger"
          onClick={() => s.removeSelected()}
          title={`${t('sandbox.delete')} (Delete)`}
          aria-label={t('sandbox.delete')}
        >
          ✕
        </button>
      )}
    </div>
  );
}

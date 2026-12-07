import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findComponent } from '../engine';
import { groupHasWorld, groupParts } from '../game/selection';
import { LOGIC_SCALE } from '../world';
import { dialogOpen, useApp } from '../store/appStore';
import { useSandbox } from '../store/sandboxStore';
import type { Layer } from '../store/sandboxStore';
import { Board } from './Board';
import type { BoardApi } from './Board';
import { useCamera } from './camera';
import { Inspector } from './Inspector';
import { GroupPanel } from './GroupPanel';
import { LayerLift } from './LayerLift';
import { LogicInspector } from './LogicInspector';
import { RunControls } from './RunControls';
import { ToolRail } from './ToolRail';
import { Toolbox } from './Toolbox';
import { WorldView } from './WorldView';
import { NOTICE_ICON } from './NoticeMark';
import type { WorldApi } from './WorldView';
import { GRID } from './geometry';
import { HandBar } from './HandBar';
import { SelectionBubble } from './SelectionBubble';
import { GoalBanner } from './GoalBanner';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const NOTICE_MS = 3500;

const isTyping = (el: HTMLElement | null) =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

/**
 * Komunikat: użytkownik widzi znak na planszy w miejscu problemu (`NoticeMark`). Zdanie słyszy tylko czytnik ekranu. Gdy znaku nie widać (brak miejsca albo druga
 * warstwa jest schowana), u góry sceny pojawia się sama ikona. Znika po chwili.
 */
function NoticeToast({ visibleLayers }: { visibleLayers: Layer[] }) {
  const { t } = useTranslation();
  const notice = useSandbox((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => useSandbox.getState().clearNotice(), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const markShown = !!notice?.where && visibleLayers.includes(notice.where.layer);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {notice && <span key={notice.at}>{t(`notice.${notice.key}`)}</span>}
      </div>
      {notice && !markShown && (
        <div className="notice-slot" aria-hidden="true">
          <span
            key={notice.at}
            className="notice-icon"
            title={t(`notice.${notice.key}`)}
          >
            {NOTICE_ICON[notice.key]}
          </span>
        </div>
      )}
    </>
  );
}

/** Przybliżanie i oddalanie kadru (wspólne dla obu warstw). */
function ZoomControls() {
  const { t } = useTranslation();
  const camera = useCamera((s) => s.camera);
  const { zoomBy, fit } = useCamera.getState();
  return (
    <div className="zoom-controls" role="group" aria-label={t('sandbox.view')}>
      <button type="button" className="btn icon" onClick={() => zoomBy(1.4)} aria-label={t('sandbox.zoomIn')} title={t('sandbox.zoomIn')}>
        ＋
      </button>
      <button type="button" className="btn icon" onClick={() => zoomBy(1 / 1.4)} aria-label={t('sandbox.zoomOut')} title={t('sandbox.zoomOut')}>
        −
      </button>
      <button
        type="button"
        className="btn icon"
        onClick={fit}
        disabled={camera.zoom === 1}
        aria-label={t('sandbox.zoomFit')}
        title={t('sandbox.zoomFit')}
      >
        ⤢
      </button>
    </div>
  );
}

export function Sandbox() {
  const { t } = useTranslation();
  const go = useApp((s) => s.go);
  const openSettings = useApp((s) => s.openSettings);
  const viewMode = useApp((s) => s.viewMode);

  const layer = useSandbox((s) => s.layer);
  const logicEmpty = useSandbox((s) => s.circuit.components.length === 0);
  // Pusty świat (podpowiedź na środku): bez maszyn i ścian.
  const worldEmpty = useSandbox((s) => s.world.machines.length === 0 && s.world.walls.length === 0);
  const inLevel = useSandbox((s) => s.level !== null);
  const hasNotice = useSandbox((s) => s.notice?.where !== undefined);
  const isOscillating = useSandbox((s) => s.sim.status === 'oscillating');

  const boardApi = useRef<BoardApi | null>(null);
  const worldApi = useRef<WorldApi | null>(null);
  const panelsRef = useRef<HTMLDivElement>(null);
  const [toolboxOpen, setToolboxOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 720,
  );
  // Na telefonie szuflada przybornika chowa się po wzięciu części, żeby było widać planszę.
  const closeToolboxOnPhone = useCallback(() => {
    if (window.innerWidth <= 720) setToolboxOpen(false);
  }, []);

  const layered = viewMode === 'layers';

  // Skróty: Ctrl+Z / Ctrl+Y, Delete, R (obrót), Q (warstwa), strzałki.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (isTyping(el)) return;
      // Przy otwartym oknie ustawień skróty nie mogą zmieniać układu pod spodem.
      if (dialogOpen()) return;

      const s = useSandbox.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        s.redo();
      } else if (mod && key === 'c') {
        s.copySelection();
      } else if (mod && key === 'v') {
        e.preventDefault();
        s.paste();
      } else if (mod && key === 'd') {
        e.preventDefault();
        s.duplicate();
      } else if (ARROWS[e.key] && s.multi.length > 1) {
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        // Grupa z rzeczami ze świata (albo na powierzchni) przesuwa się o całe pola świata.
        const step = s.layer === 'surface' || groupHasWorld(groupParts(s, s.multi)) ? LOGIC_SCALE : 1;
        s.moveGroup(dx * step, dy * step);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.selection || s.multi.length > 0) {
          e.preventDefault();
          s.removeSelected();
        }
      } else if (!mod && key === 'q') {
        e.preventDefault();
        s.setLayer(s.layer === 'surface' ? 'underground' : 'surface');
      } else if (!mod && !e.repeat && (key === 'v' || key === 'e' || key === 'k')) {
        // Narzędzia z klawiatury: V zaznacz, E gumka, K nożyk (tylko podziemie).
        e.preventDefault();
        const under = s.layer === 'underground';
        if (key === 'v') {
          s.setWorldTool('select');
          s.setBoardTool('select');
        } else if (key === 'e') {
          if (under) s.setBoardTool('UNROCK');
          else s.setWorldTool('ERASE');
        } else if (under) {
          s.setBoardTool('KNIFE');
        }
      } else if (!mod && /^[1-4]$/.test(e.key)) {
        // Cyfry 1-4 biorą do ręki jedną z ostatnio używanych części bieżącego piętra.
        const i = Number(e.key) - 1;
        if (s.layer === 'underground') {
          const item = s.recent.underground[i];
          if (item) s.setPlacing(item, true);
        } else {
          const part = s.recent.surface[i];
          if (part) s.takeWorldPart(part, true);
        }
      } else if (!mod && key === 'r' && s.selection?.type === 'machine') {
        e.preventDefault();
        s.rotateSelected();
      } else if (ARROWS[e.key] && (s.selection?.type === 'machine' || s.selection?.type === 'crate')) {
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        s.nudgeWorldItem(dx, dy);
      } else if (ARROWS[e.key] && s.selection?.type === 'component') {
        const component = findComponent(s.circuit, s.selection.id);
        if (!component) return;
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        s.moveComponentTo(component.id, component.x + dx * GRID, component.y + dy * GRID);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // W widoku obok siebie dotknięcie planszy wybiera jej warstwę (przybornik i narzędzia idą za nią).
  const focusLayer = (next: Layer) =>
    layered || useSandbox.getState().layer === next
      ? undefined
      : () => useSandbox.getState().setLayer(next);

  const worldSection = (
    <section
      className="world-wrap"
      aria-label={t('toolbox.tab.world')}
      aria-hidden={layered && layer !== 'surface' ? true : undefined}
      onPointerDownCapture={focusLayer('surface')}
    >
      {!layered && <RunControls />}
      <div className="world-area">
        <WorldView apiRef={worldApi} />
        {!inLevel && <Inspector />}
        <GroupPanel layer="surface" />
        {/* Podpowiedź chowa się na chwilę, gdy na planszy jest znak komunikatu (żeby go nie zasłaniała). */}
        {worldEmpty && !hasNotice && !inLevel && (
          <div className="board-hint">
            <div>
              <h2>{t('world.hintTitle')}</h2>
              <p>{t('world.hint')}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const boardSection = (
    <section
      className="board-wrap"
      aria-label={t('underground.label')}
      aria-hidden={layered && layer !== 'underground' ? true : undefined}
      onPointerDownCapture={focusLayer('underground')}
    >
      <Board apiRef={boardApi} />

      {logicEmpty && !hasNotice && (
        <div className="board-hint">
          <div>
            <h2>{t('sandbox.hintTitle')}</h2>
            <p>{t('sandbox.hint')}</p>
          </div>
        </div>
      )}

      {/* Dół planszy: inspektor zaznaczonego elementu i komunikat o oscylacji. */}
      <div className="board-bottom">
        <LogicInspector />
        <GroupPanel layer="underground" />
        <div className="status-slot" role="status">
          {/* Klocki w pętli mają odznakę ~; tu tylko ikona, zdanie dla czytnika ekranu i w dymku. */}
          {isOscillating && (
            <p className="status-banner icon-only" title={t('sandbox.oscillating')}>
              <span aria-hidden="true">⚠ 〰</span>
              <span className="sr-only">{t('sandbox.oscillating')}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className={`sandbox${layered ? ' mode-layers' : ''}`}>
      <header className="topbar">
        <button type="button" className="btn" onClick={() => go(inLevel ? 'campaign' : 'menu')}>
          ← {inLevel ? t('campaign.title') : t('sandbox.menu')}
        </button>
        <button
          type="button"
          className="btn"
          aria-expanded={toolboxOpen}
         
          aria-label={t('sandbox.toolbox')}
          title={t('sandbox.toolbox')}
          onClick={() => setToolboxOpen((v) => !v)}
        >
          <span aria-hidden="true">☰</span> <span className="btn-label-wide">{t('sandbox.toolbox')}</span>
        </button>
        <span className="spacer" />
        <button type="button" className="btn" aria-label={t('menu.settings')} title={t('menu.settings')} onClick={openSettings}>
          <span aria-hidden="true">⚙</span> <span className="btn-label-wide">{t('menu.settings')}</span>
        </button>
      </header>

      <GoalBanner />

      <div className="sandbox-body">
        <Toolbox
          open={toolboxOpen}
          tab={layer === 'surface' ? 'world' : 'logic'}
          boardApi={boardApi}
          worldApi={worldApi}
          onPicked={closeToolboxOnPhone}
        />
        <ToolRail layer={layer} />

        <div
          ref={panelsRef}
          className={`panels mode-${layered ? 'layers' : 'split'}`}
          data-view={layer === 'surface' ? 'world' : 'logic'}
          data-layer={layer}
        >
          {layered ? (
            <>
              <RunControls />
              <div className="stage" tabIndex={-1}>
                {worldSection}
                {boardSection}
                <ZoomControls />
                <LayerLift layer={layer} />
              </div>
            </>
          ) : (
            <>
              {worldSection}
              {boardSection}
              <ZoomControls />
              <LayerLift layer={layer} />
            </>
          )}
          <HandBar />
          <SelectionBubble layers={layered ? [layer] : ['surface', 'underground']} container={panelsRef} />
          <NoticeToast visibleLayers={layered ? [layer] : ['surface', 'underground']} />
        </div>
      </div>
    </div>
  );
}

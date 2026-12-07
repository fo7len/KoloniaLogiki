import { memo, useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ComponentKind } from '../engine';
import { useSandbox } from '../store/sandboxStore';
import type { BoardTool, PlacingItem, WorldPart, WorldTool } from '../store/sandboxStore';
import type { BoardApi } from './Board';
import type { WorldApi } from './WorldView';
import { placeFromHand } from './placement';
import { SymbolPreview, rockFacets } from './symbols';
import { CELL, CrateArt, MachineArt, ModeMark, modeOf } from './worldSymbols';

export type ToolboxTab = 'world' | 'logic';

const LOGIC_GROUPS: { titleKey: string; kinds: ComponentKind[] }[] = [
  { titleKey: 'toolbox.io', kinds: ['SWITCH', 'PUSH', 'TIMER', 'DELAY', 'LAMP'] },
  { titleKey: 'toolbox.gates', kinds: ['AND', 'OR', 'NOT'] },
  { titleKey: 'toolbox.moreGates', kinds: ['NAND', 'NOR', 'XOR', 'XNOR'] },
];

/** Części świata do postawienia, w grupach według celu (narzędzia zaznaczania i gumki są na pasku narzędzi). */
const WORLD_GROUPS: { titleKey: string; tools: WorldPart[] }[] = [
  { titleKey: 'toolbox.transport', tools: ['CRATE', 'DISPENSER', 'CONVEYOR', 'STORAGE'] },
  { titleKey: 'toolbox.moving', tools: ['ARM', 'PISTON'] },
  { titleKey: 'toolbox.sensors', tools: ['SCANNER', 'RADAR'] },
  { titleKey: 'toolbox.numbers', tools: ['STAMPER', 'ADDER'] },
];

const DRAG_THRESHOLD = 6;
/** Trójkąty skały na ikonie przybornika (kafel 48). */
const ROCK_ICON_FACETS = rockFacets(48, 4);

/** Ikona narzędzia podziemia. */
export function BoardToolIcon({ tool }: { tool: BoardTool }) {
  let art: ReactNode;
  if (tool === 'select') art = <path className="tool-glyph fill" d="M16 8 L16 46 L26 36 L33 50 L39 47 L32 34 L46 34 Z" />;
  else if (tool === 'ROCK')
    // Ta sama mozaika szarych trójkątów co skała na planszy (przycięta do kafelka).
    art = (
      <g className="rock">
        <clipPath id="rock-icon-clip">
          <rect x="4" y="4" width="48" height="48" />
        </clipPath>
        <g clipPath="url(#rock-icon-clip)">
          <g transform="translate(4 4)">
            {ROCK_ICON_FACETS.map((d, i) => (
              <path key={i} className={`rock-facet s${i}`} d={d} />
            ))}
          </g>
        </g>
        <rect className="rock-block" x="4" y="4" width="48" height="48" />
      </g>
    );
  else if (tool === 'UNROCK') art = <path className="tool-glyph" d="M14 14 L42 42 M42 14 L14 42" />;
  else art = <path className="tool-glyph" d="M10 46 L40 16 L46 22 L18 46 Z M34 10 L46 22" />;
  return (
    <svg className="preview world-preview board-tool-preview" viewBox={`-4 -4 ${CELL + 8} ${CELL + 8}`} aria-hidden="true" focusable="false">
      {art}
    </svg>
  );
}

/** Ikona narzędzia albo części świata. */
export function WorldToolIcon({ tool }: { tool: WorldTool }) {
  const uid = useId().replace(/:/g, '');
  let art: ReactNode;
  if (tool === 'CRATE') art = <CrateArt />;
  else if (tool === 'WALL')
    art = (
      <g className="wall">
        <rect className="shadow" x="5" y="7" width="48" height="48" />
        <rect className="block" x="3" y="3" width="48" height="48" />
      </g>
    );
  else if (tool === 'ERASE')
    art = <path className="tool-glyph" d="M14 14 L42 42 M42 14 L14 42" />;
  else if (tool === 'select')
    art = <path className="tool-glyph fill" d="M16 8 L16 46 L26 36 L33 50 L39 47 L32 34 L46 34 Z" />;
  // Tłok w przyborniku jest schowany: wysunięta głowica wychodziłaby poza kartę.
  // Dok i skaner mają ten sam znaczek trybu co na planszy (domyślny tryb nowej maszyny).
  else {
    const mode = modeOf({ kind: tool });
    art = (
      <>
        <MachineArt kind={tool} active={tool !== 'PISTON'} uid={`tb-${tool}-${uid}`} />
        {mode && <ModeMark info={mode} />}
      </>
    );
  }
  return (
    <svg className="preview world-preview" viewBox={`-4 -4 ${CELL + 8} ${CELL + 8}`} aria-hidden="true" focusable="false">
      {art}
    </svg>
  );
}

type DragItem = { domain: 'logic'; logic: PlacingItem } | { domain: 'world'; tool: WorldPart };

interface DragState {
  item: DragItem;
  /** Shift przy kliknięciu: weź do ręki bez odkładania (drugie kliknięcie nie odłoży). */
  keep: boolean;
  startX: number;
  startY: number;
  moved: boolean;
  /**
   * Dotyk: przeciąganie zaczyna się po przytrzymaniu albo ruchem w bok; ruch w górę lub w dół
   * bez przytrzymania przewija przybornik (wtedy przeglądarka przerywa gest).
   */
  touch: boolean;
  armed: boolean;
}

/** Po ilu ms przytrzymania palca część daje się przeciągać w każdą stronę. */
const LONG_PRESS_MS = 300;

/** "Duch" przeciąganego elementu, widoczny pod palcem lub kursorem. */
function GhostIcon({ item }: { item: DragItem }) {
  if (item.domain === 'world') return <WorldToolIcon tool={item.tool} />;
  return <SymbolPreview kind={item.logic.kind} showLabel />;
}

interface Props {
  open: boolean;
  /** Warstwa, której części są widoczne (idzie za windą warstw). */
  tab: ToolboxTab;
  boardApi: { current: BoardApi | null };
  worldApi: { current: WorldApi | null };
  /** Wywoływane po wzięciu czegoś do ręki (na telefonie szuflada przybornika się wtedy chowa). */
  onPicked?: () => void;
}

/**
 * Przybornik: tylko rzeczy do postawienia (maszyny i pojemnik albo klocki logiki).
 * Kliknięcie bierze rzecz „do ręki” (kliknięcie pola ją stawia), przeciągnięcie stawia od razu.
 */
export const Toolbox = memo(function Toolbox({ open, tab, boardApi, worldApi, onPicked }: Props) {
  const { t } = useTranslation();
  const worldTool = useSandbox((s) => s.worldTool);
  const placing = useSandbox((s) => s.placing);
  const boardTool = useSandbox((s) => s.boardTool);
  // W poziomie kampanii: świat stoi gotowy, a w podziemiu tylko klocki dozwolone w poziomie.
  const level = useSandbox((s) => s.level);
  // Limit klocków w poziomie: ile jeszcze można postawić (liczone tylko w poziomach z limitem).
  const circuit = useSandbox((s) => (s.level?.limits ? s.circuit : null));
  const [ghost, setGhost] = useState<{ item: DragItem; x: number; y: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const addAtFreeSpot = (item: PlacingItem) => {
    const spot = boardApi.current?.findFreeSpot(item.kind) ?? { x: 0, y: 0 };
    useSandbox.getState().addComponent(item.kind, spot.x, spot.y);
  };

  const isHeld = (item: PlacingItem) => placing?.kind === item.kind;

  /**
   * Bierze klocek logiki do ręki. Zostaje w ręce po postawieniu (jak gumka czy nożyk), aż do odłożenia:
   * Esc, ✕ na pasku ręki, Zaznacz albo drugie kliknięcie tego samego klocka. `force`: bez odkładania
   * (dwuklik, Shift).
   */
  const takeLogic = (item: PlacingItem, force = false) => {
    const s = useSandbox.getState();
    if (isHeld(item) && !force) s.setPlacing(null);
    else {
      s.setPlacing(item, true);
      onPicked?.();
    }
  };

  /** Bierze maszynę albo pojemnik do ręki (kliknięcie pola świata stawia; zostaje w ręce jak klocek). */
  const takeWorld = (tool: WorldPart, force = false) => {
    const s = useSandbox.getState();
    if (s.worldTool === tool && !force) s.setWorldTool('select');
    else {
      s.takeWorldPart(tool, true);
      onPicked?.();
    }
  };

  /** Element budowy (ściana, skała): narzędzie malowania; drugie kliknięcie wraca do zaznaczania. */
  const takeBuild = (tool: 'WALL' | 'ROCK') => {
    const s = useSandbox.getState();
    if (tool === 'WALL') {
      s.setWorldTool(s.worldTool === tool ? 'select' : tool);
      s.setLayer('surface');
    } else {
      s.setBoardTool(s.boardTool === tool ? 'select' : tool);
      s.setLayer('underground');
    }
    onPicked?.();
  };

  /** Upuszczenie maszyny lub pojemnika na pole świata. */
  const dropOnWorld = (tool: WorldPart, clientX: number, clientY: number) => {
    const cell = worldApi.current?.clientToCell(clientX, clientY);
    if (!cell) return;
    const s = useSandbox.getState();
    const previous = { worldTool: s.worldTool, keepPlacing: s.keepPlacing };
    s.setWorldTool(tool);
    s.applyTool(cell);
    // Przeciągnięcie nie zmienia tego, co użytkownik trzyma w ręce: poprzednie narzędzie wraca zawsze,
    // także gdy postawienie się nie udało (postawiona maszyna zostaje zaznaczona).
    useSandbox.setState((st) => ({
      ...previous,
      // Przeciągnięta część trafia do „ostatnio używanych”, jak po kliknięciu.
      recent: { ...st.recent, surface: [tool, ...st.recent.surface.filter((p) => p !== tool)].slice(0, 4) },
    }));
  };

  /** Przeciąganie z przybornika (mysz i dotyk); zwykłe kliknięcie bierze rzecz do ręki. */
  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>, item: DragItem) => {
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch';
    dragRef.current = { item, keep: e.shiftKey, startX: e.clientX, startY: e.clientY, moved: false, touch, armed: !touch };
    // Przechwycenie wskaźnika: puszczenie poza oknem też kończy przeciąganie.
    const button = e.currentTarget;
    try {
      button.setPointerCapture(e.pointerId);
    } catch {
      // Starsze przeglądarki: zostają nasłuchy na oknie.
    }
    const press = touch
      ? window.setTimeout(() => {
          const drag = dragRef.current;
          if (drag && !drag.moved) drag.armed = true;
        }, LONG_PRESS_MS)
      : 0;

    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = ev.clientX - drag.startX;
      const dy = ev.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        // Dotyk bez przytrzymania: ruch w bok zaczyna przeciąganie, w górę lub w dół przewija przybornik.
        if (!drag.armed && Math.abs(dx) > Math.abs(dy)) drag.armed = true;
        if (drag.armed) drag.moved = true;
      }
      if (!drag.moved) return;
      // Nad światem duch stoi na polu (zielony albo czerwony) zamiast pływać pod palcem.
      const overWorld = drag.item.domain === 'world' && !!worldApi.current?.isOverWorld(ev.clientX, ev.clientY);
      const cell = overWorld ? (worldApi.current?.clientToCell(ev.clientX, ev.clientY) ?? null) : null;
      if (drag.item.domain === 'world') {
        const prev = useSandbox.getState().toolDrag;
        if (prev?.part !== drag.item.tool || prev.cell?.x !== cell?.x || prev.cell?.y !== cell?.y) {
          useSandbox.getState().setToolDrag({ part: drag.item.tool, cell });
        }
      }
      // Nad pustym brzegiem świata (poza polami) duch dalej pływa pod palcem.
      setGhost(overWorld && cell ? null : { item: drag.item, x: ev.clientX, y: ev.clientY });
    };
    /** Przytrzymany palec: przybornik się nie przewija, część jedzie za palcem. */
    const onTouchMove = (ev: TouchEvent) => {
      if (dragRef.current?.armed && ev.cancelable) ev.preventDefault();
    };

    const finish = (ev: PointerEvent | null) => {
      window.clearTimeout(press);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove);
      button.removeEventListener('lostpointercapture', onCancel);
      const drag = dragRef.current;
      dragRef.current = null;
      setGhost(null);
      if (useSandbox.getState().toolDrag) useSandbox.getState().setToolDrag(null);
      if (!drag || !ev) return;

      if (drag.item.domain === 'world') {
        const tool = drag.item.tool;
        if (!drag.moved) takeWorld(tool, drag.keep);
        else if (worldApi.current?.isOverWorld(ev.clientX, ev.clientY)) dropOnWorld(tool, ev.clientX, ev.clientY);
        return;
      }

      const logic = drag.item.logic;
      const api = boardApi.current;
      if (!drag.moved) {
        takeLogic(logic, drag.keep);
      } else if (api?.isOverBoard(ev.clientX, ev.clientY)) {
        placeFromHand(logic, api.clientToWorld(ev.clientX, ev.clientY), api.componentAt(ev.clientX, ev.clientY));
      }
    };
    const onUp = (ev: PointerEvent) => finish(ev);
    const onCancel = () => finish(null);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    button.addEventListener('lostpointercapture', onCancel);
  };

  const toolName = (tool: WorldPart) => (tool === 'CRATE' ? t('world.tools.CRATE.name') : t(`machines.${tool}.name`));

  /** Ile klocków rodzaju `kind` użytkownik może jeszcze postawić (null: bez limitu). */
  const left = (kind: ComponentKind): number | null => {
    const max = level?.limits?.[kind];
    if (max === undefined || !circuit) return null;
    const author = new Set(level!.project.circuit.components.map((c) => c.id));
    return max - circuit.components.filter((c) => c.kind === kind && !author.has(c.id)).length;
  };

  const logicButton = (item: PlacingItem, icon: ReactNode, name: string) => (
    <button
      type="button"
      className={`tool${isHeld(item) ? ' chosen' : ''}`}
      data-part={item.kind}
      aria-pressed={isHeld(item)}
      onPointerDown={(e) => handlePointerDown(e, { domain: 'logic', logic: item })}
      // Podwójne kliknięcie: część zostaje w ręce (dwa kliknięcia wzięłyby ją i odłożyły).
      onDoubleClick={() => takeLogic(item, true)}
      // Kliknięcie z klawiatury lub czytnika ekranu (detail === 0) stawia klocek w wolnym miejscu.
      onClick={(e) => {
        if (e.detail === 0) addAtFreeSpot(item);
      }}
    >
      {icon}
      <span className="tool-text">
        <strong>{name}</strong>
        {left(item.kind) !== null && <small className="tool-limit">{t('campaign.left', { count: left(item.kind)! })}</small>}
      </span>
    </button>
  );

  /** Zawartość przybornika dla piętra (świat albo podziemie). */
  const bodyFor = (activeTab: ToolboxTab) => {
    /** Przycisk części świata (maszyna, pojemnik): przeciągnięcie albo dotknięcie bierze ją do ręki. */
    const partButton = (tool: WorldPart) => (
      <button
        key={tool}
        type="button"
        className={`tool${worldTool === tool ? ' chosen' : ''}`}
        data-part={tool}
        aria-pressed={worldTool === tool}
        onPointerDown={(e) => handlePointerDown(e, { domain: 'world', tool })}
        onDoubleClick={() => takeWorld(tool, true)}
        onClick={(e) => {
          if (e.detail === 0) takeWorld(tool);
        }}
      >
        <WorldToolIcon tool={tool} />
        <span className="tool-text">
          <strong>{toolName(tool)}</strong>
        </span>
      </button>
    );

    /** Budowa: elementy, które się maluje po polach (ściana na powierzchni, skała w podziemiu). */
    const build = activeTab === 'world' ? (
      <WorldToolIcon tool="WALL" />
    ) : (
      <BoardToolIcon tool="ROCK" />
    );
    const buildTool = activeTab === 'world' ? 'WALL' : 'ROCK';
    const buildName = activeTab === 'world' ? t('world.tools.WALL.name') : t('underground.tools.ROCK.name');
    const buildOn = activeTab === 'world' ? worldTool === 'WALL' : boardTool === 'ROCK';

    if (level && activeTab === 'world') return <p className="tool-note">{t('campaign.noParts')}</p>;
    if (level) {
      return LOGIC_GROUPS.map((group) => {
        const kinds = group.kinds.filter((kind) => level.logic.includes(kind));
        if (kinds.length === 0) return null;
        return (
          <section key={group.titleKey}>
            <h2>{t(group.titleKey)}</h2>
            {kinds.map((kind) => (
              <div key={kind}>{logicButton({ kind }, <SymbolPreview kind={kind} />, t(`components.${kind}.name`))}</div>
            ))}
          </section>
        );
      });
    }

    return (
      <>
        <section>
          <h2>{t('toolbox.build')}</h2>
          <button type="button" className={`tool${buildOn ? ' chosen' : ''}`} aria-pressed={buildOn} onClick={() => takeBuild(buildTool)}>
            {build}
            <span className="tool-text">
              <strong>{buildName}</strong>
            </span>
          </button>
        </section>
        {activeTab === 'world' ? (
          WORLD_GROUPS.map((group) => (
            <section key={group.titleKey}>
              <h2>{t(group.titleKey)}</h2>
              {group.tools.map((tool) => partButton(tool))}
            </section>
          ))
        ) : (
          <>
            {LOGIC_GROUPS.map((group) => (
              <section key={group.titleKey}>
                <h2>{t(group.titleKey)}</h2>
                {group.kinds.map((kind) => (
                  <div key={kind}>{logicButton({ kind }, <SymbolPreview kind={kind} />, t(`components.${kind}.name`))}</div>
                ))}
              </section>
            ))}
          </>
        )}
      </>
    );
  };

  // Listy pięter liczone tylko wtedy, gdy zmieni się to, co pokazują (zmiana piętra ich nie przebudowuje).
  /* eslint-disable react-hooks/exhaustive-deps */
  const worldBody = useMemo(() => bodyFor('world'), [t, worldTool, level]);
  const logicBody = useMemo(() => bodyFor('logic'), [t, placing, boardTool, level, circuit]);
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    // Zamknięty przybornik chowa się płynnie (CSS), a `inert` wyłącza go z fokusu i czytnika ekranu.
    <aside className={`toolbox${open ? '' : ' closed'}`} inert={!open} aria-hidden={open ? undefined : true}>
      {/* Przybornik pokazuje części bieżącej warstwy; warstwę zmienia winda przy planszy. Obie listy
          stoją gotowe, więc zmiana piętra tylko przełącza widoczną (bez budowania ikon od nowa). */}
      {(['world', 'logic'] as const).map((side) => (
        <div key={side} className="toolbox-body" role="group" aria-label={t(`toolbox.tab.${side}`)} hidden={side !== tab}>
          {side === 'world' ? worldBody : logicBody}
        </div>
      ))}

      {ghost && (
        <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>
          <GhostIcon item={ghost.item} />
        </div>
      )}
    </aside>
  );
});

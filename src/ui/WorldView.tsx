import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLayerCamera, useLayerState } from './layerFreeze';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { findComponent } from '../engine';
import {
  MACHINE_DEFS,
  crateAt,
  dirAngle,
  machineAt,
  machineNumbers,
  offset,
  radarCells,
  readSensors,
  canHoldCrate,
  isEmptyCell,
  effectiveLayout,
  LOGIC_SCALE,
} from '../world';
import type { Cell, CrateEvent, CrateEventKind, Machine, MachineKind } from '../world';
import { blockedWorldCells, machineFits } from '../game/underground';
import { useSandbox } from '../store/sandboxStore';
import { clientToContent, useCameraGestures, viewBoxAttr, viewBoxFor } from './camera';
import { describeCrate } from './crates';
import { CELL, CrateArt, MachineArt, ModeMark, modeOf } from './worldSymbols';
import { NoticeMark } from './NoticeMark';
import { useStretch } from './useStretch';

/** Funkcje świata potrzebne przyborniku (upuszczanie maszyn przeciągniętych z przybornika). */
export interface WorldApi {
  isOverWorld: (clientX: number, clientY: number) => boolean;
  clientToCell: (clientX: number, clientY: number) => Cell | null;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const actions = () => useSandbox.getState();
/** Jak długo widać numerki po postawieniu maszyny albo po wjeździe na powierzchnię (ms). */
const BADGE_MS = 3000;
/** Jak długo widać dymek zmiany pojemnika (ms). */
const POP_MS = 1600;
/** Piętro tego widoku. Zakryte piętro nie przerysowuje się przy zmianach stanu. */
const OWN = 'surface' as const;

type Popup = CrateEvent & { at: number; key: string };

/** Kolor dymka: dostawa na zielono, odmowa magazynu na czerwono. */
const POP_TONE: Record<CrateEventKind, 'good' | 'bad'> = {
  delivered: 'good',
  refusedOrder: 'bad',
};

export const WorldView = memo(function WorldView({ apiRef }: { apiRef?: { current: WorldApi | null } }) {
  const { t } = useTranslation();
  const world = useLayerState(OWN, (s) => s.world);
  const run = useLayerState(OWN, (s) => s.run);
  const selection = useLayerState(OWN, (s) => s.selection);
  const toolDrag = useLayerState(OWN, (s) => s.toolDrag);
  // Przeciąganie z przybornika: duch i sprawdzanie pola dotyczą przeciąganej części, a nie wybranej.
  const tool = useLayerState(OWN, (s) => s.toolDrag?.part ?? s.worldTool);
  const circuit = useLayerState(OWN, (s) => s.circuit);
  const multi = useLayerState(OWN, (s) => s.multi);
  const camera = useLayerCamera(OWN);

  const svgRef = useRef<SVGSVGElement>(null);
  const pid = useId().replace(/:/g, '');
  /**
   * Tryb wskaźnika: przesuwanie zaznaczonej rzeczy, malowanie narzędziem,
   * ramka zaznaczenia (przeciąganie po pustym polu) albo przesuwanie zaznaczonej grupy.
   */
  const modeRef = useRef<'move' | 'paint' | 'box' | 'group' | null>(null);
  /** Pole, od którego zaczęło się przesuwanie grupy, i przesunięcie grupy już wykonane. */
  const groupRef = useRef<{ from: Cell; applied: Cell } | null>(null);
  const [box, setBox] = useState<{ from: Cell; to: Cell } | null>(null);
  const lastCellRef = useRef<string | null>(null);
  const [cursor, setCursor] = useState<Cell>({ x: 0, y: 0 });
  const [focused, setFocused] = useState(false);
  // Kursor pola (biała ramka) tylko przy sterowaniu klawiaturą; mysz i dotyk go chowają.
  const [keyboard, setKeyboard] = useState(false);

  const width = world.width * CELL;
  const height = world.height * CELL;
  const vb = viewBoxFor(camera, width, height);
  const vbRef = useRef(vb);
  vbRef.current = vb;
  const gestures = useCameraGestures(svgRef, { width, height }, () => {
    modeRef.current = null;
    lastCellRef.current = null;
    actions().endDrag();
  });
  // Maszyna albo pojemnik w ręce: pole pod kursorem (duch zielony albo czerwony).
  const [hover, setHover] = useState<Cell | null>(null);
  /** Narzędzia malowane po polach (bez ducha w ręce). */
  const painting = tool === 'WALL' || tool === 'ERASE';
  const holding = tool !== 'select' && !painting;
  /** Pole ducha: pod kursorem albo pod palcem przeciągającym część z przybornika. */
  const ghostCell = toolDrag ? toolDrag.cell : hover;
  const placeOk = (cell: Cell) => {
    if (tool === 'CRATE') return canHoldCrate(world, cell);
    return isEmptyCell(world, cell) && machineFits({ circuit: useSandbox.getState().circuit, world }, cell);
  };
  // Obrót maszyny zawsze najkrótszą drogą (z 270° do 0° to +90°, a nie −270°).
  const turnsRef = useRef(new Map<string, number>());
  const turns = turnsRef.current;
  for (const m of world.machines) {
    const base = dirAngle(m.dir);
    const prev = turns.get(m.id);
    if (prev === undefined) {
      turns.set(m.id, base);
    } else if (((prev % 360) + 360) % 360 !== base) {
      const delta = ((((base - prev) % 360) + 540) % 360) - 180;
      turns.set(m.id, prev + delta);
    }
  }
  const numbers = useMemo(() => machineNumbers(world), [world]);
  // W przebiegu tłoki mogą przesuwać maszyny i ściany: rysunek pokazuje je tam, gdzie są teraz.
  const live = useMemo(() => effectiveLayout(world, run), [world, run]);
  const drawOrder = useMemo(
    () => [...live.machines].sort((a, b) => Number(MACHINE_DEFS[a.kind].solid) - Number(MACHINE_DEFS[b.kind].solid)),
    [live],
  );
  const sensors = useMemo(() => readSensors(world, run), [world, run]);

  /**
   * Numerki maszyn widać tylko wtedy, gdy są potrzebne: przy zaznaczonej, powiązanej
   * i wskazywanej maszynie oraz przez chwilę po postawieniu i po wjeździe na powierzchnię
   * (żeby dopasować je do podpisów portów). Poza tym gasną.
   */
  const layer = useLayerState(OWN, (s) => s.layer);
  const [pointed, setPointed] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ ids: Set<string> | 'all'; at: number } | null>(null);
  const knownRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(world.machines.map((m) => m.id));
    const before = knownRef.current;
    knownRef.current = ids;
    if (!before) return;
    const added = [...ids].filter((id) => !before.has(id));
    if (added.length > 0) setFresh({ ids: new Set(added), at: Date.now() });
  }, [world.machines]);
  useEffect(() => {
    if (layer === 'surface') setFresh({ ids: 'all', at: Date.now() });
  }, [layer]);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), BADGE_MS);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  // Maszyna powiązana z zaznaczonym portem na planszy logiki (podświetlenie powiązania).
  const linkedMachine = selection?.type === 'component' ? findComponent(circuit, selection.id)?.machineId : undefined;

  const badgeShown = (id: string) =>
    id === pointed ||
    id === linkedMachine ||
    (selection?.type === 'machine' && selection.id === id) ||
    (!!fresh && (fresh.ids === 'all' || fresh.ids.has(id)));

  const toCell = (clientX: number, clientY: number): Cell | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    // SVG skaluje kadr kamery do panelu z zachowaniem proporcji, więc przeliczenie jest takie jak w przeglądarce.
    const p = clientToContent(svg, vbRef.current, clientX, clientY);
    const x = Math.floor(p.x / CELL);
    const y = Math.floor(p.y / CELL);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return null;
    return { x, y };
  };

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      isOverWorld: (cx, cy) => {
        const svg = svgRef.current;
        const rect = svg?.getBoundingClientRect();
        if (!svg || !rect || cx < rect.left || cx > rect.right || cy < rect.top || cy > rect.bottom) return false;
        // Świat bywa częściowo zasłonięty (szuflada przybornika na telefonie, panele): liczy się to, co widać.
        const top = document.elementFromPoint(cx, cy);
        return !top || svg.contains(top);
      },
      clientToCell: (cx, cy) => toCell(cx, cy),
    };
    return () => {
      apiRef.current = null;
    };
  });

  // Przeciągana maszyna albo pojemnik nie mieści się na wskazanym polu: czerwony obrys.
  const [blockedCell, setBlockedCell] = useState<Cell | null>(null);
  // Chwycona maszyna albo pojemnik unosi się nad podłogą, a po puszczeniu osiada.
  const [lifted, setLifted] = useState<string | null>(null);
  const [stretched, stretch] = useStretch();
  const blockedCells = useMemo(() => {
    if (!lifted) return [];
    const type = world.machines.some((m) => m.id === lifted) ? 'machine' : 'crate';
    return blockedWorldCells({ circuit, world }, { type, id: lifted });
  }, [lifted, world, circuit]);

  const handleDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setKeyboard(false);
    const cell = toCell(e.clientX, e.clientY);
    if (!cell) return;
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setCursor(cell);
    lastCellRef.current = `${cell.x},${cell.y}`;

    const s = actions();
    s.beginDrag();
    if (s.worldTool === 'select') {
      const under = itemAt(cell);
      // Shift+klik dodaje rzecz do zaznaczonej grupy albo ją z niej usuwa.
      if (e.shiftKey && under) {
        s.toggleMulti(under);
        return;
      }
      // Rzecz z zaznaczonej grupy: przeciąganie przesuwa całą grupę (o całe pola świata).
      if (under && s.multi.length > 1 && s.multi.includes(under)) {
        modeRef.current = 'group';
        groupRef.current = { from: cell, applied: { x: 0, y: 0 } };
        return;
      }
      if (s.multi.length > 0) s.setMulti([]);
      s.applyTool(cell);
      const sel = actions().selection;
      // Pusty grunt: przeciągnięcie rysuje ramkę zaznaczenia (palcem i myszą).
      modeRef.current = sel ? 'move' : 'box';
      if (!sel) setBox({ from: cell, to: cell });
      if (sel?.type === 'machine' || sel?.type === 'crate') setLifted(sel.id);
    } else if (s.worldTool === 'CRATE' || painting) {
      s.applyTool(cell, true);
      modeRef.current = 'paint';
    } else {
      // Postawiona maszyna od razu jest zaznaczona: dalsze przeciąganie ją przesuwa.
      s.applyTool(cell, true);
      modeRef.current = 'move';
    }
  };

  const handleMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const cell = toCell(e.clientX, e.clientY);
    if (holding && (cell?.x !== hover?.x || cell?.y !== hover?.y)) setHover(cell);
    const under = cell ? (machineAt(world, cell)?.id ?? null) : null;
    if (under !== pointed) setPointed(under);
    if (!modeRef.current || !cell) return;
    const key = `${cell.x},${cell.y}`;
    if (key === lastCellRef.current) return;
    const before = lastCellRef.current?.split(',').map(Number);
    lastCellRef.current = key;
    setCursor(cell);
    if (modeRef.current === 'box') {
      setBox((b) => (b ? { ...b, to: cell } : b));
      return;
    }
    if (modeRef.current === 'group') {
      const g = groupRef.current;
      if (!g) return;
      const dx = cell.x - g.from.x;
      const dy = cell.y - g.from.y;
      if (dx !== g.applied.x || dy !== g.applied.y) {
        if (actions().moveGroup((dx - g.applied.x) * LOGIC_SCALE, (dy - g.applied.y) * LOGIC_SCALE, true)) g.applied = { x: dx, y: dy };
      }
      return;
    }
    if (modeRef.current === 'move') {
      actions().dragWorldItem(cell);
      // Galaretka: przeciągana rzecz lekko się rozciąga w kierunku przeskoku.
      if (before) stretch(before[0] !== cell.x ? 'x' : 'y');
      // Rzecz nie weszła na wskazane pole: czerwony obrys tam, gdzie użytkownik ją ciągnie.
      setBlockedCell(selectedAt(cell) ? null : cell);
    } else {
      actions().applyTool(cell, true);
    }
  };

  const handleUp = () => {
    // Ramka: zaznacza maszyny i pojemniki na polach w środku (pola z układu, nie z biegu).
    if (modeRef.current === 'box' && box && (box.from.x !== box.to.x || box.from.y !== box.to.y)) {
      const x0 = Math.min(box.from.x, box.to.x);
      const x1 = Math.max(box.from.x, box.to.x);
      const y0 = Math.min(box.from.y, box.to.y);
      const y1 = Math.max(box.from.y, box.to.y);
      const s = actions();
      const inside = (c: Cell) => c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1;
      s.setMulti([...s.world.machines, ...s.world.crates].filter(inside).map((x) => x.id));
    }
    setBox(null);
    groupRef.current = null;
    modeRef.current = null;
    setLifted(null);
    lastCellRef.current = null;
    actions().endDrag();
    // Puszczona nad polem, na które nie wolno: znak z powodem.
    if (blockedCell) {
      actions().explainWorldMove(blockedCell);
      setBlockedCell(null);
    }
  };

  /** Rzecz na polu, tak jak przy zaznaczaniu: pojemnik z układu (w biegu tam, gdzie jedzie), maszyna. */
  const itemAt = (cell: Cell): string | null => {
    const s = actions();
    const moving = crateAt(s.run.crates, cell);
    if (moving && s.world.crates.some((c) => c.id === moving.id)) return moving.id;
    return machineAt(s.world, cell)?.id ?? null;
  };

  /** Czy zaznaczona maszyna albo pojemnik stoi na polu `cell`. */
  const selectedAt = (cell: Cell) => {
    const s = actions();
    const sel = s.selection;
    const item =
      sel?.type === 'machine'
        ? s.world.machines.find((m) => m.id === sel.id)
        : sel?.type === 'crate'
          ? s.world.crates.find((c) => c.id === sel.id)
          : undefined;
    return !item || (item.x === cell.x && item.y === cell.y);
  };

  const handleKey = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    setKeyboard(true);
    const arrow = ARROWS[e.key];
    if (arrow) {
      e.preventDefault();
      // Strzałki w świecie przesuwają kursor, a ze Shiftem także zaznaczoną maszynę lub pojemnik.
      e.stopPropagation();
      const [dx, dy] = arrow;
      const next = {
        x: Math.min(Math.max(cursor.x + dx, 0), world.width - 1),
        y: Math.min(Math.max(cursor.y + dy, 0), world.height - 1),
      };
      if (e.shiftKey && actions().multi.length > 1) actions().moveGroup(dx * LOGIC_SCALE, dy * LOGIC_SCALE);
      else if (e.shiftKey) actions().nudgeWorldItem(dx, dy);
      setCursor(next);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions().applyTool(cursor);
    }
  };

  const machineState = (m: Machine): boolean =>
    MACHINE_DEFS[m.kind].role === 'sensor' ? (sensors[m.id] ?? []).some(Boolean) : run.active[m.id] === true;
  /** Liczba z wyjść radaru (bity 1, 2, 4, 8). */
  const radarCount = (m: Machine): number => (sensors[m.id] ?? []).reduce((sum, on, b) => sum + (on ? 1 << b : 0), 0);
  /** Maszyna dostaje sygnał 1 (świeci, nawet gdy nie może wykonać ruchu, np. zablokowany tłok). */
  const signalled = (m: Machine): boolean =>
    MACHINE_DEFS[m.kind].role === 'sensor' ? machineState(m) : (run.received[m.id] ?? []).some(Boolean) || machineState(m);

  const describeCell = (cell: Cell): string => {
    const machine = machineAt(world, cell);
    const crate = crateAt(run.crates, cell);
    const parts: string[] = [`${cell.x + 1}, ${cell.y + 1}`];
    if (machine) {
      const state =
        machine.kind === 'RADAR'
          ? t('world.radarCount', { count: radarCount(machine) })
          : t(machineState(machine) ? 'sandbox.stateOn' : 'sandbox.stateOff');
      parts.push(`${t(`machines.${machine.kind}.name`)} ${numbers[machine.id] ?? ''}: ${state}`);
    }
    if (crate) parts.push(describeCrate(crate.value, t));
    if (!machine && !crate) parts.push(t('world.empty'));
    return parts.join(', ');
  };

  // Dymki zmian pojemników: z `run.events` każdego kroku, każdy widoczny ok. 1,6 s. Odmowa tego samego
  // pojemnika w kolejnych krokach nie dokłada nowego dymku, dopóki stary wisi.
  const [popups, setPopups] = useState<Popup[]>([]);
  const popTick = useRef(-1);
  useEffect(() => {
    // „Od nowa” (krok wstecz): stare dymki znikają od razu.
    if (run.tick < popTick.current) setPopups([]);
    popTick.current = run.tick;
    const evs = run.events ?? [];
    if (evs.length === 0) return;
    const at = Date.now();
    setPopups((list) => {
      const live = list.filter((p) => at - p.at < POP_MS);
      const fresh = evs
        .filter((e) => !live.some((p) => p.no === e.no && p.kind === e.kind))
        .map((e) => ({ ...e, at, key: `${run.tick}-${e.no}-${e.kind}` }));
      return [...live, ...fresh];
    });
  }, [run.tick, run.events]);
  // Wygaszanie: osobno od kroków, więc dymki znikają też na pauzie.
  useEffect(() => {
    if (popups.length === 0) return;
    const first = Math.min(...popups.map((p) => p.at)) + POP_MS;
    const timer = window.setTimeout(
      () => setPopups((list) => list.filter((p) => Date.now() - p.at < POP_MS)),
      Math.max(30, first - Date.now() + 30),
    );
    return () => window.clearTimeout(timer);
  }, [popups]);
  const [pointedCrate, setPointedCrate] = useState<number | null>(null);
  const selectedCrateNo = selection?.type === 'crate' ? run.crates.find((c) => c.id === selection.id)?.no : undefined;
  /** Numer pojemnika widać przy wskazaniu, zaznaczeniu i chwilę po każdej zmianie. */
  const crateNoShown = (c: { no?: number }) =>
    c.no === pointedCrate || c.no === selectedCrateNo || popups.some((p) => p.no === c.no);

  /** Pojemniki wciągnięte przez sumatory (zmniejszone w środku sumatora). */
  const inAdder = new Set(Object.values(run.merging ?? {}).flat());

  /** Rysunek maszyny na jej polu (pozycja i obrót przez CSS, żeby ruch był płynny). */
  const renderMachine = (m: Machine) => (
    <g
      key={m.id}
      data-machine={m.kind}
      className={`machine${signalled(m) ? ' sig' : ''}${linkedMachine === m.id ? ' linked' : ''}${lifted === m.id ? ` lifted${stretched}` : ''}`}
      style={{ transform: `translate(${m.x * CELL}px, ${m.y * CELL}px)` }}
    >
      <g
        className="machine-turn"
        style={{ transform: `rotate(${turns.get(m.id) ?? dirAngle(m.dir)}deg)` }}
      >
        <MachineArt
          kind={m.kind}
          active={machineState(m)}
          uid={`${pid}-${m.id}`}
          angle={turns.get(m.id) ?? dirAngle(m.dir)}
          count={m.kind === 'RADAR' ? radarCount(m) : undefined}
        />
        {/* Tryb doku i skanera: znaczek obraca się z maszyną, ale zawsze stoi prosto. */}
        {modeOf(m) && <ModeMark info={modeOf(m)!} angle={turns.get(m.id) ?? dirAngle(m.dir)} />}
      </g>
    </g>
  );

  const selectedCell = (() => {
    if (selection?.type === 'machine') return live.machines.find((m) => m.id === selection.id);
    if (selection?.type === 'crate') return run.crates.find((c) => c.id === selection.id);
    return undefined;
  })();

  return (
    <div className="world-scroll">
      <svg
        ref={svgRef}
        className={`world tool-${tool.toLowerCase()}`}
        viewBox={viewBoxAttr(vb)}
        role="application"
        aria-label={t('world.label')}
        aria-roledescription={t('world.roleDescription')}
        tabIndex={0}
        onPointerDownCapture={(e) => {
          if (gestures.onPointerDown(e)) e.stopPropagation();
        }}
        onPointerMoveCapture={(e) => {
          if (gestures.onPointerMove(e)) e.stopPropagation();
        }}
        onPointerUpCapture={(e) => {
          if (gestures.onPointerUp(e)) e.stopPropagation();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onPointerLeave={() => {
          setHover(null);
          setPointed(null);
        }}
        onKeyDown={handleKey}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <defs>
          <pattern id={`world-grid${pid}`} width={CELL} height={CELL} patternUnits="userSpaceOnUse">
            <rect className="floor-tile" x="1" y="1" width={CELL - 2} height={CELL - 2} />
          </pattern>
        </defs>
        <rect className="floor" width={width} height={height} />
        <rect width={width} height={height} fill={`url(#world-grid${pid})`} />

        {/* Chwycona maszyna albo pojemnik: pola, na które nie da się ich przenieść, lekko szarzeją. */}
        {blockedCells.length > 0 && (
          <g className="cells-blocked" pointerEvents="none">
            {blockedCells.map((c) => (
              <rect key={`${c.x},${c.y}`} x={c.x * CELL + 1} y={c.y * CELL + 1} width={CELL - 2} height={CELL - 2} />
            ))}
          </g>
        )}

        {live.walls.map((key) => {
          const [x, y] = key.split(',').map(Number);
          return (
            <g key={`wall-${key}`} className="wall" style={{ transform: `translate(${x * CELL}px, ${y * CELL}px)` }}>
              <g className="wall-body">
                <rect className="shadow" x="3" y="5" width={CELL - 4} height={CELL - 4} />
                <rect className="block" x="1" y="1" width={CELL - 3} height={CELL - 3} />
              </g>
            </g>
          );
        })}

        {/* Warstwy: najpierw maszyny podłogowe, potem pola skanerów (widać je nad taśmą), potem
            obudowy (wysunięta głowica tłoka wchodzi na sąsiednie pole i nie może zniknąć pod taśmą). */}
        {drawOrder.filter((m) => !MACHINE_DEFS[m.kind].solid).map(renderMachine)}

        {/* Pole czytane przez skaner albo odbijane przez stempel (ramka w rogach), żeby było widać,
            na które pole maszyna działa. */}
        {live.machines
          .filter((m) => m.kind === 'SCANNER' || m.kind === 'STAMPER')
          .map((m) => {
            const front = offset(m, m.dir);
            if (front.x < 0 || front.y < 0 || front.x >= world.width || front.y >= world.height) return null;
            return (
              <rect
                key={`scan-${m.id}`}
                className={`scan-zone${m.kind === 'STAMPER' ? ' stamp' : ''}${machineState(m) ? ' hit' : ''}`}
                x={front.x * CELL + 3}
                y={front.y * CELL + 3}
                width={CELL - 6}
                height={CELL - 6}
              />
            );
          })}

        {/* Obszar zaznaczonego albo przenoszonego radaru: 8 liczonych pól. */}
        {live.machines
          .filter((m) => m.kind === 'RADAR' && (lifted === m.id || (selection?.type === 'machine' && selection.id === m.id)))
          .flatMap((m) =>
            radarCells(m)
              .filter((c) => c.x >= 0 && c.y >= 0 && c.x < world.width && c.y < world.height)
              .map((c) => (
                <rect
                  key={`radar-${m.id}-${c.x},${c.y}`}
                  className="radar-zone"
                  x={c.x * CELL + 2}
                  y={c.y * CELL + 2}
                  width={CELL - 4}
                  height={CELL - 4}
                />
              )),
          )}

        {drawOrder.filter((m) => MACHINE_DEFS[m.kind].solid).map(renderMachine)}

        {run.crates.map((c) => (
          <g
            key={c.id}
            className={`crate${lifted === c.id ? ` lifted${stretched}` : ''}${inAdder.has(c.id) ? ' merging' : ''}`}
            style={{ transform: `translate(${c.x * CELL}px, ${c.y * CELL}px)` }}
            onPointerEnter={() => setPointedCrate(c.no ?? null)}
            onPointerLeave={() => setPointedCrate(null)}
          >
            <CrateArt value={c.value} />
            {c.no !== undefined && (
              <g className={`crate-no${crateNoShown(c) ? ' shown' : ''}`} transform="translate(8 8)">
                <rect x="-8" y="-7" width={c.no >= 10 ? 22 : 16} height="14" />
                <text x={c.no >= 10 ? 3 : 0} y="3.5" textAnchor="middle">
                  #{c.no}
                </text>
              </g>
            )}
          </g>
        ))}

        {/* Magazyn, który przyjmuje jedną liczbę: w rogu mały pojemnik z tą liczbą. */}
        {live.machines
          .filter((m) => m.kind === 'STORAGE' && m.config?.accept !== undefined)
          .map((m) => (
            <g key={`order-${m.id}`} className="order-marks" transform={`translate(${m.x * CELL} ${m.y * CELL})`} pointerEvents="none">
              <g className="order-mark" transform={`translate(1 ${CELL - 18 - 1}) scale(${18 / CELL})`}>
                <CrateArt value={m.config!.accept} />
              </g>
            </g>
          ))}

        {/* Numerki maszyn nad pojemnikami, żeby zawsze było widać, która to maszyna. */}
        {live.machines
          .filter((m) => MACHINE_DEFS[m.kind].role !== 'none')
          .map((m) => (
            <g
              key={`badge-${m.id}`}
              className={`machine-badge${linkedMachine === m.id ? ' linked' : ''}${badgeShown(m.id) ? ' shown' : ''}`}
              transform={`translate(${m.x * CELL + 48} ${m.y * CELL + 8})`}
            >
              <circle r="7" />
              <text y="3.5" textAnchor="middle">
                {numbers[m.id]}
              </text>
            </g>
          ))}

        {/* Dymki zmian pojemników: „+1 #7” przy dostawie, odmowa magazynu na czerwono. */}
        {popups.map((p, i) => (
          <g
            key={p.key}
            className={`crate-pop ${POP_TONE[p.kind]}`}
            // Dymki blisko siebie układają się jeden nad drugim (żeby się nie zasłaniały).
            transform={`translate(${p.x * CELL + CELL / 2} ${p.y * CELL + 6 - 15 * popups.slice(0, i).filter((q) => Math.abs(q.x - p.x) <= 2 && Math.abs(q.y - p.y) <= 1).length})`}
            pointerEvents="none"
          >
            <text textAnchor="middle">{t(`crateEvent.${p.kind}`, { no: p.no })}</text>
          </g>
        ))}

        {/* Maszyna albo pojemnik w ręce: duch na polu pod kursorem, zielony (wolno) albo czerwony. */}
        {holding && ghostCell && (
          <g
            className={`placing-ghost${placeOk(ghostCell) ? '' : ' bad'}`}
            style={{ transform: `translate(${ghostCell.x * CELL}px, ${ghostCell.y * CELL}px)` }}
            pointerEvents="none"
            aria-hidden="true"
          >
            <rect className="placing-cell" x="2" y="2" width={CELL - 4} height={CELL - 4} />
            <g opacity={0.6}>
              {tool === 'CRATE' ? (
                <CrateArt value={useSandbox.getState().crateTemplate} />
              ) : (
                <>
                  <MachineArt kind={tool as MachineKind} active={false} uid={`${pid}-placing`} />
                  {modeOf({ kind: tool as MachineKind }) && <ModeMark info={modeOf({ kind: tool as MachineKind })!} />}
                </>
              )}
            </g>
          </g>
        )}

        {blockedCell && (
          <rect
            className="drag-blocked"
            x={blockedCell.x * CELL + 2}
            y={blockedCell.y * CELL + 2}
            width={CELL - 4}
            height={CELL - 4}
            pointerEvents="none"
          />
        )}

        <NoticeMark layer="surface" cell={CELL} scale={CELL} />

        {/* Ramka zaznaczenia jedzie razem z maszyną (to samo przejście co ruch maszyny). */}
        {selectedCell && selection && (
          <rect
            key={selection.id}
            className="world-selection"
            x={1}
            y={1}
            width={CELL - 2}
            height={CELL - 2}
            style={{ transform: `translate(${selectedCell.x * CELL}px, ${selectedCell.y * CELL}px)` }}
          />
        )}

        {/* Zaznaczona grupa: ramka przy każdej rzeczy (tam, gdzie jest teraz). */}
        {multi.length > 1 &&
          multi.map((id) => {
            const at = live.machines.find((m) => m.id === id) ?? run.crates.find((c) => c.id === id);
            if (!at) return null;
            return (
              <rect
                key={`multi-${id}`}
                className="world-selection group"
                x={1}
                y={1}
                width={CELL - 2}
                height={CELL - 2}
                style={{ transform: `translate(${at.x * CELL}px, ${at.y * CELL}px)` }}
              />
            );
          })}
        {box && (box.from.x !== box.to.x || box.from.y !== box.to.y) && (
          <rect
            className="box-select"
            x={Math.min(box.from.x, box.to.x) * CELL + 2}
            y={Math.min(box.from.y, box.to.y) * CELL + 2}
            width={(Math.abs(box.to.x - box.from.x) + 1) * CELL - 4}
            height={(Math.abs(box.to.y - box.from.y) + 1) * CELL - 4}
          />
        )}

        {focused && keyboard && (
          <rect className="world-cursor" x={cursor.x * CELL + 3} y={cursor.y * CELL + 3} width={CELL - 6} height={CELL - 6} />
        )}
      </svg>
      <p className="sr-only" aria-live="polite">
        {focused ? describeCell(cursor) : ''}
      </p>
    </div>
  );
});

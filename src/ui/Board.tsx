import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLayerCamera, useLayerState } from './layerFreeze';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { findComponent, inputValue, outKey, pinCounts } from '../engine';
import type { Component, ComponentKind, PinRef } from '../engine';
import { LOGIC_SCALE, MACHINE_DEFS, cellKey, logicRegions } from '../world';
import { blockedLogicCells, nearestFreeSpot, wireError } from '../game/underground';
import { dialogOpen } from '../store/appStore';
import { useSandbox } from '../store/sandboxStore';
import { clientToContent, useCameraGestures, viewBoxAttr, viewBoxFor } from './camera';
import { portPinNames } from './crates';
import { useComponentLabels } from './labels';
import { ComponentSymbol, rockFacets } from './symbols';
import { modeOf } from './worldSymbols';
import { groupHasWorld, groupParts } from '../game/selection';
import {
  LOGIC_CELL,
  PIN_HIT_R,
  PIN_SNAP_R,
  PIN_VISUAL_R,
  boardCells,
  cellAt,
  componentSize,
  findNearestPin,
  footprint,
  pinOffset,
  pinPosition,
  polylinePath,
  portOrigin,
  spreadLayout,
  symbolOrigin,
} from './geometry';
import type { Point } from './geometry';
import { routeBetween, routeLoose } from './router';
import { routeBoard } from './wireLayout';
import { cornerFor, placeErrorAt, placeFromHand, probeOf } from './placement';
import { NoticeMark } from './NoticeMark';
import { useStretch } from './useStretch';

/** Funkcje planszy potrzebne przyborniku (upuszczanie elementów). */
export interface BoardApi {
  clientToWorld: (clientX: number, clientY: number) => Point;
  isOverBoard: (clientX: number, clientY: number) => boolean;
  /** Wolne miejsce na nowy element w widocznym kadrze. */
  findFreeSpot: (kind: ComponentKind) => Point;
  /** Klocek pod punktem ekranu (do zamiany bramki przez upuszczenie). */
  componentAt: (clientX: number, clientY: number) => Component | undefined;
}

type Mode =
  | {
      type: 'component';
      id: string;
      dx: number;
      dy: number;
      startX: number;
      startY: number;
      moved: boolean;
      /** Ostatni punkt, na który użytkownik chciał przenieść klocek (środek pola pod wskaźnikiem). */
      want?: Point;
      /** Pole pod wskaźnikiem w poprzednim ruchu (do galaretki). */
      cell?: { x: number; y: number };
    }
  | { type: 'wire'; startX: number; startY: number; moved: boolean }
  | { type: 'paint'; brush: 'rock' | 'erase'; last: string }
  | { type: 'knife'; from: Point; to: Point }
  | { type: 'box'; from: Point; to: Point; startX: number; startY: number }
  | { type: 'group'; from: Point; applied: { x: number; y: number }; moved: boolean; startX: number; startY: number };

/** Przewód „w ręce”: zaczęty od wyjścia (szuka wejścia) albo od wejścia (szuka wyjścia). */
interface Pending {
  from: PinRef;
  side: 'in' | 'out';
  pos: Point;
}

const otherSide = (side: 'in' | 'out') => (side === 'out' ? 'in' : 'out');
const pinKey = (side: 'in' | 'out', ref: PinRef) => `${side}:${ref.componentId}:${ref.pin}`;

const DRAG_THRESHOLD = 4;
/** Trójkąty skały na wzór 2×2 pola (liczone raz). */
const ROCK_FACETS = rockFacets(LOGIC_CELL * 2, 8);
const actions = () => useSandbox.getState();

/** Czy odcinki ab i cd się przecinają (nożyk). */
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export const Board = memo(function Board({ apiRef }: { apiRef?: { current: BoardApi | null } }) {
  const { t } = useTranslation();
  // Zakryte piętro nie przerysowuje się przy zmianach stanu.
  const own = 'underground' as const;
  const circuit = useLayerState(own, (s) => s.circuit);
  const sim = useLayerState(own, (s) => s.sim);
  const selection = useLayerState(own, (s) => s.selection);
  const world = useLayerState(own, (s) => s.world);
  const tool = useLayerState(own, (s) => s.boardTool);
  const camera = useLayerCamera(own);

  const svgRef = useRef<SVGSVGElement>(null);
  // Unikalne id wzorów SVG.
  const pid = useId().replace(/:/g, '');
  const modeRef = useRef<Mode | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sketch, setSketch] = useState<{ type: 'knife' | 'box'; from: Point; to: Point } | null>(null);
  const multi = useLayerState(own, (s) => s.multi);
  const multiSet = useMemo(() => new Set(multi), [multi]);
  /** Zaznaczony w grupie: klocek albo port maszyny z grupy. */
  const inGroup = (c: Component) => multiSet.has(c.id) || (!!c.machineId && multiSet.has(c.machineId));

  const cells = boardCells(world);
  const width = cells.width * LOGIC_CELL;
  const height = cells.height * LOGIC_CELL;
  const vb = viewBoxFor(camera, width, height);
  const vbRef = useRef(vb);
  vbRef.current = vb;

  const labels = useComponentLabels();

  const machineModes = useMemo(() => new Map(world.machines.map((m) => [m.id, modeOf(m)] as const)), [world.machines]);
  const machineKinds = useMemo(() => new Map(world.machines.map((m) => [m.id, m.kind] as const)), [world.machines]);
  // Port powiązany z maszyną zaznaczoną w świecie (podświetlenie powiązania).
  const linkedMachine = selection?.type === 'machine' ? selection.id : undefined;
  const byId = useMemo(() => new Map(circuit.components.map((c) => [c.id, c] as const)), [circuit]);
  const oscillating = useMemo(() => new Set(sim.oscillating), [sim]);
  const placing = useLayerState(own, (s) => s.placing);
  // Klocek w ręce: pole pod kursorem (lewy górny róg) do rysowania ducha.
  const [hover, setHover] = useState<Point | null>(null);
  // Śledzenie sygnału: wyjście (klucz), którego droga jest podświetlana po najechaniu na pin albo przewód.
  // Najechanie na przewód podświetla tylko ten przewód (`wire`), na pin - całą drogę z wyjścia.
  const [trace, setTrace] = useState<{ source: string; wire?: string } | null>(null);
  const tracedWire = trace?.wire ? circuit.wires.find((w) => w.id === trace.wire) : undefined;
  /** Wyjście, z którego biegnie przewód do wejścia `ref` (wejście bez przewodu: brak). */
  const sourceOf = (ref: PinRef): string | null => {
    const w = circuit.wires.find((x) => x.to.componentId === ref.componentId && x.to.pin === ref.pin);
    return w ? outKey(w.from.componentId, w.from.pin) : null;
  };

  // Przeciągany klocek nie mieści się na wskazanym polu: czerwony obrys tego miejsca.
  const [blockedDrag, setBlockedDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Przeciągany klocek „uniesiony” nad planszą; sąsiedzi rozsuwają się od niego już w trakcie.
  const [lifted, setLifted] = useState<string | null>(null);
  const [stretched, stretch] = useStretch();
  // Sąsiednie klocki odsuwają się od siebie, a ściśnięte między dwoma się zmniejszają.
  const spread = useMemo(() => spreadLayout(circuit, lifted ?? undefined), [circuit, lifted]);
  // Klocek podniesiony albo w ręce: pola, na których nie stanie, lekko szarzeją.
  const liftedPort = lifted !== null && findComponent(circuit, lifted)?.machineId !== undefined;
  const blockedCells = useMemo(
    () =>
      liftedPort || (lifted === null && placing === null) ? [] : blockedLogicCells(circuit, world, lifted ?? undefined),
    [liftedPort, lifted, placing, circuit, world],
  );

  // Piny, do których można dociągnąć rozpoczęty przewód (druga strona, ten sam obszar bez skał).
  const pendingKey = pending ? pinKey(pending.side, pending.from) : null;
  const candidates = useMemo(() => {
    const set = new Set<string>();
    if (!pending) return set;
    const want = otherSide(pending.side);
    const regions = logicRegions(world);
    for (const c of circuit.components) {
      if (c.id === pending.from.componentId) continue;
      const counts = pinCounts(c);
      const n = want === 'in' ? counts.inputs : counts.outputs;
      for (let pin = 0; pin < n; pin++) {
        const ref = { componentId: c.id, pin };
        const [from, to] = want === 'in' ? [pending.from, ref] : [ref, pending.from];
        if (!wireError(circuit, world, from, to, regions)) set.add(pinKey(want, ref));
      }
    }
    return set;
    // Zależy tylko od początku przewodu, nie od położenia kursora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey, circuit, world]);

  /** Pin docelowy pod punktem: najbliższy pasujący w promieniu przyciągania. */
  const targetAt = (p: Point, from: Pending | null): PinRef | null => {
    if (!from) return null;
    const ref = findNearestPin(actions().circuit, p, PIN_SNAP_R, otherSide(from.side), spread);
    return ref && candidates.has(pinKey(otherSide(from.side), ref)) ? ref : null;
  };
  const target = targetAt(pending?.pos ?? { x: -1e9, y: -1e9 }, pending);

  /** Łączy przewód w ręce z pinem `to` (po stronie przeciwnej niż początek). */
  const finishWire = (from: Pending, to: PinRef) =>
    from.side === 'out' ? actions().connect(from.from, to) : actions().connect(to, from.from);

  /**
   * Trasy przewodów (router po siatce, `router.ts`): omijają klocki, skały i obce piny,
   * przewody z jednego wyjścia mają wspólny pień, różne źródła się nie nakładają.
   */
  const wireRoutes = useMemo(
    () => routeBoard({ circuit, spread, rocks: world.rock, cells }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [circuit, world.rock, spread, cells.width, cells.height],
  );

  // Końce przewodów dokładnie na pinach, pierwszy i ostatni odcinek poziomo.
  const routes = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of circuit.wires) {
      const pts = wireRoutes.paths.get(w.id);
      const a = byId.get(w.from.componentId);
      const b = byId.get(w.to.componentId);
      if (!pts || !a || !b) continue;
      const start = pinPosition(a, 'out', w.from.pin, spread);
      const end = pinPosition(b, 'in', w.to.pin, spread);
      const out = pts.map((p) => ({ ...p }));
      const n = out.length;
      out[0] = start;
      out[n - 1] = end;
      if (n > 2) {
        out[1] = { x: out[1].x, y: start.y };
        out[n - 2] = { x: out[n - 2].x, y: end.y };
      }
      map.set(w.id, polylinePath(out));
    }
    return map;
  }, [wireRoutes, spread, circuit, byId]);

  const toBoard = (clientX: number, clientY: number): Point =>
    clientToContent(svgRef.current, vbRef.current, clientX, clientY);

  const componentAtPoint = (p: Point): Component | undefined => {
    return actions().circuit.components.find((c) => {
      const f = footprint(c);
      return p.x >= c.x && p.y >= c.y && p.x < c.x + f.w * LOGIC_CELL && p.y < c.y + f.h * LOGIC_CELL;
    });
  };

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      clientToWorld: (cx, cy) => toBoard(cx, cy),
      isOverBoard: (cx, cy) => {
        const rect = svgRef.current?.getBoundingClientRect();
        return !!rect && cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom;
      },
      findFreeSpot: (kind) => {
        const s = actions();
        const v = vbRef.current;
        const probe: Component = { id: '__probe', kind, x: 0, y: 0 };
        const center = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
        return (
          nearestFreeSpot(s.circuit, s.world, probe, center) ?? {
            x: Math.max(0, Math.floor(center.x / LOGIC_CELL) * LOGIC_CELL),
            y: Math.max(0, Math.floor(center.y / LOGIC_CELL) * LOGIC_CELL),
          }
        );
      },
      componentAt: (cx, cy) => componentAtPoint(toBoard(cx, cy)),
    };
    return () => {
      apiRef.current = null;
    };
  });

  // Escape anuluje rozpoczęte łączenie, zaznaczenie i narzędzie.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape przy otwartym oknie ustawień zamyka tylko okno.
      if (dialogOpen()) return;
      if (e.key === 'Escape') {
        setPending(null);
        setSketch(null);
        actions().select(null);
        actions().setWorldTool('select');
        actions().setBoardTool('select');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cancelMode = () => {
    const mode = modeRef.current;
    modeRef.current = null;
    setBlockedDrag(null);
    setLifted(null);
    if (mode?.type === 'component' && mode.moved) actions().endDrag();
    if (mode?.type === 'paint') actions().endDrag();
    if (mode?.type === 'group' && mode.moved) actions().endDrag();
    setPending(null);
    setSketch(null);
  };

  const gestures = useCameraGestures(svgRef, { width, height }, cancelMode);

  const capture = (e: ReactPointerEvent<Element>) => {
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };

  /**
   * Pin klocka `c`, do którego najlepiej dociągnąć przewód w ręce: pasujący, najpierw wolny
   * (wejście bez przewodu), a spośród nich najbliższy punktowi `p`.
   */
  const pinOnComponent = (c: Component, p: Point, from: Pending): PinRef | null => {
    const want = otherSide(from.side);
    const counts = pinCounts(c);
    const n = want === 'in' ? counts.inputs : counts.outputs;
    let best: { ref: PinRef; score: number } | null = null;
    for (let pin = 0; pin < n; pin++) {
      const ref = { componentId: c.id, pin };
      if (!candidates.has(pinKey(want, ref))) continue;
      const at = pinPosition(c, want, pin, spread);
      const taken =
        want === 'in' && circuit.wires.some((w) => w.to.componentId === c.id && w.to.pin === pin);
      const score = Math.hypot(at.x - p.x, at.y - p.y) + (taken ? 10000 : 0);
      if (!best || score < best.score) best = { ref, score };
    }
    return best?.ref ?? null;
  };

  const handleComponentDown = (e: ReactPointerEvent<SVGGElement>, c: Component) => {
    if (e.button !== 0 || actions().boardTool !== 'select') return;
    e.stopPropagation();
    const p = toBoard(e.clientX, e.clientY);
    // Klocek w ręce położony na klocku: bramka zamienia bramkę (albo dodaje wejście), inaczej znak „zajęte”.
    const hand = actions().placing;
    if (hand) {
      // W serii stawiania (Shift albo podwójne kliknięcie w przyborniku) część zostaje w ręce.
      if (placeFromHand(hand, p, c) && !actions().keepPlacing) actions().setPlacing(null);
      return;
    }
    // Przewód w ręce i kliknięcie klocka: łączy z jego najlepszym pinem.
    if (pending) {
      const to = pinOnComponent(c, p, pending);
      if (to) {
        finishWire(pending, to);
        setPending(null);
        return;
      }
    }
    // Shift+klik dodaje klocek do zaznaczenia grupy (albo go z niej usuwa).
    if (e.shiftKey) {
      actions().toggleMulti(c.id);
      return;
    }
    capture(e);
    setPending(null);
    // Klocek z zaznaczonej grupy: przeciąganie przesuwa całą grupę.
    if (actions().multi.length > 1 && (actions().multi.includes(c.id) || (!!c.machineId && actions().multi.includes(c.machineId)))) {
      modeRef.current = {
        type: 'group',
        from: toBoard(e.clientX, e.clientY),
        applied: { x: 0, y: 0 },
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
      };
      return;
    }
    actions().select({ type: 'component', id: c.id });
    modeRef.current = {
      type: 'component',
      id: c.id,
      dx: p.x - c.x,
      dy: p.y - c.y,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
  };

  /**
   * Fokus (Tab albo kliknięcie) zaznacza klocek, ale nie rozbija zaznaczonej grupy, do której klocek
   * należy: kliknięcie klocka z grupy zaczyna przesuwanie całej grupy.
   */
  const focusSelect = (c: Component) => {
    const s = actions();
    if (s.multi.length > 1 && (s.multi.includes(c.id) || (!!c.machineId && s.multi.includes(c.machineId)))) return;
    s.select({ type: 'component', id: c.id });
  };

  const handleComponentKey = (e: ReactKeyboardEvent<SVGGElement>, c: Component) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (c.kind === 'SWITCH') actions().toggleSwitch(c.id);
    else if (c.kind === 'PUSH') actions().pressPush(c.id);
    else actions().select({ type: 'component', id: c.id });
  };

  /**
   * Naciśnięcie pinu: gdy w ręce jest przewód z drugiej strony, łączy (tryb „kliknij, kliknij”);
   * inaczej zaczyna nowy przewód od tego pinu, także od wejścia.
   */
  const pressPin = (e: ReactPointerEvent<SVGCircleElement>, side: 'in' | 'out', ref: PinRef) => {
    if (e.button !== 0 || actions().boardTool !== 'select' || actions().placing) return;
    e.stopPropagation();
    if (pending && pending.side !== side && candidates.has(pinKey(side, ref))) {
      finishWire(pending, ref);
      setPending(null);
      return;
    }
    capture(e);
    modeRef.current = { type: 'wire', startX: e.clientX, startY: e.clientY, moved: false };
    setPending({ from: ref, side, pos: toBoard(e.clientX, e.clientY) });
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const mode = modeRef.current;
    const p = toBoard(e.clientX, e.clientY);

    if (mode?.type === 'component') {
      if (!mode.moved) {
        if (Math.hypot(e.clientX - mode.startX, e.clientY - mode.startY) < DRAG_THRESHOLD) return;
        mode.moved = true;
        actions().beginDrag();
        setLifted(mode.id);
      }
      // Środek pola pod wskaźnikiem (z zachowaniem miejsca chwytu) wyznacza nowe pole klocka.
      const want = { x: p.x - mode.dx + LOGIC_CELL / 2, y: p.y - mode.dy + LOGIC_CELL / 2 };
      mode.want = want;
      actions().dragTo(mode.id, want.x, want.y);
      // Klocek nie wszedł na wskazane pole: czerwony obrys tam, gdzie użytkownik go ciągnie.
      const now = findComponent(actions().circuit, mode.id);
      const cell = cellAt(want);
      const at = { x: cell.x * LOGIC_CELL, y: cell.y * LOGIC_CELL };
      const stuck = now && (now.x !== at.x || now.y !== at.y);
      // Galaretka: klocek lekko się rozciąga w kierunku przeskoku na nowe pole.
      if (mode.cell && (mode.cell.x !== cell.x || mode.cell.y !== cell.y)) stretch(mode.cell.x !== cell.x ? 'x' : 'y');
      mode.cell = cell;
      setBlockedDrag(stuck ? { ...at, ...footprint(now) } : null);
      return;
    }
    if (mode?.type === 'paint') {
      const key = cellKey(cellAt(p));
      if (key === mode.last) return;
      mode.last = key;
      paintAt(mode.brush, p);
      return;
    }
    if (mode?.type === 'group') {
      if (!mode.moved) {
        if (Math.hypot(e.clientX - mode.startX, e.clientY - mode.startY) < DRAG_THRESHOLD) return;
        mode.moved = true;
        actions().beginDrag();
      }
      // Grupa z maszynami przesuwa się o całe pola świata (port jest wielkości pola świata).
      const s = actions();
      const step = groupHasWorld(groupParts(s, s.multi)) ? LOGIC_SCALE : 1;
      const dx = Math.round((p.x - mode.from.x) / (LOGIC_CELL * step)) * step;
      const dy = Math.round((p.y - mode.from.y) / (LOGIC_CELL * step)) * step;
      if (dx !== mode.applied.x || dy !== mode.applied.y) {
        if (actions().moveGroup(dx - mode.applied.x, dy - mode.applied.y, true)) mode.applied = { x: dx, y: dy };
      }
      return;
    }
    if (mode?.type === 'box') {
      mode.to = p;
      setSketch({ type: 'box', from: mode.from, to: p });
      return;
    }
    if (mode?.type === 'knife') {
      mode.to = p;
      setSketch({ type: 'knife', from: mode.from, to: p });
      return;
    }

    if (pending) {
      if (mode?.type === 'wire' && !mode.moved) {
        mode.moved = Math.hypot(e.clientX - mode.startX, e.clientY - mode.startY) >= 6;
      }
      setPending({ ...pending, pos: p });
    }
    // Klocek w ręce: duch idzie za kursorem po polach.
    const hand = actions().placing;
    if (hand) {
      const at = cornerFor(hand, p);
      if (!hover || hover.x !== at.x || hover.y !== at.y) setHover(at);
    } else if (hover) {
      setHover(null);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const mode = modeRef.current;
    modeRef.current = null;
    if (!mode) return;

    if (mode.type === 'component') {
      setBlockedDrag(null);
      setLifted(null);
      if (mode.moved) {
        actions().endDrag();
        // Puszczony nad polem, na które nie wolno: znak, dlaczego klocek tam nie stanął.
        const now = findComponent(actions().circuit, mode.id);
        if (now && mode.want) {
          const cell = cellAt(mode.want);
          if (now.x !== cell.x * LOGIC_CELL || now.y !== cell.y * LOGIC_CELL) actions().explainMove(mode.id, mode.want.x, mode.want.y);
        }
      } else if (byId.get(mode.id)?.kind === 'SWITCH') {
        actions().toggleSwitch(mode.id);
      } else if (byId.get(mode.id)?.kind === 'PUSH') {
        actions().pressPush(mode.id);
      }
      return;
    }
    if (mode.type === 'paint') {
      actions().endDrag();
      return;
    }
    if (mode.type === 'knife') {
      setSketch(null);
      cutAlong(mode.from, mode.to);
      return;
    }
    if (mode.type === 'group') {
      if (mode.moved) actions().endDrag();
      return;
    }
    if (mode.type === 'box') {
      setSketch(null);
      // Krótkie kliknięcie w tło tylko odznacza; przeciągnięcie zaznacza klocki w ramce.
      if (Math.hypot(e.clientX - mode.startX, e.clientY - mode.startY) < DRAG_THRESHOLD) return;
      const x0 = Math.min(mode.from.x, mode.to.x);
      const x1 = Math.max(mode.from.x, mode.to.x);
      const y0 = Math.min(mode.from.y, mode.to.y);
      const y1 = Math.max(mode.from.y, mode.to.y);
      const s = actions();
      const ids = s.circuit.components
        .filter((c) => {
          const f = footprint(c);
          return c.x < x1 && c.x + f.w * LOGIC_CELL > x0 && c.y < y1 && c.y + f.h * LOGIC_CELL > y0;
        })
        .map((c) => c.id);
      s.setMulti(ids);
      return;
    }

    // Przeciągnięty przewód puszczony przy pasującym pinie albo na klocku łączy się z nim.
    // Zwykłe kliknięcie w pin (bez przeciągania) zostawia przewód „w ręku”: trzeba jeszcze
    // kliknąć drugi pin albo klocek (tryb kliknij-kliknij), Escape anuluje.
    if (mode.moved && pending) {
      const p = toBoard(e.clientX, e.clientY);
      const under = componentAtPoint(p);
      const to = targetAt(p, pending) ?? (under ? pinOnComponent(under, p, pending) : null);
      if (to) finishWire(pending, to);
      setPending(null);
    }
  };

  /**
   * Punkty podglądu przewodu w ręce, zawsze od wyjścia do wejścia (jak gotowy przewód),
   * po tej samej schodkowej trasie, więc po połączeniu nic nie przeskakuje.
   */
  const pendingPoints = (from: Pending, to: PinRef | null): Point[] | null => {
    const source = byId.get(from.from.componentId);
    if (!source) return null;
    // Przewód w ręce idzie tym samym trasowaniem, na mapie już poprowadzonych przewodów.
    const pinOf = (componentId: string, side: 'in' | 'out', pin: number) => wireRoutes.pinAt.get(`${side}:${componentId}:${pin}`);
    const fixed = pinOf(source.id, from.side, from.from.pin);
    if (!fixed) return null;
    const target = to ? pinOf(to.componentId, otherSide(from.side), to.pin) : undefined;
    if (target) {
      const [o, i] = from.side === 'out' ? [fixed, target] : [target, fixed];
      return routeBetween(wireRoutes.grid, o, i, o.owner);
    }
    const pts = routeLoose(wireRoutes.grid, fixed, from.pos, fixed.owner);
    return from.side === 'out' ? pts : [...pts].reverse();
  };

  /** Nożyk: przecina przewody, których trasa przecina narysowaną linię. */
  const cutAlong = (a: Point, b: Point) => {
    const s = actions();
    const ids = s.circuit.wires
      .filter((w) => {
        const d = routes.get(w.id);
        if (!d) return false;
        const pts = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
        return pts.some((p, i) => i > 0 && segmentsCross(pts[i - 1], p, a, b));
      })
      .map((w) => w.id);
    if (ids.length > 0) s.removeWires(ids);
  };

  /** Pędzel na polu: skała albo gumka (w trakcie przeciągania, jeden wpis historii). */
  const paintAt = (brush: 'rock' | 'erase', p: Point) => {
    const s = actions();
    if (brush === 'rock') s.paintRock(p, true, true);
    else s.eraseLogic(p, true);
  };

  const handleBackgroundDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = toBoard(e.clientX, e.clientY);
    const s = actions();
    if (s.boardTool === 'ROCK' || s.boardTool === 'UNROCK') {
      capture(e);
      s.beginDrag();
      // Skała maluje skałę, gumka zdejmuje klocki i skałę.
      const brush = s.boardTool === 'ROCK' ? 'rock' : 'erase';
      paintAt(brush, p);
      modeRef.current = { type: 'paint', brush, last: cellKey(cellAt(p)) };
      return;
    }
    if (s.boardTool === 'KNIFE') {
      capture(e);
      modeRef.current = { type: 'knife', from: p, to: p };
      setSketch({ type: 'knife', from: p, to: p });
      return;
    }
    // Klocek w ręce: kliknięcie pola stawia go i wraca do zaznaczania.
    if (s.placing) {
      if (placeFromHand(s.placing, p, undefined) && !s.keepPlacing) s.setPlacing(null);
      return;
    }
    // Kliknięcie obok podświetlonego pinu też łączy (magnetyczne przyciąganie w trybie kliknij-kliknij).
    if (pending) {
      const to = targetAt(p, pending);
      if (to) {
        finishWire(pending, to);
        setPending(null);
        return;
      }
    }
    s.select(null);
    setPending(null);
    // Przeciągnięcie po pustym tle rysuje ramkę zaznaczenia (palcem i myszą).
    capture(e);
    modeRef.current = { type: 'box', from: p, to: p, startX: e.clientX, startY: e.clientY };
  };

  const pendingPath = (() => {
    if (!pending) return null;
    const pts = pendingPoints(pending, target);
    return pts && <path className={`wire pending${target ? ' snapped' : ''}`} d={polylinePath(pts)} />;
  })();

  // Pierwsze kroki: są klocki, ale nie ma jeszcze żadnego przewodu. Wyjścia pulsują.
  const firstWireHint =
    !pending && !placing && tool === 'select' && circuit.wires.length === 0 && circuit.components.length >= 2;

  const renderPins = (c: Component, side: 'in' | 'out', values: boolean[]) => {
    const def = pinCounts(c);
    const n = side === 'in' ? def.inputs : def.outputs;
    return Array.from({ length: n }, (_, pin) => {
      const o = pinOffset(c, side, pin);
      const ref = { componentId: c.id, pin };
      const isTarget = target?.componentId === c.id && target.pin === pin && pending?.side !== side;
      const isStart = pending?.side === side && pending.from.componentId === c.id && pending.from.pin === pin;
      const classes = ['pin', side];
      if (values[pin]) classes.push('on');
      if (isTarget) classes.push('target');
      if (pending && !isStart) classes.push(candidates.has(pinKey(side, ref)) ? 'candidate' : 'dim');
      if (firstWireHint && side === 'out') classes.push('hint');
      // Śledzenie sygnału: źródło i wejścia, do których dochodzi.
      const pinSource = side === 'out' ? outKey(c.id, pin) : sourceOf(ref);
      const traced = tracedWire
        ? (side === 'out' && pinSource === trace?.source) ||
          (side === 'in' && tracedWire.to.componentId === c.id && tracedWire.to.pin === pin)
        : trace !== null && pinSource === trace.source;
      if (traced) classes.push('traced');
      return (
        <g key={`${side}${pin}`} transform={`translate(${o.x} ${o.y})`}>
          <circle
            className="pin-hit"
            r={PIN_HIT_R}
            onPointerDown={(e) => pressPin(e, side, ref)}
            onPointerEnter={() => setTrace(pinSource ? { source: pinSource } : null)}
            onPointerLeave={() => setTrace(null)}
          />
          <circle className={classes.join(' ')} r={PIN_VISUAL_R} />
        </g>
      );
    });
  };

  /** Duch klocka w ręce: pole zielone (wolno postawić) albo czerwone (zajęte, skała...). */
  const placingGhost = (() => {
    if (!placing || !hover) return null;
    const probe = probeOf(placing, hover);
    const f = footprint(probe);
    const ok = !placeErrorAt(placing, hover);
    const origin = symbolOrigin(probe);
    return (
      // Pozycja przez CSS: duch przesuwa się między polami płynnie.
      <g
        className={`placing-ghost${ok ? '' : ' bad'}`}
        pointerEvents="none"
        aria-hidden="true"
        style={{ transform: `translate(${hover.x}px, ${hover.y}px)` }}
      >
        <rect
          className="placing-cell"
          x={4}
          y={4}
          width={f.w * LOGIC_CELL - 8}
          height={f.h * LOGIC_CELL - 8}
        />
        <g transform={`translate(${origin.x - hover.x} ${origin.y - hover.y})`} opacity={0.6}>
          <ComponentSymbol kind={placing.kind} size={componentSize(probe)} uid="placing" />
        </g>
      </g>
    );
  })();

  /** Mała etykieta 0/1 przy wyjściu, którego sygnał jest śledzony. */
  const traceBadge = (() => {
    if (!trace) return null;
    const [id, pinPart] = trace.source.split('#');
    const source = byId.get(id);
    if (!source) return null;
    const at = pinPosition(source, 'out', pinPart ? Number(pinPart) : 0, spread);
    const value = sim.values[trace.source] === true;
    return (
      <g className={`trace-badge${value ? ' on' : ''}`} transform={`translate(${at.x + 22} ${at.y - 22})`} pointerEvents="none">
        <rect x={-13} y={-12} width={26} height={24} />
        <text y={6} textAnchor="middle">
          {value ? '1' : '0'}
        </text>
      </g>
    );
  })();

  const rockCells = world.rock;
  // Bryły skał: wypełnienie z lekko zachodzących na siebie pól (bez szczelin) i krawędzie tylko tam,
  // gdzie obok nie ma skały.
  const rockShape = useMemo(() => {
    if (rockCells.length === 0) return null;
    const set = new Set(rockCells);
    const C = LOGIC_CELL;
    let fill = '';
    let edge = '';
    for (const key of rockCells) {
      const [x, y] = key.split(',').map(Number);
      const x0 = x * C;
      const y0 = y * C;
      fill += `M${x0 - 0.5} ${y0 - 0.5}h${C + 1}v${C + 1}h${-C - 1}Z`;
      if (!set.has(`${x},${y - 1}`)) edge += `M${x0} ${y0}H${x0 + C}`;
      if (!set.has(`${x},${y + 1}`)) edge += `M${x0} ${y0 + C}H${x0 + C}`;
      if (!set.has(`${x - 1},${y}`)) edge += `M${x0} ${y0}V${y0 + C}`;
      if (!set.has(`${x + 1},${y}`)) edge += `M${x0 + C} ${y0}V${y0 + C}`;
    }
    return { fill, edge };
  }, [rockCells]);

  return (
    <div className="board-scroll">
      <svg
        ref={svgRef}
        className={`board tool-${tool.toLowerCase()}`}
        viewBox={viewBoxAttr(vb)}
        role="group"
        aria-label={t('sandbox.boardLabel')}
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
        onPointerDown={handleBackgroundDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelMode}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id={`logic-grid${pid}`} width={LOGIC_CELL} height={LOGIC_CELL} patternUnits="userSpaceOnUse">
            <path className="grid-line" d={`M ${LOGIC_CELL} 0 H 0 V ${LOGIC_CELL}`} />
          </pattern>
          <pattern id={`surface-grid${pid}`} width={LOGIC_CELL * 2} height={LOGIC_CELL * 2} patternUnits="userSpaceOnUse">
            <path className="grid-line major" d={`M ${LOGIC_CELL * 2} 0 H 0 V ${LOGIC_CELL * 2}`} />
          </pattern>
          {/* Skała: mozaika szarych trójkątów (wzór na 2×2 pola, żeby sąsiednie pola się różniły). */}
          <pattern id={`rock-tex${pid}`} width={LOGIC_CELL * 2} height={LOGIC_CELL * 2} patternUnits="userSpaceOnUse">
            {ROCK_FACETS.map((d, i) => (
              <path key={i} className={`rock-facet s${i}`} d={d} />
            ))}
          </pattern>
        </defs>
        <rect className="board-bg" width={width} height={height} />
        <rect width={width} height={height} fill={`url(#logic-grid${pid})`} />
        <rect width={width} height={height} fill={`url(#surface-grid${pid})`} />

        {blockedCells.length > 0 && (
          <g className="cells-blocked" pointerEvents="none">
            {blockedCells.map((c) => (
              <rect
                key={`${c.x},${c.y}`}
                x={c.x * LOGIC_CELL + 2}
                y={c.y * LOGIC_CELL + 2}
                width={LOGIC_CELL - 4}
                height={LOGIC_CELL - 4}
              />
            ))}
          </g>
        )}

        {/* Obwódki ścian i maszyn z powierzchni: widać, co stoi nad danym miejscem podziemia. */}
        {world.walls.map((key) => {
          const [x, y] = key.split(',').map(Number);
          const o = portOrigin({ x, y });
          return (
            <rect
              key={`ow-${key}`}
              className="world-outline wall"
              x={o.x + 6}
              y={o.y + 6}
              width={LOGIC_SCALE * LOGIC_CELL - 12}
              height={LOGIC_SCALE * LOGIC_CELL - 12}
            />
          );
        })}
        {world.machines.map((m) => {
          const o = portOrigin(m);
          return (
            <rect
              key={`om-${m.id}`}
              // Maszyna z portem (ma logikę) świeci mocniej.
              className={`world-outline machine${MACHINE_DEFS[m.kind].role !== 'none' ? ' wired' : ''}`}
              x={o.x + 6}
              y={o.y + 6}
              width={LOGIC_SCALE * LOGIC_CELL - 12}
              height={LOGIC_SCALE * LOGIC_CELL - 12}
            />
          );
        })}

        {/* Skała jako bryły: sąsiednie pola zlewają się w jedną mozaikę, obrys tylko na brzegu bryły. */}
        {rockShape && (
          <g className="rock">
            <path d={rockShape.fill} fill={`url(#rock-tex${pid})`} />
            <path className="rock-block" d={rockShape.edge} />
          </g>
        )}

        {circuit.wires.map((w) => {
          const d = routes.get(w.id);
          if (!d) return null;
          const sourceKey = outKey(w.from.componentId, w.from.pin);
          const on = sim.values[sourceKey] === true;
          const isSelected = selection?.type === 'wire' && selection.id === w.id;
          const classes = ['wire', on ? 'on' : 'off'];
          if (oscillating.has(sourceKey)) classes.push('osc');
          const traceState = trace ? ((trace.wire ? trace.wire === w.id : trace.source === sourceKey) ? 'traced' : 'dimmed') : '';
          if (traceState) classes.push(traceState);
          return (
            <g key={w.id} className={traceState === 'dimmed' ? 'wire-dimmed' : undefined}>
              {isSelected && <path className="wire-halo" d={d} />}
              <path className={classes.join(' ')} d={d} />
              {/* Kierunek prądu: po włączonym przewodzie płyną kropki od wyjścia do wejścia. */}
              {on && <path className="wire-flow" d={d} />}
              <path
                className="wire-hit"
                d={d}
                onPointerDown={(e) => {
                  if (e.button !== 0 || actions().boardTool !== 'select' || actions().placing) return;
                  e.stopPropagation();
                  setPending(null);
                  actions().select({ type: 'wire', id: w.id });
                }}
                onPointerEnter={() => setTrace({ source: sourceKey, wire: w.id })}
                onPointerLeave={() => setTrace(null)}
              />
            </g>
          );
        })}

        {/* Kropki rozgałęzień: tu przewody z jednego wyjścia rozchodzą się w różne strony. */}
        {wireRoutes.junctions.map((j) => (
          <circle
            key={`j-${j.source}-${j.at.x}-${j.at.y}`}
            className={`wire-junction${sim.values[j.source] === true ? ' on' : ''}${trace && trace.source !== j.source ? ' dimmed' : ''}`}
            cx={j.at.x}
            cy={j.at.y}
            r={7}
            pointerEvents="none"
          />
        ))}

        {circuit.components.map((c) => {
          const size = componentSize(c);
          const cellsOf = footprint(c);
          const def = pinCounts(c);
          const on = sim.values[c.id] === true;
          const outValues = Array.from({ length: def.outputs }, (_, p) => sim.values[outKey(c.id, p)] === true);
          // Wejście świeci, gdy dochodzi do niego 1 przewodem (bez przewodu: 0). Opóźniacz ma własny węzeł wejścia.
          const inValues = Array.from({ length: def.inputs }, (_, p) =>
            c.kind === 'DELAY'
              ? sim.values[`${c.id}@d`] === true
              : inputValue(circuit, sim.values, { componentId: c.id, pin: p }),
          );
          const isSelected = (selection?.type === 'component' && selection.id === c.id) || inGroup(c);
          const isLinked = c.machineId !== undefined && c.machineId === linkedMachine;
          const label = labels[c.id];
          // Port nazywa się jak maszyna ("Piston 1"), pozostałe elementy rodzajem i etykietą ("Switch A").
          const name = c.machineId ? label : `${t(`components.${c.kind}.name`)}${label ? ` ${label}` : ''}`;
          const ariaLabel = `${name}: ${t(on ? 'sandbox.stateOn' : 'sandbox.stateOff')}`;
          const origin = symbolOrigin(c);
          const machine = c.machineId ? machineKinds.get(c.machineId) : undefined;
          // Rozsunięcie od sąsiadów: przesunięcie i skala wokół środka rysunku (pole klocka bez zmian).
          const sp = spread.get(c.id);
          const spreadT = sp
            ? `translate(${sp.dx + (size.w / 2) * (1 - sp.s)} ${sp.dy + (size.h / 2) * (1 - sp.s)}) scale(${sp.s})`
            : undefined;
          return (
            <g
              key={c.id}
              className={`component${isSelected ? ' selected' : ''}${isLinked ? ' linked' : ''}${lifted === c.id ? ` lifted${stretched}` : ''}`}
              data-kind={c.machineId ? 'PORT' : c.kind}
            >
              {(isSelected || isLinked) && (
                <rect
                  className={isSelected ? 'sel-rect' : 'link-rect'}
                  x={c.x + 4}
                  y={c.y + 4}
                  width={cellsOf.w * LOGIC_CELL - 8}
                  height={cellsOf.h * LOGIC_CELL - 8}
                />
              )}
              <g
                transform={`translate(${origin.x} ${origin.y})`}
                tabIndex={0}
                role="button"
                aria-label={ariaLabel}
                onPointerDown={(e) => handleComponentDown(e, c)}
                onKeyDown={(e) => handleComponentKey(e, c)}
                onFocus={() => focusSelect(c)}
              >
                <g transform={spreadT}>
                  <g className="lift">
                    <ComponentSymbol
                      kind={c.kind}
                      on={on}
                      tag={label}
                      machine={machine}
                      machineMode={c.machineId ? machineModes.get(c.machineId) : undefined}
                      uid={`${pid}-${c.id}`}
                      size={size}
                      inValues={inValues}
                      outValues={outValues}
                      pinNames={machine ? portPinNames(machine, t) : null}
                      delay={c.delay}
                    />
                    {oscillating.has(c.id) && (
                      <g className="osc-badge" transform={`translate(${size.w - 6} -6)`}>
                        <circle r="9" />
                        <text y="4" textAnchor="middle">
                          ~
                        </text>
                      </g>
                    )}
                    {renderPins(c, 'out', outValues)}
                    {renderPins(c, 'in', inValues)}
                  </g>
                </g>
              </g>
            </g>
          );
        })}

        <NoticeMark layer="underground" cell={LOGIC_CELL} scale={1} />

        {traceBadge}
        {pendingPath}
        {placingGhost}
        {blockedDrag && (
          <rect
            className="drag-blocked"
            x={blockedDrag.x + 4}
            y={blockedDrag.y + 4}
            width={blockedDrag.w * LOGIC_CELL - 8}
            height={blockedDrag.h * LOGIC_CELL - 8}
            pointerEvents="none"
          />
        )}

        {sketch?.type === 'box' && (
          <rect
            className="box-select"
            x={Math.min(sketch.from.x, sketch.to.x)}
            y={Math.min(sketch.from.y, sketch.to.y)}
            width={Math.abs(sketch.to.x - sketch.from.x)}
            height={Math.abs(sketch.to.y - sketch.from.y)}
          />
        )}
        {sketch?.type === 'knife' && (
          <line className="knife-line" x1={sketch.from.x} y1={sketch.from.y} x2={sketch.to.x} y2={sketch.to.y} />
        )}
      </svg>
    </div>
  );
});

import { create } from 'zustand';
import {
  addComponent as addToCircuit,
  connect as connectInCircuit,
  createCircuit,
  disconnect,
  findComponent,
  fragmentOf,
  pasteFragment,
  moveComponent,
  removeComponent,
  setDelay as setDelayIn,
  setHold as setHoldIn,
  setGateInputs as setGateInputsIn,
  setTimer,
  structureKey,
  swapGate as swapGateIn,
} from '../engine';
import type { Circuit, Fragment, ComponentKind, Inputs, PinRef, SimulationResult, TimerConfig } from '../engine';
import { DEFAULT_PUSH_HOLD, clampHold } from '../engine';
import { addMachine, deleteMachine, settleRun, tick as tickRun } from '../game/runtime';
import type { DelayState, Project } from '../game/runtime';
import { machineFitError, machineFits, nearestFreeSpot, placeError, rockAllowed, syncPorts, wireError } from '../game/underground';
import {
  createWorld,
  isRock,
  machineAbove,
  setRock,
  findMachine,
  initialWorldState,
  canHoldCrate,
  isEmptyCell,
  machineAt,
  crateAt,
  moveCrate,
  moveMachine,
  placeCrate,
  removeAt,
  removeCrate,
  rotateMachine,
  setCrateValue,
  setMachineConfig,
  setWall,
  cellKey,
} from '../world';
import { groupId, groupParts, itemType, moveGroupBy } from '../game/selection';
import type { Cell, MachineConfig, MachineKind, WorldLayout, WorldState } from '../world';
import { LOGIC_CELL, cellAt, occupancy, pinPosition, portOrigin } from '../ui/geometry';
import type { Point } from '../ui/geometry';
import type { LevelDef } from '../campaign/levels';
import { checkStep, startCheck } from '../campaign/check';
import type { Check } from '../campaign/check';

const HISTORY_LIMIT = 500;
/** Kolejne drobne zmiany tego samego elementu (np. strzałkami) w tym czasie dają jeden wpis historii. */
const COALESCE_MS = 1000;

export type Selection = { type: 'component' | 'wire' | 'machine' | 'crate'; id: string } | null;

/** Prędkość świata (krotność normalnej). */
export type Speed = 0.5 | 1 | 2;

/** Narzędzie świata: zaznaczanie, stawianie maszyny, pojemnika albo ściany, gumka. */
export type WorldTool = 'select' | MachineKind | 'CRATE' | 'WALL' | 'ERASE';

/** Część świata brana z przybornika do ręki. */
export type WorldPart = MachineKind | 'CRATE';

/** Narzędzie podziemia: zaznaczanie, malowanie skały, gumka skał i nożyk do przecinania przewodów. */
export type BoardTool = 'select' | 'ROCK' | 'UNROCK' | 'KNIFE';

/** Warstwa widoczna w trybie warstw: powierzchnia (świat) albo podziemie (logika). */
export type Layer = 'surface' | 'underground';

/** Krótki komunikat dla użytkownika (klucz tłumaczenia `notice.*`), np. gdy przewód nie przejdzie przez skałę. */
export type NoticeKey = 'rock' | 'occupied' | 'machine' | 'outside' | 'logicBelow' | 'wireCut' | 'noRoom' | 'rockBlocked' | 'levelLocked' | 'levelLimit';

/**
 * Miejsce komunikatu: pole, na którym plansza pokaże znak (podziemie: lewy górny róg pola
 * w jednostkach planszy; powierzchnia: pole świata).
 */
export interface NoticeSpot {
  layer: Layer;
  x: number;
  y: number;
}

/** Komunikat: klucz, chwila (odróżnia powtórzenia), i pole ze znakiem. */
export interface Notice {
  key: NoticeKey;
  at: number;
  where?: NoticeSpot;
}

/** Klocek logiki do postawienia. */
export interface PlacingItem {
  kind: ComponentKind;
}

interface SandboxState {
  circuit: Circuit;
  world: WorldLayout;
  /** Stan przełączników. Celowo poza historią: przełączanie to nie edycja układu. */
  inputs: Inputs;
  /** Wciśnięte przyciski w podziemiu: ile kroków świata jeszcze dają 1 (poza historią, jak przełączniki). */
  pushes: Record<string, number>;
  /** Stan przebiegu świata (skrzynki w ruchu, wysunięte tłoki...). */
  run: WorldState;
  sim: SimulationResult;
  /** Kolejki opóźniaczy w bieżącym przebiegu. */
  delays: DelayState;
  running: boolean;
  speed: Speed;
  past: Project[];
  future: Project[];
  selection: Selection;
  dragStart: Project | null;
  lastEdit: { key: string; at: number } | null;
  worldTool: WorldTool;
  /** Kolor nowo stawianych pojemników. */
  crateTemplate: number;
  boardTool: BoardTool;
  /** Klocek logiki wzięty z przybornika „do ręki”: kliknięcie pola na planszy go stawia. */
  placing: PlacingItem | null;
  /** Seria stawiania: część zostaje w ręce po postawieniu (klocek albo maszyna). */
  keepPlacing: boolean;
  /** Ostatnio brane części (najnowsza pierwsza, najwyżej 4), osobno dla każdego piętra. */
  recent: { surface: WorldPart[]; underground: PlacingItem[] };
  /**
   * Część świata przeciągana teraz z przybornika i pole pod palcem (null: poza światem).
   * Duch na planszy pokazuje ją zamiast części wybranej w ręce. Bez historii i bez zapisu.
   */
  toolDrag: { part: WorldPart; cell: Cell | null } | null;
  layer: Layer;
  /**
   * Zaznaczenie wielu rzeczy (ramka, Shift+klik): klocki logiki i rzeczy ze świata (maszyna zamiast
   * swojego portu). Pojedyncze zaznaczenie zostaje w `selection`.
   */
  multi: string[];
  /** Skopiowany fragment układu (Ctrl+C). */
  clipboard: Fragment | null;
  /** Ostatni komunikat (znika sam po chwili; `at` odróżnia powtórzenia). */
  notice: Notice | null;
  /** Otwarty poziom kampanii (null: sandbox). W poziomie świat jest nieruchomy, użytkownik zmienia tylko logikę. */
  level: LevelDef | null;
  /** Postęp zadania poziomu w bieżącym biegu (null: sandbox). */
  check: Check | null;

  addComponent: (kind: ComponentKind, x: number, y: number) => string;
  /** Otwiera sandbox albo poziom kampanii z podanym projektem (historia od nowa). */
  openProject: (project: Project, inputs: Inputs, level: LevelDef | null) => void;
  /** Wczytuje zapisany projekt (autozapis), bez wpisu w historii. */
  loadProject: (project: Project, inputs: Inputs) => void;
  setTimer: (id: string, timer: TimerConfig) => void;
  setDelay: (id: string, steps: number) => void;
  /** Czas wciśnięcia przycisku w podziemiu (kroki świata). */
  setPushHold: (id: string, steps: number) => void;
  /** Liczba wejść bramki AND/OR (2-4). */
  setGateInputs: (id: string, inputs: number) => void;
  /** Zamienia rodzaj bramki; zwraca false, gdy się nie da (np. brak miejsca). */
  swapGate: (id: string, kind: ComponentKind) => boolean;
  setBoardTool: (tool: BoardTool) => void;
  /** Bierze klocek do ręki (albo odkłada, gdy null); zdejmuje inne narzędzia. */
  setPlacing: (item: PlacingItem | null, keep?: boolean) => void;
  /** Bierze część świata do ręki na powierzchni (`keep`: seria stawiania). */
  takeWorldPart: (part: WorldPart, keep?: boolean) => void;
  /** Gumka w podziemiu: zdejmuje skałę albo klocek z pola (bez portów maszyn). */
  eraseLogic: (point: Point, live?: boolean) => void;
  /** Maluje albo zdejmuje skałę na polu podziemia (w jednostkach planszy). */
  paintRock: (point: Point, rock: boolean, live?: boolean) => void;
  setLayer: (layer: Layer) => void;
  setMulti: (ids: string[]) => void;
  /** Shift+klik: dodaje rzecz (klocek, maszynę, pojemnik) do zaznaczenia albo ją z niego usuwa. */
  toggleMulti: (id: string) => void;
  /**
   * Przesuwa grupę o (dx, dy) pól podziemia (z rzeczami ze świata: o wielokrotność pola świata);
   * `live` w trakcie przeciągania. Zwraca, czy się udało.
   */
  moveGroup: (dx: number, dy: number, live?: boolean) => boolean;
  copySelection: () => void;
  /** Wkleja schowek obok oryginału; nowe klocki stają się zaznaczeniem. */
  paste: () => void;
  duplicate: () => void;
  showNotice: (key: NoticeKey, where?: NoticeSpot) => void;
  clearNotice: () => void;
  connect: (from: PinRef, to: PinRef) => boolean;
  /** Usuwa kilka przewodów naraz (nożyk), jednym wpisem historii. */
  removeWires: (ids: string[]) => void;
  removeSelected: () => void;
  moveComponentTo: (id: string, x: number, y: number) => void;
  /** Klocek przeciągnięty na pole, na które nie wolno: pokazuje znak, dlaczego (nic nie przesuwa). */
  explainMove: (id: string, x: number, y: number) => void;
  /** Przeciąganie i malowanie: jeden wpis w historii na cały ruch, a nie na każdy piksel. */
  beginDrag: () => void;
  dragTo: (id: string, x: number, y: number) => void;
  endDrag: () => void;
  toggleSwitch: (id: string) => void;
  /** Wciska przycisk w podziemiu: daje 1 od razu i przez jego czas wciśnięcia (w krokach świata). */
  pressPush: (id: string) => void;
  select: (selection: Selection) => void;
  undo: () => void;
  redo: () => void;
  resetSimulation: () => void;
  clear: () => void;

  setWorldTool: (tool: WorldTool) => void;
  setToolDrag: (drag: { part: WorldPart; cell: Cell | null } | null) => void;
  /** Używa bieżącego narzędzia na polu. `live`: w trakcie przeciągania (bez osobnego wpisu historii). */
  applyTool: (cell: Cell, live?: boolean) => void;
  /** Przesuwa zaznaczoną maszynę albo pojemnik na inne pole. */
  dragWorldItem: (cell: Cell) => void;
  /**
   * Maszyna albo pojemnik przeciągnięty na pole, na które nie wolno: pokazuje znak, dlaczego.
   * Zwraca powód ('logicBelow': pod polem leżą klocki logiki; 'wireCut': przewody maszyny przeszłyby
   * przez skałę; 'occupied': pole zajęte) albo null, gdy wolno.
   */
  explainWorldMove: (cell: Cell) => NoticeKey | null;
  nudgeWorldItem: (dx: number, dy: number) => void;
  rotateSelected: () => void;
  setCrateTemplate: (value: number) => void;
  /** Zmienia liczbę na pojemniku ustawionego na starcie. */
  setCrateValue: (id: string, value: number) => void;
  setMachineConfig: (id: string, config: MachineConfig) => void;

  play: () => void;
  pause: () => void;
  stepOnce: () => void;
  tick: () => void;
  setSpeed: (speed: Speed) => void;
}

/** Przycisk w podziemiu poza biegiem: czas wciśnięcia liczony jak bieg z prędkością 1× (3 kroki na sekundę). */
const IDLE_TICKS_PER_SECOND = 3;
/** Odliczanie puszczenia przycisków poza biegiem (id przycisku -> timer). */
const pushTimers = new Map<string, number>();

/** Wejścia bez wciśnięcia przycisków z `pushes` (puszczone: dają 0). */
function releasePushes(inputs: Inputs, pushes: Record<string, number>): Inputs {
  const ids = Object.keys(pushes);
  if (ids.length === 0) return inputs;
  const next = { ...inputs };
  for (const id of ids) next[id] = false;
  return next;
}

function validSelection(selection: Selection, project: Project): Selection {
  if (!selection) return null;
  const { circuit, world } = project;
  const exists =
    selection.type === 'component'
      ? findComponent(circuit, selection.id) !== undefined
      : selection.type === 'wire'
        ? circuit.wires.some((w) => w.id === selection.id)
        : selection.type === 'machine'
          ? findMachine(world, selection.id) !== undefined
          : world.crates.some((c) => c.id === selection.id);
  return exists ? selection : null;
}

/**
 * Czy klocki i przewody autora poziomu zostały nietknięte: żaden nie zniknął ani się nie przesunął,
 * a do wejść klocków autora (poza portami maszyn) nie dochodzi nowy przewód. Z ich wyjść wolno
 * prowadzić własne przewody.
 */
/** Czy użytkownik postawił więcej klocków danego rodzaju, niż pozwala poziom. */
function overLimit(level: LevelDef, next: Circuit): boolean {
  if (!level.limits) return false;
  const author = new Set(level.project.circuit.components.map((c) => c.id));
  return Object.entries(level.limits).some(
    ([kind, max]) => next.components.filter((c) => c.kind === kind && !author.has(c.id)).length > max,
  );
}

function authorIntact(start: Circuit, next: Circuit): boolean {
  if (start === next) return true;
  const byId = new Map(next.components.map((c) => [c.id, c]));
  for (const c of start.components) {
    const now = byId.get(c.id);
    if (!now || JSON.stringify(now) !== JSON.stringify(c)) return false;
  }
  const wires = new Set(next.wires.map((w) => `${w.id}|${w.from.componentId}:${w.from.pin}|${w.to.componentId}:${w.to.pin}`));
  for (const w of start.wires) {
    if (!wires.has(`${w.id}|${w.from.componentId}:${w.from.pin}|${w.to.componentId}:${w.to.pin}`)) return false;
  }
  const startIds = new Set(start.wires.map((w) => w.id));
  const fixedGates = new Set(start.components.filter((c) => !c.machineId).map((c) => c.id));
  return next.wires.every((w) => startIds.has(w.id) || !fixedGates.has(w.to.componentId));
}

const emptyCircuit = createCircuit();
const emptyWorld = createWorld();
const emptyRun = initialWorldState(emptyWorld);

/**
 * Nowy bieg z przypadkowym ziarnem losowania: doki za każdym razem wydają inne pojemniki
 * (krok świata zostaje powtarzalny dla danego ziarna).
 */
function freshRun(world: WorldLayout): WorldState {
  return initialWorldState(world, Math.floor(Math.random() * 0x7fffffff));
}

export const useSandbox = create<SandboxState>()((set, get) => {
  const project = (): Project => ({ circuit: get().circuit, world: get().world });
  const notice = (key: NoticeKey, where?: NoticeSpot) => {
    set({ notice: { key, at: Date.now(), ...(where ? { where } : {}) } });
  };
  /** Pole podziemia zawierające punkt (w jednostkach planszy). */
  const spot = (p: Point): NoticeSpot => ({
    layer: 'underground',
    x: cellAt(p).x * LOGIC_CELL,
    y: cellAt(p).y * LOGIC_CELL,
  });
  const surfaceSpot = (cell: Cell): NoticeSpot => ({ layer: 'surface', x: cell.x, y: cell.y });

  /** Zadanie „dok ma działać sam”: ręczna zmiana wejścia zeruje licznik zadania. */
  const handsOn = (): Partial<SandboxState> => {
    const { level } = get();
    return level?.goal.type === 'deliver' && level.goal.handsOff ? { check: startCheck(level.goal) } : {};
  };

  /**
   * Ustawia nową wersję projektu.
   * - `history: 'push'` dodaje wpis do historii, `'live'` nie (przeciąganie, które zapisze `endDrag`).
   * - Zmiana świata zatrzymuje przebieg i wraca do stanu startowego.
   * - Symulacja liczy się od nowa tylko wtedy, gdy zmieniło się coś poza położeniem elementów.
   */
  const apply = (
    next: Project,
    options: {
      history?: 'push' | 'live';
      selection?: Selection;
      inputs?: Inputs;
      coalesce?: string;
    } = {},
  ) => {
    const s = get();
    if (next.circuit === s.circuit && next.world === s.world && options.inputs === undefined) return;

    const worldChanged = next.world !== s.world;
    // W poziomie kampanii świat i klocki autora (układ pokazowy) są zablokowane.
    if (s.level && (worldChanged || !authorIntact(s.level.project.circuit, next.circuit))) {
      if (options.history !== 'live') notice('levelLocked');
      return;
    }
    // Poziom „Zbuduj…”: najwyżej tyle klocków danego rodzaju, ile podaje poziom.
    if (s.level && overLimit(s.level, next.circuit)) {
      if (options.history !== 'live') notice('levelLimit');
      return;
    }
    // Porty stoją pod swoimi maszynami: po każdej zmianie świata ich położenie jest wyrównywane.
    if (worldChanged) next = { ...next, circuit: syncPorts(next.circuit, next.world) };
    const inputs = options.inputs ?? s.inputs;
    const run = worldChanged ? freshRun(next.world) : s.run;
    const delays = worldChanged ? {} : s.delays;
    const needsSettle =
      worldChanged || options.inputs !== undefined || structureKey(next.circuit) !== structureKey(s.circuit);

    let past = s.past;
    let lastEdit = s.lastEdit;
    if (options.history !== 'live') {
      const now = Date.now();
      const merge = options.coalesce !== undefined && lastEdit?.key === options.coalesce && now - lastEdit.at < COALESCE_MS;
      if (!merge) past = [...s.past, project()].slice(-HISTORY_LIMIT);
      lastEdit = options.coalesce !== undefined ? { key: options.coalesce, at: now } : null;
    }

    set({
      circuit: next.circuit,
      world: next.world,
      inputs,
      run,
      delays,
      running: worldChanged ? false : s.running,
      sim: needsSettle ? settleRun(next, run, inputs, s.sim.values, delays) : s.sim,
      past,
      future: options.history === 'live' ? s.future : [],
      lastEdit,
      selection: options.selection === undefined ? s.selection : options.selection,
    });
  };

  /** Przywraca wersję projektu z historii (cofnij / ponów). */
  const restore = (next: Project, past: Project[], future: Project[]) => {
    const s = get();
    const worldChanged = next.world !== s.world;
    const run = worldChanged ? freshRun(next.world) : s.run;
    const delays = worldChanged ? {} : s.delays;
    set({
      circuit: next.circuit,
      world: next.world,
      past,
      future,
      run,
      delays,
      running: worldChanged ? false : s.running,
      dragStart: null,
      lastEdit: null,
      selection: validSelection(s.selection, next),
      multi: s.multi.filter((id) => itemType(next, id) !== null),
      sim: settleRun(next, run, s.inputs, s.sim.values, delays),
    });
  };

  /**
   * Dociąga świeżo dodany klocek do pola siatki; gdy pole jest zajęte (skała, inny klocek,
   * maszyna nad nim), przenosi go na najbliższe wolne. Null, gdy na planszy nie ma miejsca.
   */
  const placeOnGrid = (result: { circuit: Circuit; id: string }): { circuit: Circuit; id: string } | null => {
    const c = findComponent(result.circuit, result.id)!;
    const at = { x: cellAt(c).x * LOGIC_CELL, y: cellAt(c).y * LOGIC_CELL };
    const world = get().world;
    const free = placeError(result.circuit, world, c, at) ? nearestFreeSpot(result.circuit, world, c, at) : at;
    if (!free) {
      notice('noRoom', spot(at));
      return null;
    }
    return { circuit: moveComponent(result.circuit, c.id, free.x, free.y), id: result.id };
  };

  /**
   * Obwód z klockiem `id` przesuniętym na pole zawierające punkt (x, y), albo null, gdy nie wolno:
   * port maszyny, pole zajęte, skała, przewód zerwany przez skałę.
   * `quiet`: bez komunikatu (w trakcie przeciągania).
   */
  const canMoveTo = (id: string, x: number, y: number, quiet = false): Circuit | null => {
    const { circuit, world } = get();
    const c = findComponent(circuit, id);
    if (!c || c.machineId) return null;
    const at = { x: cellAt({ x, y }).x * LOGIC_CELL, y: cellAt({ x, y }).y * LOGIC_CELL };
    if (at.x === c.x && at.y === c.y) return circuit;
    const error = placeError(circuit, world, c, at);
    if (error) {
      if (!quiet) notice(error, spot(at));
      return null;
    }
    const moved = moveComponent(circuit, id, at.x, at.y);
    if (
      moved.wires.some(
        (w) => (w.from.componentId === id || w.to.componentId === id) && wireError(moved, world, w.from, w.to),
      )
    ) {
      if (!quiet) notice('rock', spot(at));
      return null;
    }
    return moved;
  };

  const placeMachineAt = (kind: MachineKind, cell: Cell, live: boolean) => {
    // Zajęte pole świata (maszyna, ściana, pojemnik): znak na tym polu.
    if (!isEmptyCell(get().world, cell)) {
      notice('occupied', surfaceSpot(cell));
      return;
    }
    if (!machineFits(project(), cell)) {
      notice('logicBelow', surfaceSpot(cell));
      return;
    }
    const result = addMachine(project(), kind, cell, 'E', () => portOrigin(cell));
    if (!result) return;
    apply(result.project, {
      history: live ? 'live' : 'push',
      selection: { type: 'machine', id: result.machineId },
    });
    // Po postawieniu maszyny narzędziem staje się zaznaczanie: od razu można ją obrócić albo przesunąć.
    // W serii stawiania maszyna zostaje w ręce.
    if (!get().keepPlacing) set({ worldTool: 'select' });
  };

  return {
    circuit: emptyCircuit,
    world: emptyWorld,
    inputs: {},
    pushes: {},
    run: emptyRun,
    sim: settleRun({ circuit: emptyCircuit, world: emptyWorld }, emptyRun, {}),
    delays: {},
    running: false,
    speed: 1,
    past: [],
    future: [],
    selection: null,
    dragStart: null,
    lastEdit: null,
    worldTool: 'select',
    crateTemplate: 0,
    boardTool: 'select',
    placing: null,
    keepPlacing: false,
    recent: { surface: [], underground: [] },
    toolDrag: null,
    layer: 'surface',
    notice: null,
    level: null,
    check: null,
    multi: [],
    clipboard: null,

    setTimer: (id, timer) => {
      apply({ ...project(), circuit: setTimer(get().circuit, id, timer) }, { coalesce: `timer:${id}` });
    },

    setDelay: (id, steps) => {
      apply({ ...project(), circuit: setDelayIn(get().circuit, id, steps) }, { coalesce: `delay:${id}` });
    },

    setPushHold: (id, steps) => {
      apply({ ...project(), circuit: setHoldIn(get().circuit, id, steps) }, { coalesce: `hold:${id}` });
    },

    setGateInputs: (id, inputs) => {
      const changed = setGateInputsIn(get().circuit, id, inputs);
      const c = findComponent(changed, id);
      // Bramka z 3-4 wejściami jest wyższa: musi się zmieścić w miejscu, w którym stoi.
      if (c && placeError(changed, get().world, c, c)) {
        notice('noRoom', spot(c));
        return;
      }
      apply({ ...project(), circuit: changed }, { coalesce: `inputs:${id}` });
    },

    swapGate: (id, kind) => {
      const changed = swapGateIn(get().circuit, id, kind);
      if (changed === get().circuit) return false;
      const c = findComponent(changed, id)!;
      if (placeError(changed, get().world, c, c)) {
        notice('noRoom', spot(c));
        return false;
      }
      apply({ ...project(), circuit: changed }, { selection: { type: 'component', id } });
      return true;
    },

    setBoardTool: (boardTool) => set({ boardTool, placing: null, keepPlacing: false }),

    setPlacing: (placing, keep = false) => {
      if (!placing) {
        set({ placing: null, keepPlacing: false });
        return;
      }
      const { recent } = get();
      set({
        placing,
        keepPlacing: keep,
        boardTool: 'select',
        worldTool: 'select',
        layer: 'underground',
        recent: { ...recent, underground: [placing, ...recent.underground.filter((a) => a.kind !== placing.kind)].slice(0, 4) },
      });
    },

    takeWorldPart: (part, keep = false) => {
      const { recent } = get();
      set({
        worldTool: part,
        placing: null,
        keepPlacing: keep,
        layer: 'surface',
        recent: { ...recent, surface: [part, ...recent.surface.filter((p) => p !== part)].slice(0, 4) },
      });
    },

    eraseLogic: (point, live = false) => {
      const { circuit, world } = get();
      const cell = cellAt(point);
      // Najpierw klocek na tym polu (porty maszyn zostają), potem skała.
      const owner = occupancy(circuit).get(cellKey(cell));
      if (owner) {
        const c = findComponent(circuit, owner);
        if (!c || c.machineId) return;
        apply({ ...project(), circuit: removeComponent(circuit, owner) }, { history: live ? 'live' : 'push', selection: null });
        return;
      }
      if (isRock(world, cell)) apply({ ...project(), world: setRock(world, cell, false) }, { history: live ? 'live' : 'push' });
    },

    paintRock: (point, rock, live = false) => {
      const cell = cellAt(point);
      const world = get().world;
      if (isRock(world, cell) === rock) return;
      if (rock && !rockAllowed(project(), cell)) {
        if (!live) notice('rockBlocked', spot(point));
        return;
      }
      if (rock && machineAbove(world, cell)) {
        if (!live) notice('machine', spot(point));
        return;
      }
      apply({ ...project(), world: setRock(world, cell, rock) }, { history: live ? 'live' : 'push' });
    },

    setLayer: (layer) => set({ layer }),

    setMulti: (raw) => {
      const p = project();
      const ids = [...new Set(raw.map((id) => groupId(p, id)))].filter((id) => itemType(p, id) !== null);
      const one = ids.length === 1 ? itemType(p, ids[0]) : null;
      set({ multi: ids, selection: one ? { type: one, id: ids[0] } : get().selection });
    },

    toggleMulti: (raw) => {
      const { multi, selection } = get();
      const p = project();
      const id = groupId(p, raw);
      // Pierwszy Shift+klik zaczyna od rzeczy zaznaczonej zwykłym kliknięciem.
      const first = selection && selection.type !== 'wire' ? groupId(p, selection.id) : null;
      const base = multi.length === 0 && first && first !== id ? [first] : multi;
      set({ multi: base.includes(id) ? base.filter((x) => x !== id) : [...base, id] });
    },

    moveGroup: (dx, dy, live = false) => {
      const multi = get().multi;
      const result = moveGroupBy(project(), multi, dx, dy);
      if ('error' in result) {
        if (!live) {
          const key = result.error === 'outside' || result.error === 'machine' ? 'occupied' : result.error;
          notice(key, result.cell ? surfaceSpot(result.cell) : result.point ? spot(result.point) : undefined);
        }
        return false;
      }
      if (live) apply(result.project, { history: 'live' });
      else apply(result.project, { coalesce: `group:${multi.join(',')}` });
      return true;
    },

    copySelection: () => {
      const { circuit, multi, selection } = get();
      // Kopiuje się tylko logika (rzeczy ze świata w grupie zostają na miejscu).
      const ids =
        multi.length > 0 ? multi.filter((id) => findComponent(circuit, id)) : selection?.type === 'component' ? [selection.id] : [];
      const fragment = fragmentOf(circuit, ids);
      const components = fragment.components.filter((c) => !c.machineId);
      if (components.length > 0) set({ clipboard: { ...fragment, components } });
    },

    paste: () => {
      const { clipboard, world } = get();
      if (!clipboard || clipboard.components.length === 0) return;
      // Szukanie przesunięcia, przy którym cała kopia mieści się na wolnych polach (najpierw w prawo i w dół).
      for (let ring = 1; ring < 30; ring++) {
        const offsets: [number, number][] = [
          [ring, 0],
          [0, ring],
          [ring, ring],
          [-ring, 0],
          [0, -ring],
        ];
        for (const [ox, oy] of offsets) {
          const result = pasteFragment(get().circuit, clipboard, ox * LOGIC_CELL, oy * LOGIC_CELL);
          const fits = result.ids.every((id) => {
            const c = findComponent(result.circuit, id)!;
            const rest: Circuit = { ...result.circuit, components: result.circuit.components.filter((x) => x.id !== id) };
            return !placeError(rest, world, c, c);
          });
          const wiresOk = result.circuit.wires.every((w) => !wireError(result.circuit, world, w.from, w.to));
          if (fits && wiresOk) {
            apply({ ...project(), circuit: result.circuit }, { selection: null });
            set({ multi: result.ids });
            return;
          }
        }
      }
      notice('noRoom');
    },

    duplicate: () => {
      get().copySelection();
      get().paste();
    },

    showNotice: (key, where) => notice(key, where),
    clearNotice: () => set({ notice: null }),

    addComponent: (kind, x, y) => {
      const result = placeOnGrid(addToCircuit(get().circuit, kind, x, y));
      if (!result) return '';
      apply({ ...project(), circuit: result.circuit }, { selection: { type: 'component', id: result.id } });
      return result.id;
    },

    openProject: (loaded, saved, level) => {
      set({ level, layer: level ? 'underground' : get().layer, worldTool: 'select', boardTool: 'select', placing: null, notice: null });
      get().loadProject(loaded, saved);
    },

    loadProject: (loaded, saved) => {
      // Przycisk w podziemiu po wczytaniu jest puszczony (wciśnięcie trwa tylko w przebiegu).
      const inputs = releasePushes(
        saved,
        Object.fromEntries(loaded.circuit.components.filter((c) => c.kind === 'PUSH').map((c) => [c.id, 0])),
      );
      const run = freshRun(loaded.world);
      set({
        circuit: loaded.circuit,
        world: loaded.world,
        inputs,
        pushes: {},
        run,
        delays: {},
        running: false,
        past: [],
        future: [],
        selection: null,
        multi: [],
        sim: settleRun(loaded, run, inputs),
        check: get().level ? startCheck(get().level!.goal) : null,
      });
    },

    connect: (from, to) => {
      const result = connectInCircuit(get().circuit, from, to);
      if (!result.ok) return false;
      // Przewód nie przejdzie przez skałę: piny muszą leżeć w tym samym obszarze podziemia.
      if (wireError(get().circuit, get().world, from, to)) {
        // Znak na pinie, do którego przewód nie dojdzie.
        const target = findComponent(get().circuit, to.componentId);
        notice('rock', target ? spot(pinPosition(target, 'in', to.pin)) : undefined);
        return false;
      }
      apply({ ...project(), circuit: result.circuit });
      return true;
    },

    removeWires: (ids) => {
      const circuit = get().circuit;
      const next = { ...circuit, wires: circuit.wires.filter((w) => !ids.includes(w.id)) };
      if (next.wires.length === circuit.wires.length) return;
      apply({ ...project(), circuit: next }, { selection: validSelection(get().selection, { ...project(), circuit: next }) });
    },

    removeSelected: () => {
      const { selection, circuit, world, multi } = get();
      if (multi.length > 0) {
        // Grupa: maszyny znikają razem ze swoimi klockami w podziemiu.
        let next: Project = project();
        const parts = groupParts(next, multi);
        for (const c of parts.components) next = { ...next, circuit: removeComponent(next.circuit, c.id) };
        for (const m of parts.machines) next = deleteMachine(next, m.id);
        for (const c of parts.crates) next = { ...next, world: removeCrate(next.world, c.id) };
        set({ multi: [], dragStart: null });
        apply(next, { selection: null });
        return;
      }
      if (!selection) return;
      let next: Project = project();
      switch (selection.type) {
        case 'component': {
          // Portu maszyny nie usuwa się z planszy: znika razem z maszyną w świecie.
          if (findComponent(circuit, selection.id)?.machineId) return;
          next = { ...next, circuit: removeComponent(circuit, selection.id) };
          break;
        }
        case 'wire':
          next = { ...next, circuit: disconnect(circuit, selection.id) };
          break;
        case 'machine':
          next = deleteMachine(next, selection.id);
          break;
        case 'crate':
          next = { ...next, world: removeCrate(world, selection.id) };
          break;
      }
      set({ dragStart: null });
      apply(next, { selection: null });
    },

    explainMove: (id, x, y) => {
      canMoveTo(id, x, y);
    },

    moveComponentTo: (id, x, y) => {
      const target = canMoveTo(id, x, y);
      if (!target) return;
      apply({ ...project(), circuit: target }, { coalesce: `move:${id}` });
    },

    beginDrag: () => {
      set({ dragStart: project(), lastEdit: null });
    },

    dragTo: (id, x, y) => {
      const moved = canMoveTo(id, x, y, true);
      if (moved && moved !== get().circuit) set({ circuit: moved });
    },

    endDrag: () => {
      const { dragStart, circuit, world, past } = get();
      if (dragStart && (dragStart.circuit !== circuit || dragStart.world !== world)) {
        set({ past: [...past, dragStart].slice(-HISTORY_LIMIT), future: [], dragStart: null });
      } else {
        set({ dragStart: null });
      }
    },

    toggleSwitch: (id) => {
      const { circuit, inputs } = get();
      if (findComponent(circuit, id)?.kind !== 'SWITCH') return;
      const nextInputs = { ...inputs, [id]: !inputs[id] };
      const { run, sim, delays } = get();
      set({ inputs: nextInputs, sim: settleRun(project(), run, nextInputs, sim.values, delays), ...handsOn() });
    },

    pressPush: (id) => {
      const { circuit, inputs, pushes, run, sim, delays } = get();
      const c = findComponent(circuit, id);
      if (c?.kind !== 'PUSH') return;
      // Ponowne wciśnięcie w trakcie liczy czas od nowa.
      const nextInputs = { ...inputs, [id]: true };
      const hold = clampHold(c.hold ?? DEFAULT_PUSH_HOLD);
      set({
        inputs: nextInputs,
        pushes: { ...pushes, [id]: hold },
        sim: settleRun(project(), run, nextInputs, sim.values, delays),
        ...handsOn(),
      });
      // Bez uruchomionego biegu przycisk puszcza się sam po czasie wciśnięcia (do testowania układu
      // bez „Start”); w biegu puszczają go kroki świata.
      if (typeof window === 'undefined') return;
      window.clearTimeout(pushTimers.get(id));
      pushTimers.set(
        id,
        window.setTimeout(() => {
          pushTimers.delete(id);
          const s = get();
          if (s.running || !(id in s.pushes)) return;
          const rest = Object.fromEntries(Object.entries(s.pushes).filter(([k]) => k !== id));
          const inputs = { ...s.inputs, [id]: false };
          set({ inputs, pushes: rest, sim: settleRun(project(), s.run, inputs, s.sim.values, s.delays) });
        }, (hold * 1000) / IDLE_TICKS_PER_SECOND),
      );
    },

    select: (selection) => set({ selection, multi: [] }),

    undo: () => {
      const { past, future } = get();
      if (past.length === 0) return;
      restore(past[past.length - 1], past.slice(0, -1), [project(), ...future]);
    },

    redo: () => {
      const { past, future } = get();
      if (future.length === 0) return;
      const [next, ...rest] = future;
      restore(next, [...past, project()].slice(-HISTORY_LIMIT), rest);
    },

    /** Zatrzymuje przebieg, ustawia świat jak na starcie i zeruje pamięć układu. */
    resetSimulation: () => {
      const { world } = get();
      const inputs = releasePushes(get().inputs, get().pushes);
      const run = freshRun(world);
      const { level } = get();
      set({ running: false, run, delays: {}, inputs, pushes: {}, sim: settleRun(project(), run, inputs), check: level ? startCheck(level.goal) : null });
    },

    /** Czyści obie plansze. Liczniki id zostają, więc nowe elementy nie odziedziczą starych stanów. */
    clear: () => {
      const { circuit, world, level } = get();
      set({ dragStart: null, multi: [], pushes: {} });
      // W poziomie „Wyczyść” wraca do logiki ze startu poziomu (świat zostaje).
      if (level) {
        apply({ circuit: { ...level.project.circuit, nextId: Math.max(level.project.circuit.nextId, circuit.nextId) }, world }, { selection: null, inputs: {} });
        return;
      }
      apply(
        {
          circuit: { ...createCircuit(), nextId: circuit.nextId },
          world: { ...createWorld(world.width, world.height), nextId: world.nextId },
        },
        { selection: null, inputs: {} },
      );
    },

    setWorldTool: (worldTool) => set({ worldTool, placing: null, keepPlacing: false }),
    setToolDrag: (toolDrag) => set({ toolDrag }),

    applyTool: (cell, live = false) => {
      const { worldTool, world } = get();
      const history = live ? 'live' : 'push';
      switch (worldTool) {
        case 'select': {
          const machine = machineAt(world, cell);
          // Pojemnik jest szukany tam, gdzie jest teraz (w przebiegu mógł odjechać). Zaznaczyć da się
          // tylko pojemnik z układu, a nie wydany przez dok w trakcie przebiegu.
          const moving = crateAt(get().run.crates, cell);
          const crate = moving && world.crates.some((c) => c.id === moving.id) ? moving : undefined;
          set({
            selection: crate ? { type: 'crate', id: crate.id } : machine ? { type: 'machine', id: machine.id } : null,
          });
          return;
        }
        case 'CRATE': {
          const placed = placeCrate(world, cell, get().crateTemplate);
          if (placed) apply({ ...project(), world: placed.layout }, { history });
          return;
        }
        case 'WALL':
          apply({ ...project(), world: setWall(world, cell, true) }, { history });
          return;
        case 'ERASE': {
          const removed = removeAt(world, cell);
          const next = removed.machineId ? deleteMachine(project(), removed.machineId) : { ...project(), world: removed.layout };
          apply(next, { history, selection: validSelection(get().selection, next) });
          return;
        }
        default:
          placeMachineAt(worldTool, cell, live);
      }
    },

    explainWorldMove: (cell) => {
      const { selection, world } = get();
      if (selection?.type === 'machine') {
        const m = findMachine(world, selection.id);
        if (!m || (m.x === cell.x && m.y === cell.y)) return null;
        if (!isEmptyCell(world, cell)) {
          notice('occupied', surfaceSpot(cell));
          return 'occupied';
        }
        const why = machineFitError(project(), cell, m.id);
        if (why) {
          notice(why, surfaceSpot(cell));
          return why;
        }
      } else if (selection?.type === 'crate') {
        const c = world.crates.find((k) => k.id === selection.id);
        if (!c || (c.x === cell.x && c.y === cell.y)) return null;
        if (!canHoldCrate({ ...world, crates: world.crates.filter((k) => k.id !== c.id) }, cell)) {
          notice('occupied', surfaceSpot(cell));
          return 'occupied';
        }
      }
      return null;
    },

    dragWorldItem: (cell) => {
      const { selection, world } = get();
      if (selection?.type === 'machine') {
        // Maszyna przenosi swój port: pod nowym polem nie może być skały ani innych klocków.
        if (!machineFits(project(), cell, selection.id)) return;
        apply({ ...project(), world: moveMachine(world, selection.id, cell) }, { history: 'live' });
      } else if (selection?.type === 'crate') {
        apply({ ...project(), world: moveCrate(world, selection.id, cell) }, { history: 'live' });
      }
    },

    nudgeWorldItem: (dx, dy) => {
      const { selection, world } = get();
      if (selection?.type === 'machine') {
        const m = findMachine(world, selection.id);
        if (!m) return;
        const cell = { x: m.x + dx, y: m.y + dy };
        const why = machineFitError(project(), cell, m.id);
        if (why) {
          notice(why, surfaceSpot(cell));
          return;
        }
        apply({ ...project(), world: moveMachine(world, m.id, cell) }, { coalesce: `move:${m.id}` });
      } else if (selection?.type === 'crate') {
        const c = world.crates.find((k) => k.id === selection.id);
        if (!c) return;
        apply({ ...project(), world: moveCrate(world, c.id, { x: c.x + dx, y: c.y + dy }) }, { coalesce: `move:${c.id}` });
      }
    },

    rotateSelected: () => {
      const { selection, world } = get();
      if (selection?.type !== 'machine') return;
      apply({ ...project(), world: rotateMachine(world, selection.id) });
    },

    setCrateTemplate: (crateTemplate) => set({ crateTemplate }),

    setCrateValue: (id, value) => {
      apply({ ...project(), world: setCrateValue(get().world, id, value) }, { coalesce: `crate:${id}` });
    },

    setMachineConfig: (id, config) => {
      apply({ ...project(), world: setMachineConfig(get().world, id, config) }, { coalesce: `config:${id}` });
    },

    play: () => set({ running: true }),
    pause: () => set({ running: false }),

    stepOnce: () => {
      set({ running: false });
      get().tick();
    },

    tick: () => {
      const { run, sim, delays, pushes } = get();
      // Przyciski w podziemiu: ten krok świata jeszcze dostaje 1, a logika po nim już bez przycisków,
      // którym skończył się czas wciśnięcia.
      const left = Object.fromEntries(
        Object.entries(pushes)
          .filter(([, n]) => n > 1)
          .map(([id, n]) => [id, n - 1]),
      );
      const done = Object.fromEntries(Object.entries(pushes).filter(([, n]) => n <= 1));
      const inputs = releasePushes(get().inputs, done);
      const next = tickRun(project(), { world: run, sim, delays }, inputs);
      const { level, check } = get();
      set({
        run: next.world,
        sim: next.sim,
        inputs,
        pushes: left,
        delays: next.delays ?? {},
        check: level && check ? checkStep(level.goal, project(), next.world, inputs, check, next.delays) : check,
      });
    },

    setSpeed: (speed) => set({ speed }),
  };
});

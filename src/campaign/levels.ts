import { addComponent, connect, createCircuit, findPort, inKey, outKey } from '../engine';
import type { ComponentKind, Inputs } from '../engine';
import { addMachine } from '../game/runtime';
import type { Project } from '../game/runtime';
import { syncPorts } from '../game/underground';
import { LOGIC_CELL } from '../ui/geometry';
import { CRATE_BITS, cellKey, cellsUnder, createWorld, logicSize, placeCrate, setMachineConfig, setWall } from '../world';
import type { Dir, MachineConfig, MachineKind } from '../world';
import type { Case, Goal } from './check';

/**
 * Poziom kampanii: gotowy świat (maszyny stawia autor poziomu), skała w podziemiu z prostokątnymi
 * dziurami, układ pokazowy nowej bramki albo maszyny (elementy autora, nieruchome), klocki, których
 * użytkownik może użyć, i zadanie sprawdzane w trakcie biegu. Tytuł i opis zadania są
 * w tłumaczeniach (`levels.<id>.title`, `levels.<id>.goal`).
 */
export interface LevelDef {
  id: string;
  project: Project;
  logic: ComponentKind[];
  /** Dziura w skale na pracę użytkownika (pola podziemia), razem z portami maszyn. */
  work: Rect;
  /** Zadanie poziomu (sprawdzane po każdym kroku świata). */
  goal: Goal;
  /** Najwięcej klocków danego rodzaju, które może postawić użytkownik (poziomy „Zbuduj…”). */
  limits?: Partial<Record<ComponentKind, number>>;
}

/** Prostokąt pól podziemia. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Klocek układu pokazowego: rodzaj i pole (względem lewego górnego rogu układu). */
type DemoPart = [kind: ComponentKind, x: number, y: number];
/** Przewód układu pokazowego: z wyjścia klocka `from` do wejścia `pin` klocka `to` (numery z listy klocków). */
type DemoWire = [from: number, to: number, pin?: number];

interface Demo {
  w: number;
  h: number;
  parts: DemoPart[];
  wires: DemoWire[];
}

/** Odczyt elementów gotowego poziomu po znacznikach nadanych przy budowie. */
interface Resolver {
  /** Id klocka autora albo portu maszyny. */
  id: (tag: string) => string;
  /** Nazwa klocka autora (widoczna na planszy). */
  label: (tag: string) => string;
  /** Id portów wszystkich maszyn danego rodzaju, które nie należą do układów pokazowych. */
  ports: (kind: MachineKind) => string[];
}

/** Budowanie poziomu krok po kroku. */
class Layout {
  project: Project;
  private holes: Rect[] = [];
  /** Znacznik -> id maszyny albo klocka autora. */
  private tags: Record<string, { machine?: string; part?: string; name?: string }> = {};
  /** Maszyny układów pokazowych (pomijane w zadaniu). */
  private shown = new Set<string>();

  constructor(width: number, height: number) {
    this.project = { circuit: createCircuit(), world: createWorld(width, height) };
  }

  machine(kind: MachineKind, x: number, y: number, dir: Dir = 'E', config?: MachineConfig, tag?: string): this {
    // Położenie portu nie ma znaczenia: `done` ustawia porty pod maszynami.
    const placed = addMachine(this.project, kind, { x, y }, dir, () => ({ x: 0, y: 0 }));
    if (!placed) throw new Error(`poziom: pole ${x},${y} zajęte`);
    this.project = placed.project;
    if (config) this.project = { ...this.project, world: setMachineConfig(this.project.world, placed.machineId, config) };
    if (tag) this.tags[tag] = { machine: placed.machineId };
    return this;
  }

  /** Taśmy od `fromX` do `toX` w rzędzie `y`, wszystkie w kierunku `dir`. */
  belt(fromX: number, toX: number, y: number, dir: Dir = 'E'): this {
    for (let x = fromX; x <= toX; x++) this.machine('CONVEYOR', x, y, dir);
    return this;
  }

  crate(x: number, y: number, value = 0): this {
    const placed = placeCrate(this.project.world, { x, y }, value);
    if (!placed) throw new Error(`poziom: pojemnik nie stanie na ${x},${y}`);
    this.project = { ...this.project, world: placed.layout };
    return this;
  }

  wall(fromX: number, toX: number, y: number): this {
    let world = this.project.world;
    for (let x = fromX; x <= toX; x++) world = setWall(world, { x, y }, true);
    this.project = { ...this.project, world };
    return this;
  }

  /** Klocek autora na polu podziemia x, y (nieruchomy; jego wyjścia można podłączać). */
  part(kind: ComponentKind, x: number, y: number, tag: string, name?: string): this {
    const added = addComponent(this.project.circuit, kind, x * LOGIC_CELL, y * LOGIC_CELL);
    const circuit = name
      ? { ...added.circuit, components: added.circuit.components.map((c) => (c.id === added.id ? { ...c, name } : c)) }
      : added.circuit;
    this.project = { ...this.project, circuit };
    this.tags[tag] = { part: added.id, name };
    return this;
  }

  /** Przewód autora z wyjścia `fromPin` elementu `from` do wejścia `toPin` elementu `to` (znaczniki). */
  link(from: string, to: string, fromPin = 0, toPin = 0): this {
    const r = connect(this.project.circuit, { componentId: this.idOf(from), pin: fromPin }, { componentId: this.idOf(to), pin: toPin });
    if (!r.ok) throw new Error(`poziom: przewód ${from} -> ${to}: ${r.reason}`);
    this.project = { ...this.project, circuit: r.circuit };
    return this;
  }

  /** Maszyny ze znacznikami `tags` należą do pokazu (nie liczą się w zadaniu). */
  showcase(...tags: string[]): this {
    for (const tag of tags) this.shown.add(this.tags[tag].machine!);
    return this;
  }

  /** Dziura w skale (pola podziemia). Wszystko poza dziurami będzie skałą. */
  hole(rect: Rect): this {
    this.holes.push(rect);
    return this;
  }

  /** Układ pokazowy w osobnej dziurze o lewym górnym rogu x, y (pola podziemia). */
  demo(demo: Demo, x: number, y: number): this {
    this.hole({ x, y, w: demo.w, h: demo.h });
    let circuit = this.project.circuit;
    const ids: string[] = [];
    for (const [kind, dx, dy] of demo.parts) {
      const added = addComponent(circuit, kind, (x + dx) * LOGIC_CELL, (y + dy) * LOGIC_CELL);
      circuit = added.circuit;
      ids.push(added.id);
    }
    for (const [from, to, pin = 0] of demo.wires) {
      const r = connect(circuit, { componentId: ids[from], pin: 0 }, { componentId: ids[to], pin });
      if (!r.ok) throw new Error(`poziom: przewód ${from} -> ${to}: ${r.reason}`);
      circuit = r.circuit;
    }
    this.project = { ...this.project, circuit };
    return this;
  }

  private idOf(tag: string): string {
    const t = this.tags[tag];
    if (!t) throw new Error(`poziom: brak znacznika ${tag}`);
    if (t.part) return t.part;
    const port = findPort(this.project.circuit, t.machine!);
    if (!port) throw new Error(`poziom: maszyna ${tag} bez portu`);
    return port.id;
  }

  done(): { project: Project; resolver: Resolver } {
    const world = this.project.world;
    const inHole = (x: number, y: number) => this.holes.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    const size = logicSize(world);
    const rock: string[] = [];
    for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) if (!inHole(x, y)) rock.push(cellKey({ x, y }));
    // Maszyna musi stać nad dziurą: jej port leży w polach pod nią.
    for (const m of world.machines) {
      if (!cellsUnder(m).every((c) => inHole(c.x, c.y))) throw new Error(`poziom: maszyna ${m.kind} na ${m.x},${m.y} nad skałą`);
    }
    const project = { world: { ...world, rock }, circuit: syncPorts(this.project.circuit, world) };
    const resolver: Resolver = {
      id: (tag) => this.idOf(tag),
      label: (tag) => this.tags[tag]?.name ?? tag,
      ports: (kind) =>
        world.machines.filter((m) => m.kind === kind && !this.shown.has(m.id)).map((m) => findPort(project.circuit, m.id)!.id),
    };
    return { project, resolver };
  }
}

// Układy pokazowe: przełączniki, sama nowa bramka i lampka.

/** Dwa przełączniki, bramka i lampka. */
const gateDemo = (kind: ComponentKind): Demo => ({
  w: 5,
  h: 3,
  parts: [
    ['SWITCH', 0, 0],
    ['SWITCH', 0, 2],
    [kind, 2, 1],
    ['LAMP', 4, 1],
  ],
  wires: [
    [0, 2, 0],
    [1, 2, 1],
    [2, 3],
  ],
});

const NOT_DEMO: Demo = {
  w: 5,
  h: 1,
  parts: [
    ['SWITCH', 0, 0],
    ['NOT', 2, 0],
    ['LAMP', 4, 0],
  ],
  wires: [
    [0, 1],
    [1, 2],
  ],
};

/** Zegar z lampką. */
const TIMER_DEMO: Demo = {
  w: 3,
  h: 1,
  parts: [
    ['TIMER', 0, 0],
    ['LAMP', 2, 0],
  ],
  wires: [[0, 1]],
};

/** Zegar z lampką, a obok ten sam zegar przez opóźniacz. */
const DELAY_DEMO: Demo = {
  w: 5,
  h: 3,
  parts: [
    ['TIMER', 0, 1],
    ['LAMP', 4, 0],
    ['DELAY', 2, 2],
    ['LAMP', 4, 2],
  ],
  wires: [
    [0, 1],
    [0, 2],
    [2, 3],
  ],
};

/**
 * Pokaz czujnika na powierzchni: czujnik `kind` na polu (x, y) zwrócony na wschód, a w podziemiu
 * lampki przy pinach `pins` jego portu (lampki w kolumnie 4 pola na prawo od portu).
 */
function sensorDemo(l: Layout, kind: MachineKind, x: number, y: number, pins: number[]): Layout {
  l.machine(kind, x, y, 'E', undefined, 'demo-sensor').showcase('demo-sensor');
  pins.forEach((pin, i) => l.part('LAMP', 2 * x + 4, 2 * y - 2 + i, `demo-lamp${i}`).link('demo-sensor', `demo-lamp${i}`, pin));
  return l.hole({ x: 2 * x, y: 2 * y - 2, w: 5, h: Math.max(4, pins.length) });
}

/**
 * Pokaz sumatora: sumator na polu (x, y) zwrócony na południe, dok z pojemnikiem B (2) z lewej,
 * dok z pojemnikiem A (3) z prawej, pod nim taśma do magazynu. Przycisk autora uruchamia oba doki.
 */
function adderDemo(l: Layout, x: number, y: number): Layout {
  return l
    .machine('ADDER', x, y, 'S', undefined, 'demo-adder')
    .machine('DISPENSER', x - 2, y, 'E', { pick: [2] }, 'demo-b')
    .machine('DISPENSER', x + 2, y, 'W', { pick: [3] }, 'demo-a')
    .machine('CONVEYOR', x, y + 1, 'S', undefined, 'demo-belt')
    .machine('STORAGE', x, y + 2)
    .showcase('demo-adder', 'demo-a', 'demo-b', 'demo-belt')
    .part('PUSH', 2 * x - 3, 2 * y + 2, 'demo-push')
    .link('demo-push', 'demo-a')
    .link('demo-push', 'demo-b')
    .part('NOT', 2 * x - 1, 2 * y + 3, 'demo-on')
    .link('demo-on', 'demo-belt')
    .hole({ x: 2 * x - 4, y: 2 * y, w: 10, h: 6 });
}

/** Linia: dok, trzy taśmy i magazyn w rzędzie `y` (od kolumny 2). */
const line = (l: Layout, y: number, config?: MachineConfig) =>
  l.machine('DISPENSER', 2, y, 'E', config).belt(3, 5, y).machine('STORAGE', 6, y);
/** Dziura pod linią z rzędu `y`: pola linii i `rows` rzędów podziemia pod nią. */
const lineWork = (y: number, rows: number): Rect => ({ x: 4, y: 2 * y, w: 10, h: 2 + rows });

/**
 * Sortownia od pola (x, y): dok wydaje na dwie taśmy, skaner patrzy na drugą, ramię pod nią przenosi
 * pojemnik do bocznego magazynu (magazyn 0), a reszta jedzie prosto (magazyn 1).
 */
function sorter(l: Layout, x: number, y: number, pick: number[] | undefined, side?: number, straight?: number) {
  return l
    .machine('DISPENSER', x, y + 1, 'E', pick ? { pick } : undefined)
    .belt(x + 1, x + 2, y + 1)
    .machine('SCANNER', x + 2, y, 'S', undefined, 'scanner')
    .machine('ARM', x + 2, y + 2, 'S', undefined, 'arm')
    .machine('STORAGE', x + 2, y + 3, 'E', side === undefined ? undefined : { accept: side })
    .machine('STORAGE', x + 3, y + 1, 'E', straight === undefined ? undefined : { accept: straight });
}
const sorterWork = (x: number, y: number): Rect => ({ x: 2 * x, y: 2 * y, w: 8, h: 8 });

/** Dwa doki z boków sumatora (x, y) zwróconego na wschód; wynik jedzie taśmą do magazynu. */
const adderLine = (l: Layout, x: number, y: number, pickA: number[], pickB: number[]) =>
  l
    .machine('DISPENSER', x, y - 2, 'S', { pick: pickA })
    .machine('DISPENSER', x, y + 2, 'N', { pick: pickB })
    .machine('ADDER', x, y, 'E', undefined, 'adder');

function level(
  id: string,
  layout: Layout,
  work: Rect,
  logic: ComponentKind[],
  goal: (r: Resolver) => Goal,
  limits?: LevelDef['limits'],
): LevelDef {
  const { project, resolver } = layout.hole(work).done();
  return { id, project, work, logic, goal: goal(resolver), ...(limits ? { limits } : {}) };
}

// Zadania.

/** Bity liczby `value` na kolejnych pinach portu (od pinu `first`). */
function bits(key: (pin: number) => string, value: number, first = 0): Record<string, boolean> {
  return Object.fromEntries(Array.from({ length: CRATE_BITS }, (_, b) => [key(first + b), ((value >> b) & 1) === 1]));
}

/** Odczyt skanera z pojemnikiem `value` przed sobą. */
const scanned = (port: string, value: number): Inputs => ({ [outKey(port, 0)]: true, ...bits((p) => outKey(port, p), value, 1) });

/** Odczyt radaru, który widzi `count` pojemników. */
const sensed = (port: string, count: number): Inputs => bits((p) => outKey(port, p), count);

/** Wiersze dla wszystkich ustawień przełączników albo przycisków autora: taśmy (porty `targets`) = `fn`. */
function switchTable(r: Resolver, tags: string[], targets: string[], fn: (on: boolean[]) => boolean): Goal {
  const cases: Case[] = [];
  for (let n = 0; n < 1 << tags.length; n++) {
    const on = tags.map((_, i) => ((n >> i) & 1) === 1);
    cases.push({
      set: Object.fromEntries(tags.map((tag, i) => [r.id(tag), on[i]])),
      want: Object.fromEntries(targets.map((p) => [inKey(p, 0), fn(on)])),
      show: tags.map((tag, i) => ({ label: r.label(tag), value: on[i] ? 1 : 0 })),
    });
  }
  return { type: 'logic', cases };
}

/** Pojemniki trafiają do magazynów: dozwolone liczby i po `need` pojemników w każdym magazynie. */
const deliver = (allow: (number[] | null)[], need: number, extra?: Partial<Extract<Goal, { type: 'deliver' }>>): Goal => ({
  type: 'deliver',
  allow,
  need: allow.map(() => need),
  ...extra,
});

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const BASIC: ComponentKind[] = ['SWITCH', 'LAMP', 'AND', 'NOT'];
const WITH_OR: ComponentKind[] = [...BASIC, 'PUSH', 'OR'];
const WITH_XOR: ComponentKind[] = [...WITH_OR, 'XOR'];
const WITH_NOR: ComponentKind[] = [...WITH_XOR, 'NOR'];
const WITH_NAND: ComponentKind[] = [...WITH_NOR, 'NAND'];
const WITH_TIMER: ComponentKind[] = [...WITH_NAND, 'XNOR', 'TIMER'];
const ALL: ComponentKind[] = [...WITH_TIMER, 'DELAY'];

/**
 * Poziomy w kolejności (według `kampania-poziomy.md`). Od razu są tylko I oraz NIE. Każdą następną
 * bramkę użytkownik najpierw buduje ze znanych (z limitem klocków, obok pokaz gotowej bramki),
 * a w następnym poziomie dostaje ją w przyborniku.
 */
export const LEVELS: readonly LevelDef[] = [
  level(
    'bramka-i',
    line(new Layout(9, 6), 3).crate(3, 3).part('SWITCH', 4, 8, 'a', 'A').part('SWITCH', 4, 10, 'b', 'B').demo(gateDemo('AND'), 7, 1),
    lineWork(3, 3),
    ['SWITCH', 'LAMP', 'AND'],
    (r) => switchTable(r, ['a', 'b'], r.ports('CONVEYOR'), ([a, b]) => a && b),
  ),
  level(
    'bramka-nie',
    line(new Layout(9, 6), 3).crate(3, 3).part('SWITCH', 4, 9, 'stop', 'STOP').demo(NOT_DEMO, 7, 2),
    lineWork(3, 3),
    BASIC,
    (r) => switchTable(r, ['stop'], r.ports('CONVEYOR'), ([stop]) => !stop),
  ),
  level(
    'start-stop',
    line(new Layout(9, 4), 1).crate(3, 1).part('SWITCH', 4, 5, 'start', 'START').part('SWITCH', 4, 6, 'stop', 'STOP'),
    lineWork(1, 4),
    BASIC,
    (r) => switchTable(r, ['start', 'stop'], r.ports('CONVEYOR'), ([start, stop]) => start && !stop),
  ),
  level(
    'zbuduj-lub',
    line(new Layout(9, 6), 3).crate(3, 3).part('SWITCH', 4, 8, 'a', 'A').part('SWITCH', 4, 10, 'b', 'B').demo(gateDemo('OR'), 7, 1),
    lineWork(3, 3),
    BASIC,
    (r) => switchTable(r, ['a', 'b'], r.ports('CONVEYOR'), ([a, b]) => a || b),
    { AND: 1, NOT: 3 },
  ),
  level(
    'dwa-przyciski',
    line(new Layout(9, 4), 1).part('PUSH', 4, 5, 'a', 'A').part('PUSH', 4, 6, 'b', 'B'),
    lineWork(1, 4),
    WITH_OR,
    (r) => switchTable(r, ['a', 'b'], r.ports('DISPENSER'), ([a, b]) => a || b),
  ),
  level(
    'skaner',
    sensorDemo(sorter(new Layout(8, 7), 2, 3, [1, 2], 1, 2).crate(3, 1, 5), 'SCANNER', 2, 1, [1, 2, 3, 4]),
    sorterWork(2, 3),
    WITH_OR,
    () => deliver([[1], [2]], 2),
  ),
  level('trojki', sorter(new Layout(8, 5), 2, 1, [1, 2, 3], 3), sorterWork(2, 1), WITH_OR, () => deliver([[3], [1, 2]], 2)),
  level(
    'stempel',
    line(new Layout(9, 5), 2).machine('STAMPER', 4, 1, 'S'),
    { x: 4, y: 2, w: 10, h: 7 },
    WITH_OR,
    () => deliver([[5]], 4),
  ),
  level(
    'zbuduj-albo',
    sorter(new Layout(8, 7), 2, 3, [0, 1, 2, 3]).demo(gateDemo('XOR'), 6, 1),
    sorterWork(2, 3),
    WITH_OR,
    () => deliver([[1, 2], [0, 3]], 2),
    { OR: 1, AND: 2, NOT: 1 },
  ),
  level(
    'wybor',
    sorter(new Layout(8, 5), 2, 1, [1, 2]).part('SWITCH', 4, 2, 'a', 'A'),
    sorterWork(2, 1),
    WITH_XOR,
    (r) => ({
      type: 'logic',
      cases: [false, true].flatMap((on) =>
        [1, 2].map((value) => ({
          set: { [r.id('a')]: on, ...scanned(r.id('scanner'), value) },
          want: { [inKey(r.id('arm'), 0)]: on ? value === 2 : value === 1 },
          show: [
            { label: r.label('a'), value: on ? 1 : 0 },
            { label: 'machines.SCANNER.name', value },
          ],
        })),
      ),
    }),
  ),
  level(
    'plus-jeden',
    line(new Layout(9, 5), 2, { pick: [0, 1, 2, 3] })
      .machine('SCANNER', 4, 1, 'S', undefined, 'scanner')
      .machine('STAMPER', 4, 3, 'N', undefined, 'stamper'),
    { x: 4, y: 2, w: 10, h: 8 },
    WITH_XOR,
    (r) => ({
      type: 'logic',
      cases: [0, 1, 2, 3].map((value) => ({
        set: scanned(r.id('scanner'), value),
        want: bits((p) => inKey(r.id('stamper'), p), value + 1),
        show: [{ label: 'machines.SCANNER.name', value }],
      })),
    }),
  ),
  level(
    'zbuduj-sumator',
    adderDemo(new Layout(9, 10), 4, 1)
      .machine('DISPENSER', 2, 6, 'E', { pick: [0, 1] })
      .belt(3, 5, 6)
      .machine('STORAGE', 6, 6)
      .machine('SCANNER', 4, 5, 'S', undefined, 'top')
      .machine('STAMPER', 4, 7, 'N', undefined, 'stamper')
      .machine('DISPENSER', 2, 9, 'E', { pick: [0, 1] })
      .belt(3, 5, 9)
      .machine('STORAGE', 6, 9)
      .machine('SCANNER', 4, 8, 'S', undefined, 'bottom'),
    { x: 4, y: 10, w: 10, h: 10 },
    WITH_XOR,
    (r) => ({
      type: 'logic',
      cases: [0, 1].flatMap((a) =>
        [0, 1].map((b) => ({
          set: { ...scanned(r.id('top'), a), ...scanned(r.id('bottom'), b) },
          want: bits((p) => inKey(r.id('stamper'), p), a + b),
          show: [
            { label: 'check.top', value: a },
            { label: 'check.bottom', value: b },
          ],
        })),
      ),
    }),
    { XOR: 1, AND: 1 },
  ),
  level(
    'sumator',
    adderLine(new Layout(9, 6), 4, 3, range(1, 5), range(1, 3)).machine('CONVEYOR', 5, 3).machine('STORAGE', 6, 3),
    { x: 6, y: 2, w: 8, h: 10 },
    WITH_XOR,
    () => deliver([null], 3),
  ),
  level(
    'plus-minus',
    adderLine(new Layout(9, 6), 4, 3, range(5, 9), range(1, 4))
      .machine('SCANNER', 5, 4, 'W', undefined, 'scanner')
      .machine('CONVEYOR', 5, 3)
      .machine('STORAGE', 6, 3),
    { x: 6, y: 2, w: 8, h: 10 },
    WITH_XOR,
    (r) => ({
      type: 'logic',
      cases: [1, 2, 3, 4].map((value) => ({
        set: scanned(r.id('scanner'), value),
        want: { [inKey(r.id('adder'), 0)]: value % 2 === 1 },
        show: [{ label: 'machines.SCANNER.name', value }],
      })),
    }),
  ),
  level(
    'zbuduj-nie-lub',
    sorter(new Layout(8, 7), 2, 3, [0, 1, 2, 3], 0).demo(gateDemo('NOR'), 6, 1),
    sorterWork(2, 3),
    WITH_XOR,
    () => deliver([[0], [1, 2, 3]], 2),
    { OR: 1, NOT: 1, AND: 1 },
  ),
  level(
    'zbuduj-nie-i',
    line(new Layout(9, 6), 3)
      .crate(3, 3)
      .part('SWITCH', 4, 8, 's1', 'STOP 1')
      .part('SWITCH', 4, 10, 's2', 'STOP 2')
      .demo(gateDemo('NAND'), 7, 1),
    lineWork(3, 3),
    WITH_NOR,
    (r) => switchTable(r, ['s1', 's2'], r.ports('CONVEYOR'), ([a, b]) => !(a && b)),
    { AND: 1, NOT: 1 },
  ),
  level(
    'zbuduj-nie-albo',
    sorter(new Layout(8, 7), 2, 3, [0, 1, 2, 3]).demo(gateDemo('XNOR'), 6, 1),
    sorterWork(2, 3),
    WITH_NAND,
    () => deliver([[0, 3], [1, 2]], 2),
    { XOR: 1, NOT: 1, AND: 1 },
  ),
  level(
    'zegar',
    line(new Layout(9, 6), 3).demo(TIMER_DEMO, 8, 2),
    lineWork(3, 3),
    WITH_TIMER,
    () => ({ ...deliver([null], 5), handsOff: true }),
  ),
  level(
    'radar',
    sensorDemo(new Layout(8, 9), 'RADAR', 2, 1, [0, 1, 2, 3])
      .crate(3, 0)
      .crate(4, 1)
      .crate(2, 2)
      .crate(3, 2)
      .crate(4, 2)
      .machine('DISPENSER', 2, 5)
      .belt(3, 4, 5)
      .machine('CONVEYOR', 5, 5, 'S')
      .machine('CONVEYOR', 5, 6, 'W')
      .machine('CONVEYOR', 4, 6, 'W')
      .machine('CONVEYOR', 3, 6, 'W', undefined, 'exit')
      .machine('STORAGE', 2, 6)
      .machine('RADAR', 4, 7, 'N', undefined, 'radar'),
    { x: 4, y: 10, w: 8, h: 8 },
    WITH_TIMER,
    (r) => ({
      type: 'logic',
      cases: range(0, 8).map((count) => ({
        set: sensed(r.id('radar'), count),
        want: { [inKey(r.id('exit'), 0)]: count >= 4 },
        show: [{ label: 'machines.RADAR.name', value: count }],
      })),
    }),
  ),
  level(
    'pomiar',
    new Layout(10, 5)
      .machine('DISPENSER', 2, 2)
      .belt(3, 6, 2)
      .machine('STORAGE', 7, 2)
      .machine('STAMPER', 6, 1, 'S', undefined, 'stamper')
      .machine('RADAR', 4, 3, 'N', undefined, 'radar'),
    { x: 4, y: 2, w: 12, h: 7 },
    WITH_TIMER,
    (r) => ({
      type: 'logic',
      cases: range(0, 8).map((count) => ({
        set: sensed(r.id('radar'), count),
        want: bits((p) => inKey(r.id('stamper'), p), count),
        show: [{ label: 'machines.RADAR.name', value: count }],
      })),
    }),
  ),
  level(
    'opozniacz',
    new Layout(10, 7)
      .demo(DELAY_DEMO, 8, 1)
      .machine('DISPENSER', 2, 4, 'E', { pick: [1, 2, 3] })
      .belt(3, 6, 4)
      .machine('STORAGE', 7, 4)
      .machine('SCANNER', 3, 3, 'S')
      .machine('PISTON', 5, 3, 'S')
      .machine('STORAGE', 5, 5, 'E', { accept: 2 }),
    { x: 4, y: 6, w: 12, h: 8 },
    ALL,
    () => deliver([[1, 3], [2]], 2),
  ),
  level(
    'final',
    adderLine(new Layout(9, 6), 3, 3, range(3, 7), range(1, 5))
      .belt(4, 5, 3)
      .machine('STORAGE', 6, 3)
      .machine('SCANNER', 5, 2, 'S')
      .machine('ARM', 5, 4, 'S')
      .machine('STORAGE', 5, 5),
    { x: 6, y: 2, w: 8, h: 10 },
    ALL,
    () => deliver([range(0, 7), range(8, 15)], 2),
  ),
];

export function findLevel(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id);
}

/** Następny poziom po danym (null: ostatni). */
export function nextLevel(id: string): LevelDef | null {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < LEVELS.length ? LEVELS[i + 1] : null;
}

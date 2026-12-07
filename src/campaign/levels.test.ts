import { beforeEach, describe, expect, it } from 'vitest';
import { findPort } from '../engine';
import type { ComponentKind } from '../engine';
import { placeError } from '../game/underground';
import { useSandbox } from '../store/sandboxStore';
import { LOGIC_CELL } from '../ui/geometry';
import { isRock, logicSize, machineAbove } from '../world';
import type { Machine, MachineKind } from '../world';
import { en } from '../i18n/en';
import { pl } from '../i18n/pl';
import { LEVELS, findLevel } from './levels';
import type { LevelDef } from './levels';

/**
 * Test kampanii: każdy poziom da się rozwiązać zwykłymi akcjami użytkownika, tylko dozwolonymi
 * klockami i tylko w dziurze na pracę, a sprawdzanie poziomu zalicza takie rozwiązanie. Układy
 * pokazowe pokazują to, co obiecują.
 */
const s = () => useSandbox.getState();
const initial = useSandbox.getState();

function open(id: string): LevelDef {
  const level = findLevel(id)!;
  s().openProject(level.project, {}, level);
  return level;
}

/** Wolne pola w dziurze na pracę (bez maszyn nad nimi). */
function freeWorkCells(level: LevelDef) {
  const cells = [];
  for (let y = level.work.y; y < level.work.y + level.work.h; y++) {
    for (let x = level.work.x; x < level.work.x + level.work.w; x++) {
      if (!machineAbove(level.project.world, { x, y })) cells.push({ x, y });
    }
  }
  return cells;
}

/** Czy maszyna stoi nad dziurą na pracę (a nie nad pokazem). */
function inWork(m: Machine): boolean {
  const w = s().level!.work;
  return m.x * 2 >= w.x && m.x * 2 + 2 <= w.x + w.w && m.y * 2 >= w.y && m.y * 2 + 2 <= w.y + w.h;
}

/** Stawia dozwolony klocek na pierwszym wolnym polu dziury na pracę. */
function gate(kind: ComponentKind, inputs?: number): string {
  const level = s().level!;
  expect(level.logic, `${level.id}: ${kind}`).toContain(kind);
  const probe = { id: 'probe', kind, x: 0, y: 0 };
  const cell = freeWorkCells(level).find((c) => !placeError(s().circuit, s().world, probe, { x: c.x * LOGIC_CELL, y: c.y * LOGIC_CELL }));
  expect(cell, `${level.id}: brak miejsca na ${kind}`).toBeDefined();
  const id = s().addComponent(kind, cell!.x * LOGIC_CELL, cell!.y * LOGIC_CELL);
  expect(s().circuit.components.some((c) => c.id === id), `${level.id}: ${kind} nie stanął`).toBe(true);
  if (inputs) s().setGateInputs(id, inputs);
  return id;
}

/** Klocek autora o nazwie `name`. */
const named = (name: string) => s().circuit.components.find((c) => c.name === name)!.id;

/** Porty maszyn danego rodzaju nad dziurą na pracę (bez maszyn z pokazu). */
function ports(kind: MachineKind): string[] {
  return s()
    .world.machines.filter((m) => m.kind === kind && inWork(m))
    .map((m) => findPort(s().circuit, m.id)!.id);
}
const port = (kind: MachineKind, n = 0) => ports(kind)[n];

function wire(from: string, to: string, fromPin = 0, toPin = 0) {
  expect(s().connect({ componentId: from, pin: fromPin }, { componentId: to, pin: toPin }), `${from} -> ${to}`).toBe(true);
}

/** Wyjście klocka na wszystkie taśmy w dziurze na pracę. */
const toBelts = (from: string) => ports('CONVEYOR').forEach((p) => wire(from, p));

/** Taśmy podłączone do jednego włączonego przełącznika. */
function beltsOn() {
  const sw = gate('SWITCH');
  toBelts(sw);
  s().toggleSwitch(sw);
}

/** Przycisk na wszystkich dokach, wciskany co `every` kroków przez cały bieg. */
function dockButton(every = 6) {
  const push = gate('PUSH');
  ports('DISPENSER').forEach((p) => wire(push, p));
  return (i: number) => {
    if (i % every === 0) s().pressPush(push);
  };
}

/** Bieg od startu: `steps` kroków; zwraca liczby dostarczonych pojemników. */
function run(steps: number, each?: (step: number) => void) {
  s().resetSimulation();
  const delivered: number[] = [];
  for (let i = 0; i < steps; i++) {
    each?.(i);
    s().tick();
    for (const e of s().run.events ?? []) if (e.kind === 'delivered' && inWork(s().world.machines.find((m) => m.id === e.machine)!)) delivered.push(e.value);
  }
  return delivered;
}

const passed = () => s().check?.result?.ok === true;

/** Sortownia: taśmy, przycisk na doku i warunek (klocek i jego pin) na ramię. */
function sorter(id: string, condition: () => [string, number]) {
  open(id);
  beltsOn();
  const presses = dockButton();
  const [from, pin] = condition();
  wire(from, port('ARM'), pin);
  return run(150, presses);
}

/** Lampka pokazu dla każdego ustawienia jego dwóch przełączników (przełączniki bez nazwy autora). */
function demoLamp(): boolean[] {
  const switches = s().circuit.components.filter((c) => c.kind === 'SWITCH' && !c.name).map((c) => c.id);
  const lamp = s().circuit.components.find((c) => c.kind === 'LAMP')!.id;
  expect(switches).toHaveLength(2);
  const rows: boolean[] = [];
  for (const [a, b] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ]) {
    if (!!s().inputs[switches[0]] !== a) s().toggleSwitch(switches[0]);
    if (!!s().inputs[switches[1]] !== b) s().toggleSwitch(switches[1]);
    rows.push(s().sim.values[lamp] === true);
  }
  return rows;
}

/** Lampki pokazu czujnika (w kolejności bitów 1, 2, 4, 8). */
const sensorLamps = () => s().circuit.components.filter((c) => c.kind === 'LAMP').map((c) => s().sim.values[c.id] === true);

describe('kampania', () => {
  beforeEach(() => useSandbox.setState(initial, true));

  it('każdy poziom ma tytuł i opis zadania w obu językach', () => {
    for (const level of LEVELS) {
      for (const lang of [pl, en]) {
        const texts = (lang.levels as Record<string, { title: string; goal: string }>)[level.id];
        expect(texts?.title, level.id).toBeTruthy();
        expect(texts?.goal.length, level.id).toBeGreaterThan(10);
      }
    }
  });

  it('skała zostawia prostokątne dziury, a dziura na pracę mieści porty i rozsądnie dużo miejsca', () => {
    for (const level of LEVELS) {
      open(level.id);
      const world = level.project.world;
      const size = logicSize(world);
      expect(level.work.x + level.work.w, level.id).toBeLessThanOrEqual(size.width);
      expect(level.work.y + level.work.h, level.id).toBeLessThanOrEqual(size.height);
      for (let y = level.work.y; y < level.work.y + level.work.h; y++) {
        for (let x = level.work.x; x < level.work.x + level.work.w; x++) expect(isRock(world, { x, y }), `${level.id} ${x},${y}`).toBe(false);
      }
      expect(world.machines.some(inWork), level.id).toBe(true);
      const free = freeWorkCells(level).length;
      expect(free, level.id).toBeGreaterThanOrEqual(8);
      expect(free, level.id).toBeLessThanOrEqual(64);
      // Dziura na pracę stoi na środku planszy (z dokładnością do jednego pola świata).
      const left = level.work.x;
      const right = size.width - level.work.x - level.work.w;
      expect(Math.abs(left - right), level.id).toBeLessThanOrEqual(2);
    }
  });

  it('klocki autora są nieruchome: nie da się ich usunąć ani nic do nich podłączyć, ale z ich wyjść tak', () => {
    open('bramka-i');
    const lamp = s().circuit.components.find((c) => c.kind === 'LAMP')!;
    const and = s().circuit.components.find((c) => c.kind === 'AND')!;
    const before = s().circuit;
    s().select({ type: 'component', id: lamp.id });
    s().removeSelected();
    expect(s().circuit).toBe(before);
    expect(s().notice?.key).toBe('levelLocked');
    s().moveComponentTo(and.id, and.x + LOGIC_CELL, and.y);
    expect(s().circuit).toBe(before);
    // Układ pokazowy leży w osobnej dziurze: przewód z niego do taśmy przeszedłby przez skałę.
    expect(s().connect({ componentId: and.id, pin: 0 }, { componentId: port('CONVEYOR'), pin: 0 })).toBe(false);
    const sw = gate('SWITCH');
    expect(s().connect({ componentId: sw, pin: 0 }, { componentId: lamp.id, pin: 0 })).toBe(false);
    // Z przełącznika autora wolno poprowadzić przewód.
    wire(named('A'), port('CONVEYOR'));
  });

  it('w poziomie świat jest zablokowany, a „Wyczyść” wraca do startu poziomu', () => {
    const level = open('zbuduj-lub');
    const world = s().world;
    s().setWorldTool('CRATE');
    s().applyTool({ x: 0, y: 0 });
    expect(s().world).toBe(world);
    gate('SWITCH');
    s().clear();
    expect(s().circuit.components).toHaveLength(level.project.circuit.components.length);
    expect(s().world).toBe(world);
  });

  it('limit klocków: w „Zbuduj LUB” drugiej bramki I już nie postawisz', () => {
    open('zbuduj-lub');
    gate('AND');
    const before = s().circuit;
    s().addComponent('AND', 4 * LOGIC_CELL, 9 * LOGIC_CELL);
    expect(s().circuit).toBe(before);
    expect(s().notice?.key).toBe('levelLimit');
  });

  it('pokazy bramek: lampka świeci jak sama bramka', () => {
    const table: Record<string, boolean[]> = {
      'bramka-i': [false, false, false, true],
      'zbuduj-lub': [false, true, true, true],
      'zbuduj-albo': [false, true, true, false],
      'zbuduj-nie-lub': [true, false, false, false],
      'zbuduj-nie-i': [true, true, true, false],
      'zbuduj-nie-albo': [true, false, false, true],
    };
    for (const [id, rows] of Object.entries(table)) {
      useSandbox.setState(initial, true);
      open(id);
      expect(demoLamp(), id).toEqual(rows);
    }
    open('bramka-nie');
    const sw = s().circuit.components.find((c) => c.kind === 'SWITCH' && !c.name)!.id;
    const lamp = s().circuit.components.find((c) => c.kind === 'LAMP')!.id;
    expect(s().sim.values[lamp]).toBe(true);
    s().toggleSwitch(sw);
    expect(s().sim.values[lamp]).toBe(false);
  });

  it('pokazy czujników: skaner i radar pokazują 5 (bity 1 i 4)', () => {
    open('skaner');
    expect(sensorLamps()).toEqual([true, false, true, false]);
    open('radar');
    expect(sensorLamps()).toEqual([true, false, true, false]);
  });

  it('pokaz sumatora: przycisk wydaje 3 i 2, a do magazynu trafia 5', () => {
    open('zbuduj-sumator');
    const push = s().circuit.components.find((c) => c.kind === 'PUSH')!.id;
    s().resetSimulation();
    s().pressPush(push);
    const values: number[] = [];
    for (let i = 0; i < 8; i++) {
      s().tick();
      for (const e of s().run.events ?? []) if (e.kind === 'delivered') values.push(e.value);
    }
    expect(values).toEqual([5]);
  });

  it('bramka-i: zalicza I z przełączników autora, a odrzuca sam przełącznik A', () => {
    open('bramka-i');
    const wrong = gate('AND');
    wire(named('A'), wrong, 0, 0);
    toBelts(named('A'));
    run(1);
    expect(s().check?.result).toEqual({ ok: false, reason: 'logic', show: [{ label: 'A', value: 1 }, { label: 'B', value: 0 }] });
    useSandbox.setState(initial, true);
    open('bramka-i');
    const and = gate('AND');
    wire(named('A'), and, 0, 0);
    wire(named('B'), and, 0, 1);
    toBelts(and);
    run(1);
    expect(passed()).toBe(true);
    // Taśma wiezie pojemnik do magazynu przy obu włączonych przełącznikach.
    s().toggleSwitch(named('A'));
    s().toggleSwitch(named('B'));
    for (let i = 0; i < 6; i++) s().tick();
    expect(s().run.delivered).toBe(1);
  });

  it('bramka-nie: taśma jedzie przy wyłączonym STOP', () => {
    open('bramka-nie');
    const not = gate('NOT');
    wire(named('STOP'), not);
    toBelts(not);
    run(1);
    expect(passed()).toBe(true);
  });

  it('start-stop: START i NIE STOP', () => {
    open('start-stop');
    const not = gate('NOT');
    const and = gate('AND');
    wire(named('STOP'), not);
    wire(named('START'), and, 0, 0);
    wire(not, and, 0, 1);
    toBelts(and);
    run(1);
    expect(passed()).toBe(true);
  });

  it('zbuduj-lub: LUB z jednej bramki I i trzech NIE', () => {
    open('zbuduj-lub');
    const notA = gate('NOT');
    const notB = gate('NOT');
    const both = gate('AND');
    const go = gate('NOT');
    wire(named('A'), notA);
    wire(named('B'), notB);
    wire(notA, both, 0, 0);
    wire(notB, both, 0, 1);
    wire(both, go);
    toBelts(go);
    run(1);
    expect(passed()).toBe(true);
  });

  it('dwa-przyciski: przycisk A albo B na dok', () => {
    open('dwa-przyciski');
    const or = gate('OR');
    wire(named('A'), or, 0, 0);
    wire(named('B'), or, 0, 1);
    wire(or, port('DISPENSER'));
    run(1);
    expect(passed()).toBe(true);
  });

  it('skaner: jedynki na bok (bit 1), dwójki prosto', () => {
    const delivered = sorter('skaner', () => [port('SCANNER'), 1]);
    expect(new Set(delivered)).toEqual(new Set([1, 2]));
    expect(passed()).toBe(true);
  });

  it('trojki: trójki na bok (bity 1 i 2)', () => {
    sorter('trojki', () => {
      const and = gate('AND');
      wire(port('SCANNER'), and, 1, 0);
      wire(port('SCANNER'), and, 2, 1);
      return [and, 0];
    });
    expect(passed()).toBe(true);
  });

  it('stempel: stała 5 (bity 1 i 4) na stemplu', () => {
    open('stempel');
    beltsOn();
    const presses = dockButton();
    const one = gate('NOT');
    wire(one, port('STAMPER'), 0, 0);
    wire(one, port('STAMPER'), 0, 2);
    expect(run(60, presses).every((v) => v === 5)).toBe(true);
    expect(passed()).toBe(true);
  });

  it('zbuduj-albo: ALBO z LUB, dwóch I i NIE', () => {
    sorter('zbuduj-albo', () => {
      const or = gate('OR');
      const and = gate('AND');
      const not = gate('NOT');
      const out = gate('AND');
      wire(port('SCANNER'), or, 1, 0);
      wire(port('SCANNER'), or, 2, 1);
      wire(port('SCANNER'), and, 1, 0);
      wire(port('SCANNER'), and, 2, 1);
      wire(and, not);
      wire(or, out, 0, 0);
      wire(not, out, 0, 1);
      return [out, 0];
    });
    expect(passed()).toBe(true);
  });

  it('wybor: A ALBO bit 1 na ramię', () => {
    open('wybor');
    const xor = gate('XOR');
    wire(named('A'), xor, 0, 0);
    wire(port('SCANNER'), xor, 1, 1);
    wire(xor, port('ARM'));
    run(1);
    expect(passed()).toBe(true);
  });

  it('plus-jeden: stempel dostaje liczbę o jeden większą', () => {
    open('plus-jeden');
    beltsOn();
    const presses = dockButton();
    const not = gate('NOT');
    const xor = gate('XOR');
    const and = gate('AND');
    wire(port('SCANNER'), not, 1);
    wire(port('SCANNER'), xor, 1, 0);
    wire(port('SCANNER'), xor, 2, 1);
    wire(port('SCANNER'), and, 1, 0);
    wire(port('SCANNER'), and, 2, 1);
    wire(not, port('STAMPER'), 0, 0);
    wire(xor, port('STAMPER'), 0, 1);
    wire(and, port('STAMPER'), 0, 2);
    const delivered = run(60, presses);
    expect(passed()).toBe(true);
    expect(delivered.length).toBeGreaterThan(3);
    expect(delivered.every((v) => v >= 1 && v <= 4)).toBe(true);
  });

  it('zbuduj-sumator: ALBO i I ze skanerów na stempel', () => {
    open('zbuduj-sumator');
    const xor = gate('XOR');
    const and = gate('AND');
    const [top, bottom] = ports('SCANNER');
    wire(top, xor, 1, 0);
    wire(bottom, xor, 1, 1);
    wire(top, and, 1, 0);
    wire(bottom, and, 1, 1);
    wire(xor, port('STAMPER'), 0, 0);
    wire(and, port('STAMPER'), 0, 1);
    run(1);
    expect(passed()).toBe(true);
  });

  it('sumator: pary z dwóch doków dają sumy w magazynie', () => {
    open('sumator');
    beltsOn();
    const delivered = run(60, dockButton());
    expect(delivered.length).toBeGreaterThanOrEqual(3);
    expect(delivered.every((v) => v >= 2 && v <= 8)).toBe(true);
    expect(passed()).toBe(true);
  });

  it('plus-minus: bit 1 dolnego pojemnika wybiera odejmowanie', () => {
    open('plus-minus');
    beltsOn();
    const presses = dockButton();
    wire(port('SCANNER'), port('ADDER'), 1);
    const delivered = run(60, presses);
    expect(passed()).toBe(true);
    // A od 5 do 9, B od 1 do 4: A − B (B nieparzyste) albo A + B (B parzyste).
    expect(delivered.length).toBeGreaterThanOrEqual(3);
    expect(delivered.every((v) => v >= 2 && v <= 13)).toBe(true);
  });

  it('zbuduj-nie-lub: zera na bok przez LUB i NIE', () => {
    sorter('zbuduj-nie-lub', () => {
      const or = gate('OR');
      const not = gate('NOT');
      wire(port('SCANNER'), or, 1, 0);
      wire(port('SCANNER'), or, 2, 1);
      wire(or, not);
      return [not, 0];
    });
    expect(passed()).toBe(true);
  });

  it('zbuduj-nie-i: taśma staje dopiero przy obu STOP', () => {
    open('zbuduj-nie-i');
    const and = gate('AND');
    const not = gate('NOT');
    wire(named('STOP 1'), and, 0, 0);
    wire(named('STOP 2'), and, 0, 1);
    wire(and, not);
    toBelts(not);
    run(1);
    expect(passed()).toBe(true);
  });

  it('zbuduj-nie-albo: zera i trójki na bok', () => {
    sorter('zbuduj-nie-albo', () => {
      const xor = gate('XOR');
      const not = gate('NOT');
      wire(port('SCANNER'), xor, 1, 0);
      wire(port('SCANNER'), xor, 2, 1);
      wire(xor, not);
      return [not, 0];
    });
    expect(passed()).toBe(true);
  });

  it('zegar: zegar sam wydaje pojemniki, a ręczne wciśnięcie zeruje licznik', () => {
    open('zegar');
    beltsOn();
    const push = gate('PUSH');
    wire(gate('TIMER'), port('DISPENSER'));
    run(30);
    expect(s().check?.counts[0]).toBeGreaterThan(0);
    s().pressPush(push);
    expect(s().check?.counts[0]).toBe(0);
    run(60);
    expect(passed()).toBe(true);
  });

  it('radar: ostatnia taśma rusza przy co najmniej 4 pojemnikach (bit 4 albo 8)', () => {
    open('radar');
    const or = gate('OR');
    wire(port('RADAR'), or, 2, 0);
    wire(port('RADAR'), or, 3, 1);
    const exit = s().world.machines.find((m) => m.kind === 'CONVEYOR' && m.x === 3 && m.y === 6)!;
    wire(or, findPort(s().circuit, exit.id)!.id);
    const feeders = gate('SWITCH');
    ports('CONVEYOR')
      .filter((p) => p !== findPort(s().circuit, exit.id)!.id)
      .forEach((p) => wire(feeders, p));
    s().toggleSwitch(feeders);
    wire(gate('TIMER'), port('DISPENSER'));
    const delivered = run(80);
    expect(passed()).toBe(true);
    expect(delivered.length).toBeGreaterThan(0);
  });

  it('pomiar: bity radaru prosto na stempel', () => {
    open('pomiar');
    for (let b = 0; b < 4; b++) wire(port('RADAR'), port('STAMPER'), b, b);
    run(1);
    expect(passed()).toBe(true);
  });

  it('opozniacz: dwójki zepchnięte tłokiem po dwóch krokach opóźnienia', () => {
    open('opozniacz');
    beltsOn();
    const timer = gate('TIMER');
    s().setTimer(timer, { on: 1, off: 3 });
    wire(timer, port('DISPENSER'));
    const delay = gate('DELAY');
    s().setDelay(delay, 2);
    wire(port('SCANNER'), delay, 2);
    wire(delay, port('PISTON'));
    const delivered = run(150);
    expect(new Set(delivered)).toEqual(new Set([1, 2, 3]));
    expect(passed()).toBe(true);
  });

  it('final: sumy większe niż 7 na bok (bit 8 sumy)', () => {
    open('final');
    beltsOn();
    const presses = dockButton();
    wire(port('SCANNER'), port('ARM'), 4);
    run(200, presses);
    expect(passed()).toBe(true);
  });

  it('zły magazyn kończy zadanie: dwójka na boku w „Opóźniaczu” bez opóźnienia', () => {
    open('opozniacz');
    beltsOn();
    const timer = gate('TIMER');
    s().setTimer(timer, { on: 1, off: 3 });
    wire(timer, port('DISPENSER'));
    run(150);
    expect(s().check?.result).toEqual({ ok: false, reason: 'storage', value: 2 });
  });
});

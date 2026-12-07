import { describe, expect, it } from 'vitest';
import { addComponent, connect, createCircuit, findPort, setDelay, setTimer } from '../engine';
import { createWorld, initialWorldState, placeCrate } from '../world';
import type { Dir, MachineKind } from '../world';
import { addMachine, deleteMachine, settleRun, tick } from './runtime';
import type { Project, Run } from './runtime';

const portAt = () => ({ x: 0, y: 0 });

class Builder {
  project: Project = { circuit: createCircuit(), world: createWorld(8, 4) };

  machine(kind: MachineKind, x: number, y: number, dir: Dir = 'E'): string {
    const r = addMachine(this.project, kind, { x, y }, dir, portAt);
    if (!r) throw new Error('zajęte pole');
    this.project = r.project;
    return r.machineId;
  }

  crate(x: number, y: number) {
    this.project = { ...this.project, world: placeCrate(this.project.world, { x, y })!.layout };
  }

  gate(kind: 'NOT' | 'AND'): string {
    const r = addComponent(this.project.circuit, kind, 0, 0);
    this.project = { ...this.project, circuit: r.circuit };
    return r.id;
  }

  /** Łączy wyjście elementu (albo portu maszyny) z wejściem innego. */
  link(from: string, to: string, pin = 0) {
    const resolve = (id: string) => findPort(this.project.circuit, id)?.id ?? id;
    const r = connect(
      this.project.circuit,
      { componentId: resolve(from), pin: 0 },
      { componentId: resolve(to), pin },
    );
    if (!r.ok) throw new Error(r.reason);
    this.project = { ...this.project, circuit: r.circuit };
  }

  start(): Run {
    const world = initialWorldState(this.project.world);
    return { world, sim: settleRun(this.project, world, {}) };
  }
}

describe('świat sterowany logiką', () => {
  it('maszyna z rolą w logice dostaje port, magazyn nie', () => {
    const b = new Builder();
    const piston = b.machine('PISTON', 0, 0);
    const scanner = b.machine('SCANNER', 1, 0);
    b.machine('STORAGE', 2, 0);
    const kinds = b.project.circuit.components.map((c) => [c.kind, c.machineId]);
    expect(kinds).toEqual([
      ['ACTUATOR', piston],
      ['SENSOR', scanner],
    ]);
  });

  it('usunięcie maszyny usuwa jej port i przewody', () => {
    const b = new Builder();
    const scanner = b.machine('SCANNER', 1, 0);
    const piston = b.machine('PISTON', 0, 1);
    b.link(scanner, piston);
    const after = deleteMachine(b.project, scanner);
    expect(after.world.machines).toHaveLength(1);
    expect(after.circuit.components).toHaveLength(1);
    expect(after.circuit.wires).toHaveLength(0);
  });

  it('skaner przez NOT steruje pistonem', () => {
    const b = new Builder();
    const scanner = b.machine('SCANNER', 3, 0, 'S');
    const piston = b.machine('PISTON', 0, 1);
    const not = b.gate('NOT');
    b.link(scanner, not);
    b.link(not, piston);

    // Przed skanerem pusto: NOT daje 1, tłok się wysuwa.
    let run = b.start();
    run = tick(b.project, run, {});
    expect(run.world.active[piston]).toBe(true);

    // Pojemnik przed skanerem: NOT daje 0, tłok się cofa.
    b.crate(3, 1);
    run = b.start();
    run = tick(b.project, run, {});
    expect(run.world.active[piston]).toBe(false);
  });

  it('skrzynka z podajnika jedzie taśmą do magazynu', () => {
    const b = new Builder();
    const dispenser = b.machine('DISPENSER', 0, 0);
    const belt1 = b.machine('CONVEYOR', 1, 0);
    const belt2 = b.machine('CONVEYOR', 2, 0);
    b.machine('STORAGE', 3, 0);
    // NOT bez wejścia daje stałe 1: taśmy jadą cały czas, podajnik wyda jedną skrzynkę.
    const on = b.gate('NOT');
    b.link(on, belt1);
    b.link(on, belt2);
    b.link(on, dispenser);

    let run = b.start();
    for (let i = 0; i < 5; i++) run = tick(b.project, run, {});
    expect(run.world.delivered).toBe(1);
    expect(run.world.crates).toHaveLength(0);
  });

  it('sortownia: nieparzyste pojemniki jadą w bok, parzyste prosto', () => {
    // Dok -> taśma -> taśma (pod skanerem) -> magazyn; ramię zdejmuje nieparzyste do drugiego magazynu.
    // Skaner patrzy na pole drugiej taśmy, bo ramię reaguje w następnym kroku (przed ruchem taśm).
    const b = new Builder();
    const dock = b.machine('DISPENSER', 0, 1);
    const belt = b.machine('CONVEYOR', 1, 1);
    const belt2 = b.machine('CONVEYOR', 2, 1);
    const scanner = b.machine('SCANNER', 2, 0, 'S');
    const arm = b.machine('ARM', 2, 2, 'S');
    const odd = b.machine('STORAGE', 2, 3);
    const even = b.machine('STORAGE', 3, 1);
    const on = b.gate('NOT'); // stałe 1: taśmy jadą cały czas
    b.link(on, belt);
    b.link(on, belt2);
    // Pin 1 skanera to bit 1 liczby pojemnika. Ramię zdejmuje nieparzyste z taśmy.
    const scanPort = findPort(b.project.circuit, scanner)!.id;
    const armPort = findPort(b.project.circuit, arm)!.id;
    const r = connect(b.project.circuit, { componentId: scanPort, pin: 1 }, { componentId: armPort, pin: 0 });
    if (!r.ok) throw new Error(r.reason);
    b.project = { ...b.project, circuit: r.circuit };

    // Dok dostaje zbocze co 4 kroki z przełącznika.
    const sw = addComponent(b.project.circuit, 'SWITCH', 0, 0);
    b.project = { ...b.project, circuit: sw.circuit };
    b.link(sw.id, dock);

    const sorted: Record<string, number[]> = { [odd]: [], [even]: [] };
    // Liczba na pojemniku po jego numerze kolejnym (zdarzenie dostarczenia podaje numer i magazyn).
    const valueOf = new Map<number, number>();
    let run = b.start();
    for (let i = 0; i < 80; i++) {
      for (const c of run.world.crates) if (c.no !== undefined) valueOf.set(c.no, c.value);
      run = tick(b.project, run, { [sw.id]: i % 4 === 0 });
      for (const e of run.world.events ?? []) {
        if (e.kind === 'delivered' && e.machine) sorted[e.machine].push(valueOf.get(e.no)!);
      }
    }
    expect(sorted[odd].length + sorted[even].length).toBeGreaterThanOrEqual(16);
    expect(sorted[odd].length).toBeGreaterThan(0);
    expect(sorted[even].length).toBeGreaterThan(0);
    expect(sorted[odd].every((v) => v % 2 === 1)).toBe(true);
    expect(sorted[even].every((v) => v % 2 === 0)).toBe(true);
  });

  it('timer włącza się i wyłącza w rytmie kroków świata', () => {
    const b = new Builder();
    const pistonPort = b.machine('PISTON', 0, 0);
    const timer = addComponent(b.project.circuit, 'TIMER', 0, 0);
    b.project = { ...b.project, circuit: setTimer(timer.circuit, timer.id, { on: 2, off: 3 }) };
    b.link(timer.id, pistonPort);
    const values: number[] = [];
    let run = b.start();
    for (let i = 0; i < 10; i++) {
      values.push(run.sim.values[timer.id] ? 1 : 0);
      run = tick(b.project, run, {});
    }
    expect(values).toEqual([1, 1, 0, 0, 0, 1, 1, 0, 0, 0]);
  });

});

describe('opóźniacz (timer)', () => {
  /** Przełącznik -> opóźniacz -> lampka; zwraca wartości lampki w kolejnych krokach. */
  function delayed(steps: number, pattern: boolean[], loops = false) {
    let circuit = createCircuit();
    const sw = addComponent(circuit, 'SWITCH', 0, 0);
    const d = addComponent(sw.circuit, 'DELAY', 0, 0);
    const lamp = addComponent(d.circuit, 'LAMP', 0, 0);
    circuit = setDelay(lamp.circuit, d.id, steps);
    const link = (from: string, to: string) => {
      const r = connect(circuit, { componentId: from, pin: 0 }, { componentId: to, pin: 0 });
      if (!r.ok) throw new Error(r.reason);
      circuit = r.circuit;
    };
    if (loops) {
      const not = addComponent(circuit, 'NOT', 0, 0);
      circuit = not.circuit;
      link(d.id, not.id);
      link(not.id, d.id);
    } else link(sw.id, d.id);
    link(d.id, lamp.id);
    const project: Project = { circuit, world: createWorld(2, 2) };
    const world = initialWorldState(project.world);
    let run: Run = { world, sim: settleRun(project, world, { [sw.id]: pattern[0] }) };
    const out: number[] = [];
    for (let i = 0; i < pattern.length; i++) {
      out.push(run.sim.values[lamp.id] ? 1 : 0);
      expect(run.sim.status).toBe('stable');
      run = tick(project, run, { [sw.id]: pattern[i + 1] ?? false });
    }
    return out;
  }

  it('wyjście powtarza wejście sprzed N kroków', () => {
    const input = [1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0].map(Boolean);
    expect(delayed(3, input)).toEqual([0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1]);
  });

  it('krótki impuls przechodzi w całości', () => {
    const input = [0, 1, 0, 0, 0, 0, 0, 0].map(Boolean);
    expect(delayed(5, input)).toEqual([0, 0, 0, 0, 0, 0, 1, 0]);
  });

  it('opóźniacz z bramką NOT w pętli to stabilny zegar (okres 2N)', () => {
    const run = delayed(2, Array(12).fill(false), true);
    expect(run).toEqual([0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);
    // Ten sam wynik przy ponownym uruchomieniu (deterministyczność).
    expect(delayed(2, Array(12).fill(false), true)).toEqual(run);
  });
});

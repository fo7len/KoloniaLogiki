import {
  addPort,
  findPort,
  flatten,
  inKey,
  outKey,
  pinCounts,
  removeComponent,
  settle,
  timerValue,
} from '../engine';
import type { Circuit, Inputs, SimulationResult, Values } from '../engine';
import { MACHINE_DEFS, placeMachine, readSensors, removeMachine, stepWorld } from '../world';
import type { Cell, Dir, MachineKind, Signals, WorldLayout, WorldState } from '../world';

/** Połączenie świata z logiką. Czysty TypeScript, bez Reacta. */

/** Wszystko, co buduje użytkownik: układ logiczny i świat. Jedna wersja = jeden wpis historii. */
export interface Project {
  circuit: Circuit;
  world: WorldLayout;
}

/**
 * Kolejki opóźniaczy: dla klucza wyjścia opóźniacza ostatnie N wartości jego wejścia,
 * od najstarszej. Pierwsza wartość to bieżące wyjście opóźniacza.
 */
export type DelayState = Record<string, boolean[]>;

/** Przebieg: stan świata i ustabilizowany układ logiczny dla tego stanu. */
export interface Run {
  world: WorldState;
  sim: SimulationResult;
  /** Brak = wszystkie opóźniacze zaczynają od zera. */
  delays?: DelayState;
}

/** Opóźniacze układu: klucz wyjścia, klucz wejścia i liczba kroków. */
export function delayLines(project: Project): { key: string; input: string; steps: number }[] {
  if (!project.circuit.components.some((c) => c.kind === 'DELAY')) return [];
  return flatten(project.circuit).flatMap((n) =>
    n.delay ? [{ key: n.key, input: n.delay.input, steps: n.delay.steps }] : [],
  );
}

/**
 * Przesuwa kolejki opóźniaczy o jeden krok świata: na koniec trafia wartość wejścia
 * z ustabilizowanej logiki, z początku wypada najstarsza. Długość kolejki = opóźnienie.
 */
export function advanceDelays(project: Project, delays: DelayState | undefined, values: Values): DelayState {
  const next: DelayState = {};
  for (const line of delayLines(project)) {
    const queue = fitQueue(delays?.[line.key], line.steps);
    next[line.key] = [...queue.slice(1), values[line.input] === true];
  }
  return next;
}

/** Kolejka o długości `steps` (po zmianie opóźnienia zachowuje najnowsze wartości). */
function fitQueue(queue: boolean[] | undefined, steps: number): boolean[] {
  const q = queue ?? [];
  if (q.length === steps) return q;
  if (q.length > steps) return q.slice(q.length - steps);
  return [...Array.from({ length: steps - q.length }, () => false), ...q];
}

/** Wejścia logiki: przełączniki ustawione przez użytkownika i czujniki odczytane ze świata. */
export function logicInputs(
  project: Project,
  world: WorldState,
  switches: Inputs,
  delays?: DelayState,
): Inputs {
  const sensors = readSensors(project.world, world);
  const inputs: Inputs = { ...switches };
  for (const line of delayLines(project)) inputs[line.key] = fitQueue(delays?.[line.key], line.steps)[0];
  for (const c of project.circuit.components) {
    // Timer liczy czas w krokach świata, więc działa tak samo przy "Start" i przy "Krok".
    if (c.kind === 'TIMER') inputs[c.id] = timerValue(c.timer, world.tick);
    if (c.kind !== 'SENSOR' || !c.machineId) continue;
    const reading = sensors[c.machineId] ?? [];
    for (let p = 0; p < pinCounts(c).outputs; p++) inputs[outKey(c.id, p)] = reading[p] === true;
  }
  return inputs;
}

/** Sygnały dla maszyn: to, co dociera do kolejnych wejść ich portów na planszy logiki. */
export function actuatorSignals(circuit: Circuit, values: Values): Signals {
  const signals: Signals = {};
  for (const c of circuit.components) {
    if (c.kind !== 'ACTUATOR' || !c.machineId) continue;
    signals[c.machineId] = Array.from(
      { length: pinCounts(c).inputs },
      (_, p) => values[inKey(c.id, p)] === true,
    );
  }
  return signals;
}

/** Stabilizuje logikę dla bieżącego stanu świata. `previous` zachowuje pamięć układu. */
export function settleRun(
  project: Project,
  world: WorldState,
  switches: Inputs,
  previous?: Values,
  delays?: DelayState,
): SimulationResult {
  return settle(project.circuit, logicInputs(project, world, switches, delays), {
    initial: previous,
  });
}

/**
 * Jeden krok czasu:
 * 1) maszyny dostają sygnały z ustabilizowanej logiki,
 * 2) świat wykonuje krok,
 * 3) opóźniacze zapamiętują wejścia z tego kroku,
 * 4) logika stabilizuje się dla nowych odczytów czujników i wyjść opóźniaczy.
 * Dzięki temu `run.sim` zawsze pasuje do `run.world` i plansza pokazuje aktualny stan.
 */
export function tick(project: Project, run: Run, switches: Inputs): Run {
  const signals = actuatorSignals(project.circuit, run.sim.values);
  const world = stepWorld(project.world, run.world, signals);
  const delays = advanceDelays(project, run.delays, run.sim.values);
  return { world, delays, sim: settleRun(project, world, switches, run.sim.values, delays) };
}

/** Stawia maszynę w świecie i (jeśli ma rolę w logice) jej port na planszy. */
export function addMachine(
  project: Project,
  kind: MachineKind,
  cell: Cell,
  dir: Dir,
  portAt: (
    circuit: Circuit,
    kind: 'SENSOR' | 'ACTUATOR',
    pinCount: number,
  ) => { x: number; y: number },
): { project: Project; machineId: string } | null {
  const placed = placeMachine(project.world, kind, cell, dir);
  if (!placed) return null;
  const { role, pins } = MACHINE_DEFS[kind];
  if (role === 'none') {
    return { project: { ...project, world: placed.layout }, machineId: placed.id };
  }
  const portKind = role === 'sensor' ? 'SENSOR' : 'ACTUATOR';
  const pos = portAt(project.circuit, portKind, pins);
  const port = addPort(project.circuit, portKind, placed.id, pos.x, pos.y, pins);
  return { project: { ...project, circuit: port.circuit, world: placed.layout }, machineId: placed.id };
}

/** Usuwa maszynę razem z jej portem i przewodami portu. */
export function deleteMachine(project: Project, machineId: string): Project {
  const port = findPort(project.circuit, machineId);
  return {
    ...project,
    world: removeMachine(project.world, machineId),
    circuit: port ? removeComponent(project.circuit, port.id) : project.circuit,
  };
}

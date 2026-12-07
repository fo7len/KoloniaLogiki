import { evaluateGate } from './definitions';
import { flatten } from './flatten';
import type { FlatNode } from './flatten';
import type { Circuit } from './types';

/**
 * Stan wejść ustawiany z zewnątrz (interfejs albo test).
 * Klucz to `outKey(id, pin)`, dla zwykłego przełącznika po prostu jego id.
 */
export type Inputs = Record<string, boolean>;
/**
 * Wartości sygnałów. Klucz `outKey(id, pin)` to wyjście elementu, a `inKey(id, pin)`
 * to sygnał docierający do lampki albo maszyny. Dla elementów z jednym pinem to po prostu id.
 */
export type Values = Record<string, boolean>;

export interface SimulationResult {
  values: Values;
  status: 'stable' | 'oscillating';
  /** Liczba kroków potrzebna do ustabilizowania się układu. */
  ticks: number;
  /** Okres oscylacji w krokach (tylko gdy `status === 'oscillating'`). */
  period: number | null;
  /** Elementy, których sygnał nie przestaje się zmieniać. */
  oscillating: string[];
}

export interface SettleOptions {
  /** Stan początkowy (np. poprzedni stan układu: dzięki temu działa pamięć). */
  initial?: Values;
  maxTicks?: number;
}

const DEFAULT_MAX_TICKS = 10_000;

function stepNodes(nodes: FlatNode[], inputs: Inputs, previous: Values): Values {
  const next: Values = {};
  for (const n of nodes) {
    if (n.op === 'IN') {
      next[n.key] = inputs[n.key] === true;
      continue;
    }
    // Niepodłączone wejście ma wartość 0.
    const ins = n.sources.map((s) => (s === null ? false : previous[s] === true));
    next[n.key] = n.op === 'BUF' ? ins[0] === true : evaluateGate(n.op, ins);
  }
  return next;
}

/**
 * Jeden krok czasu: każdy element liczy swoje wyjście na podstawie wyjść
 * z POPRZEDNIEGO kroku (opóźnienie jednego kroku na element).
 * To właśnie opóźnienie pozwala na pętle ze sprzężeniem zwrotnym, czyli na pamięć.
 */
export function step(
  circuit: Circuit,
  inputs: Inputs,
  previous: Values,
): Values {
  return stepNodes(flatten(circuit), inputs, previous);
}

/**
 * Liczenie po kolei (każdy element widzi już nowe wartości elementów przed nim), aż nic się nie zmienia.
 * Rozstrzyga wyścigi, w których liczenie wszystkich naraz krąży bez końca, choć układ ma stan stabilny:
 * np. zatrzask SR z dwóch NOR zaraz po zbudowaniu (obie bramki 1 -> obie 0 -> obie 1...). Prawdziwy
 * układ wpadłby w jeden ze stanów; tu wygrywa zawsze ten sam (kolejność tworzenia), więc wynik jest
 * powtarzalny. Zwraca null, gdy stanu stabilnego tak nie ma (prawdziwy oscylator, np. NOT w pętli).
 */
function settleSequential(nodes: FlatNode[], inputs: Inputs, from: Values): Values | null {
  const v: Values = { ...from };
  for (let pass = 0; pass <= nodes.length + 1; pass++) {
    let changed = false;
    for (const n of nodes) {
      const value =
        n.op === 'IN'
          ? inputs[n.key] === true
          : n.op === 'BUF'
            ? n.sources[0] !== null && v[n.sources[0]] === true
            : evaluateGate(
                n.op,
                n.sources.map((s) => (s === null ? false : v[s] === true)),
              );
      if ((v[n.key] === true) !== value) {
        v[n.key] = value;
        changed = true;
      }
    }
    if (!changed) return v;
  }
  return null;
}

function changingIds(nodes: FlatNode[], states: Values[]): string[] {
  return nodes
    .filter((n) => states.some((s) => (s[n.key] === true) !== (states[0][n.key] === true)))
    .map((n) => n.key);
}

/**
 * Wykonuje kroki aż układ się ustabilizuje albo wpadnie w cykl.
 * Ponieważ układ jest deterministyczny, powtórzenie się dowolnego stanu oznacza,
 * że sygnał będzie się zmieniał w nieskończoność; wykrycie tego nie wymaga limitu czasu.
 */
export function settle(
  circuit: Circuit,
  inputs: Inputs,
  options: SettleOptions = {},
): SimulationResult {
  const nodes = flatten(circuit);
  const maxTicks = options.maxTicks ?? DEFAULT_MAX_TICKS;
  const keyOf = (v: Values) => nodes.map((n) => (v[n.key] ? '1' : '0')).join('');

  const start: Values = {};
  for (const n of nodes) start[n.key] = options.initial?.[n.key] === true;

  const states: Values[] = [start];
  const seen = new Map<string, number>([[keyOf(start), 0]]);

  for (let tick = 1; tick <= maxTicks; tick++) {
    const current = states[states.length - 1];
    const next = stepNodes(nodes, inputs, current);
    const first = seen.get(keyOf(next));

    if (first !== undefined) {
      if (first === states.length - 1) {
        return { values: current, status: 'stable', ticks: tick - 1, period: null, oscillating: [] };
      }
      const cycle = states.slice(first);
      // Wyścig z wyjściem (stan stabilny istnieje): wynikiem jest ten stan, a nie oscylacja.
      const fixed = settleSequential(nodes, inputs, cycle[0]);
      if (fixed) return { values: fixed, status: 'stable', ticks: tick, period: null, oscillating: [] };
      return {
        values: cycle[0],
        status: 'oscillating',
        ticks: tick,
        period: cycle.length,
        oscillating: changingIds(nodes, cycle),
      };
    }

    seen.set(keyOf(next), states.length);
    states.push(next);
  }

  const last = states[states.length - 1];
  const before = states[states.length - 2] ?? last;
  return {
    values: last,
    status: 'oscillating',
    ticks: maxTicks,
    period: null,
    oscillating: changingIds(nodes, [last, before]),
  };
}

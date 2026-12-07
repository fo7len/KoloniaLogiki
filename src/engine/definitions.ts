import type { Component, ComponentKind, GateKind, TimerConfig } from './types';

export interface ComponentDef {
  readonly inputs: number;
  readonly outputs: number;
}

/**
 * Domyślna liczba pinów każdego rodzaju elementu. Nowy element = nowy wpis tutaj + w `evaluateGate`.
 * Porty maszyn mogą mieć więcej pinów (pole `pins`).
 */
export const COMPONENT_DEFS: Record<ComponentKind, ComponentDef> = {
  SWITCH: { inputs: 0, outputs: 1 },
  PUSH: { inputs: 0, outputs: 1 },
  LAMP: { inputs: 1, outputs: 0 },
  TIMER: { inputs: 0, outputs: 1 },
  DELAY: { inputs: 1, outputs: 1 },
  SENSOR: { inputs: 0, outputs: 1 },
  ACTUATOR: { inputs: 1, outputs: 0 },
  AND: { inputs: 2, outputs: 1 },
  OR: { inputs: 2, outputs: 1 },
  NOT: { inputs: 1, outputs: 1 },
  NAND: { inputs: 2, outputs: 1 },
  NOR: { inputs: 2, outputs: 1 },
  XOR: { inputs: 2, outputs: 1 },
  XNOR: { inputs: 2, outputs: 1 },
};

export const GATE_KINDS: readonly GateKind[] = ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR'];

export function isGate(kind: ComponentKind): kind is GateKind {
  return (GATE_KINDS as readonly ComponentKind[]).includes(kind);
}

/** Wejścia układu: ich stan ustawia się z zewnątrz (przełącznik, przycisk, zegar, czujnik ze świata). */
export function isInputKind(kind: ComponentKind): boolean {
  return kind === 'SWITCH' || kind === 'PUSH' || kind === 'TIMER' || kind === 'SENSOR';
}

/** Przycisk w podziemiu: domyślny i najdłuższy czas wciśnięcia. */
export const DEFAULT_PUSH_HOLD = 4;
export const MAX_PUSH_HOLD = 8;

export function clampHold(n: number): number {
  return Math.min(MAX_PUSH_HOLD, Math.max(1, Math.round(n)));
}

export const DEFAULT_TIMER: TimerConfig = { on: 2, off: 2 };

/** Opóźniacz: domyślne i największe opóźnienie w krokach świata. */
export const DEFAULT_DELAY = 3;
export const MAX_DELAY = 20;

export function clampDelay(n: number): number {
  return Math.min(MAX_DELAY, Math.max(1, Math.round(n)));
}

/** Bramki, którym można zmienić liczbę wejść, i największa liczba wejść. */
export const MULTI_INPUT_GATES: readonly ComponentKind[] = ['AND', 'OR'];
export const MAX_GATE_INPUTS = 4;

/** Wartość timera w danym kroku świata (krok 0 zaczyna fazę włączoną). */
export function timerValue(timer: TimerConfig | undefined, tick: number): boolean {
  const { on, off } = timer ?? DEFAULT_TIMER;
  const period = Math.max(1, on + off);
  return tick % period < on;
}

/** Wyjścia układu: pokazują sygnał, który do nich dociera (lampka, maszyna w świecie). */
export function isOutputKind(kind: ComponentKind): boolean {
  return kind === 'LAMP' || kind === 'ACTUATOR';
}

/** Rzeczywista liczba pinów elementu (uwzględnia porty wielopinowe i bramki z większą liczbą wejść). */
export function pinCounts(component: Component): ComponentDef {
  if (component.inputs !== undefined && MULTI_INPUT_GATES.includes(component.kind)) {
    return { inputs: Math.min(MAX_GATE_INPUTS, Math.max(2, component.inputs)), outputs: 1 };
  }
  return component.pins ?? COMPONENT_DEFS[component.kind];
}

/**
 * Klucz wartości wyjścia `pin` elementu w wyniku symulacji.
 * Pin 0 to po prostu id elementu (zgodnie z elementami o jednym wyjściu).
 */
export function outKey(id: string, pin = 0): string {
  return pin === 0 ? id : `${id}#${pin}`;
}

/** Klucz wartości docierającej do wejścia `pin` lampki albo maszyny (pin 0 to id elementu). */
export function inKey(id: string, pin = 0): string {
  return pin === 0 ? id : `${id}@${pin}`;
}

export function evaluateGate(kind: GateKind, inputs: readonly boolean[]): boolean {
  const and = inputs.length > 0 && inputs.every(Boolean);
  const or = inputs.some(Boolean);
  // XOR wielu wejść: 1, gdy włączonych wejść jest nieparzyście wiele.
  const xor = inputs.filter(Boolean).length % 2 === 1;
  switch (kind) {
    case 'AND':
      return and;
    case 'OR':
      return or;
    case 'NOT':
      return !inputs[0];
    case 'NAND':
      return !and;
    case 'NOR':
      return !or;
    case 'XOR':
      return xor;
    case 'XNOR':
      return !xor;
  }
}

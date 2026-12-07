import {
  DEFAULT_DELAY,
  DEFAULT_TIMER,
  MAX_GATE_INPUTS,
  MULTI_INPUT_GATES,
  clampDelay,
  clampHold,
  isGate,
  outKey,
  pinCounts,
} from './definitions';
import type { Circuit, Component, ComponentKind, PinRef, TimerConfig, Wire } from './types';

/**
 * Operacje na układzie. Wszystkie funkcje są czyste: nie zmieniają przekazanego
 * układu, tylko zwracają nowy. Dzięki temu cofanie/ponawianie to zwykła lista
 * poprzednich wersji układu.
 */

export function createCircuit(): Circuit {
  return { components: [], wires: [], nextId: 1 };
}

export function findComponent(circuit: Circuit, id: string): Component | undefined {
  return circuit.components.find((c) => c.id === id);
}

export function addComponent(
  circuit: Circuit,
  kind: ComponentKind,
  x: number,
  y: number,
): { circuit: Circuit; id: string } {
  const id = `c${circuit.nextId}`;
  const component: Component =
    kind === 'TIMER'
      ? { id, kind, x, y, timer: { ...DEFAULT_TIMER } }
      : kind === 'DELAY'
        ? { id, kind, x, y, delay: DEFAULT_DELAY }
        : { id, kind, x, y };
  return {
    id,
    circuit: {
      ...circuit,
      nextId: circuit.nextId + 1,
      components: [...circuit.components, component],
    },
  };
}

/** Zmienia ustawienia timera (długości faz, co najmniej 1 krok każda). */
export function setTimer(circuit: Circuit, id: string, timer: TimerConfig): Circuit {
  const current = findComponent(circuit, id);
  if (current?.kind !== 'TIMER') return circuit;
  const next = { on: Math.max(1, Math.round(timer.on)), off: Math.max(1, Math.round(timer.off)) };
  if (current.timer?.on === next.on && current.timer?.off === next.off) return circuit;
  return {
    ...circuit,
    components: circuit.components.map((c) => (c.id === id ? { ...c, timer: next } : c)),
  };
}

function updateComponent(circuit: Circuit, id: string, change: (c: Component) => Component): Circuit {
  return { ...circuit, components: circuit.components.map((c) => (c.id === id ? change(c) : c)) };
}

/** Usuwa przewody do nieistniejących już pinów jednego elementu. */
function pruneWiresOf(circuit: Circuit, id: string): Circuit {
  const c = findComponent(circuit, id);
  if (!c) return circuit;
  const { inputs, outputs } = pinCounts(c);
  const valid = (w: Wire) =>
    (w.to.componentId !== id || w.to.pin < inputs) && (w.from.componentId !== id || w.from.pin < outputs);
  return circuit.wires.every(valid) ? circuit : { ...circuit, wires: circuit.wires.filter(valid) };
}

/** Czas wciśnięcia przycisku w podziemiu (1-8 kroków świata). */
export function setHold(circuit: Circuit, id: string, steps: number): Circuit {
  const current = findComponent(circuit, id);
  const hold = clampHold(steps);
  if (current?.kind !== 'PUSH' || current.hold === hold) return circuit;
  return updateComponent(circuit, id, (c) => ({ ...c, hold }));
}

/** Zmienia opóźnienie opóźniacza (1-20 kroków). */
export function setDelay(circuit: Circuit, id: string, steps: number): Circuit {
  const current = findComponent(circuit, id);
  const delay = clampDelay(steps);
  if (current?.kind !== 'DELAY' || current.delay === delay) return circuit;
  return updateComponent(circuit, id, (c) => ({ ...c, delay }));
}

/** Zmienia liczbę wejść bramki AND/OR (2-4); przewody do usuniętych wejść znikają. */
export function setGateInputs(circuit: Circuit, id: string, inputs: number): Circuit {
  const current = findComponent(circuit, id);
  if (!current || !MULTI_INPUT_GATES.includes(current.kind)) return circuit;
  const next = Math.min(MAX_GATE_INPUTS, Math.max(2, Math.round(inputs)));
  if (pinCounts(current).inputs === next) return circuit;
  return pruneWiresOf(updateComponent(circuit, id, (c) => ({ ...c, inputs: next })), id);
}

/**
 * Zamienia rodzaj bramki (np. AND na NAND). Przewody zostają na pinach, które
 * istnieją w nowej bramce; liczba wejść przechodzi tylko między AND i OR.
 */
export function swapGate(circuit: Circuit, id: string, kind: ComponentKind): Circuit {
  const current = findComponent(circuit, id);
  if (!current || !isGate(current.kind) || !isGate(kind) || current.kind === kind) return circuit;
  const keep = MULTI_INPUT_GATES.includes(kind) ? current.inputs : undefined;
  const changed = updateComponent(circuit, id, ({ inputs: _old, ...rest }) =>
    keep !== undefined ? { ...rest, kind, inputs: keep } : { ...rest, kind },
  );
  return pruneWiresOf(changed, id);
}

/** Dodaje element i od razu uzupełnia jego dodatkowe pola (port maszyny). */
function addWith(
  circuit: Circuit,
  kind: ComponentKind,
  x: number,
  y: number,
  extra: Partial<Component>,
): { circuit: Circuit; id: string } {
  const result = addComponent(circuit, kind, x, y);
  return {
    id: result.id,
    circuit: {
      ...result.circuit,
      components: result.circuit.components.map((c) =>
        c.id === result.id ? { ...c, ...extra } : c,
      ),
    },
  };
}

/**
 * Dodaje port maszyny ze świata (czujnika albo maszyny wykonawczej).
 * `pinCount` > 1 dla maszyn z wieloma sygnałami (skaner).
 */
export function addPort(
  circuit: Circuit,
  kind: 'SENSOR' | 'ACTUATOR',
  machineId: string,
  x: number,
  y: number,
  pinCount = 1,
): { circuit: Circuit; id: string } {
  const pins =
    pinCount === 1
      ? undefined
      : kind === 'SENSOR'
        ? { inputs: 0, outputs: pinCount }
        : { inputs: pinCount, outputs: 0 };
  return addWith(circuit, kind, x, y, pins ? { machineId, pins } : { machineId });
}

export function findPort(circuit: Circuit, machineId: string): Component | undefined {
  return circuit.components.find((c) => c.machineId === machineId);
}

/** Usuwa element razem ze wszystkimi przewodami, które do niego prowadzą. */
export function removeComponent(circuit: Circuit, id: string): Circuit {
  return {
    ...circuit,
    components: circuit.components.filter((c) => c.id !== id),
    wires: circuit.wires.filter((w) => w.from.componentId !== id && w.to.componentId !== id),
  };
}

/** Zwraca ten sam obiekt, jeśli położenie się nie zmieniło. */
export function moveComponent(circuit: Circuit, id: string, x: number, y: number): Circuit {
  const current = findComponent(circuit, id);
  if (!current || (current.x === x && current.y === y)) return circuit;
  return {
    ...circuit,
    components: circuit.components.map((c) => (c.id === id ? { ...c, x, y } : c)),
  };
}

export type ConnectError = 'unknown-component' | 'invalid-pin';
export type ConnectResult =
  | { ok: true; circuit: Circuit; wireId: string }
  | { ok: false; reason: ConnectError };

/**
 * Łączy wyjście `from` z wejściem `to`.
 * - Jedno wejście może mieć tylko jeden przewód: nowy przewód zastępuje stary.
 * - Jedno wyjście może zasilać wiele wejść.
 * - Połączenie identyczne z istniejącym nic nie zmienia (zwraca ten sam układ).
 */
export function connect(
  circuit: Circuit,
  from: PinRef,
  to: PinRef,
): ConnectResult {
  const source = findComponent(circuit, from.componentId);
  const target = findComponent(circuit, to.componentId);
  if (!source || !target) return { ok: false, reason: 'unknown-component' };

  const validOutput =
    Number.isInteger(from.pin) && from.pin >= 0 && from.pin < pinCounts(source).outputs;
  const validInput =
    Number.isInteger(to.pin) && to.pin >= 0 && to.pin < pinCounts(target).inputs;
  if (!validOutput || !validInput) return { ok: false, reason: 'invalid-pin' };

  const existing = wireIntoPin(circuit, to);
  if (existing && existing.from.componentId === from.componentId && existing.from.pin === from.pin) {
    return { ok: true, circuit, wireId: existing.id };
  }

  const wireId = `w${circuit.nextId}`;
  const wires = circuit.wires.filter((w) => w !== existing);
  return {
    ok: true,
    wireId,
    circuit: {
      ...circuit,
      nextId: circuit.nextId + 1,
      wires: [...wires, { id: wireId, from: { ...from }, to: { ...to } }],
    },
  };
}

export function disconnect(circuit: Circuit, wireId: string): Circuit {
  if (!circuit.wires.some((w) => w.id === wireId)) return circuit;
  return { ...circuit, wires: circuit.wires.filter((w) => w.id !== wireId) };
}

export function wireIntoPin(circuit: Circuit, to: PinRef): Wire | undefined {
  return circuit.wires.find((w) => w.to.componentId === to.componentId && w.to.pin === to.pin);
}

/**
 * Sygnał docierający do wejścia `to`: wartość wyjścia, z którego biegnie przewód
 * (wejście bez przewodu = 0). Bez `inKey`, bo dla bramek pin 0
 * dzieli klucz z wyjściem (samo id), więc pokazywałby wyjście bramki.
 */
export function inputValue(circuit: Circuit, values: Readonly<Record<string, boolean>>, to: PinRef): boolean {
  const w = wireIntoPin(circuit, to);
  return w ? values[outKey(w.from.componentId, w.from.pin)] === true : false;
}

/**
 * Tekstowy odcisk struktury układu (elementy i połączenia, bez położeń).
 * Przydaje się do sprawdzania, czy trzeba coś przeliczyć po przesunięciu elementu.
 */
export function structureKey(circuit: Circuit): string {
  const parts = circuit.components
    .map(
      (c) =>
        `${c.id}:${c.kind}${c.timer ? `:${c.timer.on}/${c.timer.off}` : ''}` +
        `${c.delay !== undefined ? `:d${c.delay}` : ''}${c.inputs !== undefined ? `:i${c.inputs}` : ''}` +
        `${c.pins ? `:p${c.pins.inputs}/${c.pins.outputs}` : ''}`,
    )
    .join(',');
  const links = circuit.wires
    .map((w) => `${w.from.componentId}.${w.from.pin}>${w.to.componentId}.${w.to.pin}`)
    .join(',');
  return `${parts}|${links}`;
}

import {
  DEFAULT_DELAY,
  clampDelay,
  isGate,
  isInputKind,
  isOutputKind,
  inKey,
  outKey,
  pinCounts,
} from './definitions';
import type { Circuit, GateKind } from './types';

/**
 * Węzeł spłaszczonego układu. Każdy ma dokładnie jedno wyjście, zapisane w wynikach
 * symulacji pod kluczem `key`:
 * - IN: wartość ustawiana z zewnątrz (`inputs[key]`), np. przełącznik albo pin czujnika,
 * - BUF: przepisuje wartość swojego jedynego źródła (lampka, pin maszyny),
 * - bramka: liczy funkcję logiczną.
 */
export interface FlatNode {
  key: string;
  op: 'IN' | 'BUF' | GateKind;
  /** Klucze węzłów, z których idą przewody do kolejnych wejść (null = niepodłączone). */
  sources: (string | null)[];
  /**
   * Tylko wyjście opóźniacza (węzeł IN): o ile kroków świata opóźnia i klucz węzła,
   * który czyta jego wejście. Kolejkę wartości prowadzi przebieg (`game/runtime.ts`).
   */
  delay?: { steps: number; input: string };
}

/** Klucz węzła czytającego wejście opóźniacza. */
export function delayInputKey(key: string): string {
  return `${key}@d`;
}

/**
 * Zamienia układ (z portami o wielu pinach i opóźniaczami) na listę prostych węzłów.
 * Dzięki temu rdzeń symulacji (`settle`) zna tylko trzy rodzaje węzłów.
 */
export function flatten(circuit: Circuit): FlatNode[] {
  const incoming = new Map<string, string>();
  for (const w of circuit.wires) {
    incoming.set(`${w.to.componentId}:${w.to.pin}`, outKey(w.from.componentId, w.from.pin));
  }
  const source = (id: string, pin: number) => incoming.get(`${id}:${pin}`) ?? null;

  const nodes: FlatNode[] = [];
  for (const c of circuit.components) {
    const pins = pinCounts(c);

    if (c.kind === 'DELAY') {
      // Wyjście to wartość z zewnątrz (z kolejki przebiegu), więc pętla przez opóźniacz
      // nie oscyluje w `settle`; wejście czyta zwykły bufor.
      const key = c.id;
      const input = delayInputKey(key);
      nodes.push({ key, op: 'IN', sources: [], delay: { steps: clampDelay(c.delay ?? DEFAULT_DELAY), input } });
      nodes.push({ key: input, op: 'BUF', sources: [source(c.id, 0)] });
    } else if (isInputKind(c.kind)) {
      for (let p = 0; p < pins.outputs; p++) {
        nodes.push({ key: outKey(c.id, p), op: 'IN', sources: [] });
      }
    } else if (isOutputKind(c.kind)) {
      for (let p = 0; p < pins.inputs; p++) {
        nodes.push({ key: inKey(c.id, p), op: 'BUF', sources: [source(c.id, p)] });
      }
    } else if (isGate(c.kind)) {
      nodes.push({
        key: c.id,
        op: c.kind,
        sources: Array.from({ length: pins.inputs }, (_, p) => source(c.id, p)),
      });

    }
  }
  return nodes;
}

import type { Circuit, Component, Wire } from './types';

/**
 * Operacje na grupie elementów (zaznaczenie ramką): kopiowanie z przewodami
 * wewnątrz grupy. Czyste funkcje, jak reszta silnika.
 */

/** Fragment układu: elementy grupy i przewody biegnące tylko wewnątrz niej. */
export interface Fragment {
  components: Component[];
  wires: Wire[];
}

export function fragmentOf(circuit: Circuit, ids: readonly string[]): Fragment {
  const set = new Set(ids);
  return {
    components: circuit.components.filter((c) => set.has(c.id)),
    wires: circuit.wires.filter((w) => set.has(w.from.componentId) && set.has(w.to.componentId)),
  };
}

/**
 * Wkleja fragment przesunięty o (dx, dy): elementy i przewody dostają nowe id.
 * Porty maszyn nie są kopiowane (należą do maszyn).
 */
export function pasteFragment(
  circuit: Circuit,
  fragment: Fragment,
  dx: number,
  dy: number,
): { circuit: Circuit; ids: string[] } {
  let next = circuit;
  const map = new Map<string, string>();
  for (const c of fragment.components) {
    if (c.machineId) continue;
    const id = `c${next.nextId}`;
    map.set(c.id, id);
    const copy: Component = { ...c, id, x: c.x + dx, y: c.y + dy };
    next = { ...next, nextId: next.nextId + 1, components: [...next.components, copy] };
  }
  for (const w of fragment.wires) {
    const from = map.get(w.from.componentId);
    const to = map.get(w.to.componentId);
    if (!from || !to) continue;
    const id = `w${next.nextId}`;
    next = {
      ...next,
      nextId: next.nextId + 1,
      wires: [...next.wires, { id, from: { componentId: from, pin: w.from.pin }, to: { componentId: to, pin: w.to.pin } }],
    };
  }
  return { circuit: next, ids: [...map.values()] };
}

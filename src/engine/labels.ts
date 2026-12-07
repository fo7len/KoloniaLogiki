import type { Circuit, Component, ComponentKind } from './types';

const idNumber = (id: string) => parseInt(id.slice(1), 10);

function inCreationOrder(components: Component[]): Component[] {
  return components.sort((a, b) => idNumber(a.id) - idNumber(b.id));
}

/** Elementy danego rodzaju w kolejności tworzenia (stabilna, niezależna od położenia). */
export function componentsOfKind(circuit: Circuit, kind: ComponentKind): Component[] {
  return inCreationOrder(circuit.components.filter((c) => c.kind === kind));
}

/**
 * Czytelne nazwy wejść i wyjść: przełączniki to A, B, C..., przyciski P1, P2..., lampki to Q1, Q2..., zegary Z1..., timery T1...
 * Te same nazwy widać na planszy. Element z nazwą od autora poziomu pokazuje tę nazwę.
 */
export function assignLabels(circuit: Circuit): Record<string, string> {
  const labels: Record<string, string> = {};
  componentsOfKind(circuit, 'SWITCH').forEach((c, i) => {
    labels[c.id] = i < 26 ? String.fromCharCode(65 + i) : `S${i + 1}`;
  });
  componentsOfKind(circuit, 'LAMP').forEach((c, i) => {
    labels[c.id] = `Q${i + 1}`;
  });
  componentsOfKind(circuit, 'PUSH').forEach((c, i) => {
    labels[c.id] = `P${i + 1}`;
  });
  // Zegar (rodzaj TIMER) to Z1, Z2..., opóźniacz („Timer”) to T1, T2...
  componentsOfKind(circuit, 'TIMER').forEach((c, i) => {
    labels[c.id] = `Z${i + 1}`;
  });
  componentsOfKind(circuit, 'DELAY').forEach((c, i) => {
    labels[c.id] = `T${i + 1}`;
  });
  for (const c of circuit.components) if (c.name) labels[c.id] = c.name;
  return labels;
}

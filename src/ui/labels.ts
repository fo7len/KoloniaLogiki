import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { assignLabels } from '../engine';
import { machineNumbers } from '../world';
import { useSandbox } from '../store/sandboxStore';

/**
 * Nazwy widoczne na planszy: przełączniki A, B..., lampki Q1, Q2...,
 * a porty maszyn tak jak maszyny w świecie (np. "Piston 1").
 */
export function useComponentLabels(): Record<string, string> {
  const { t } = useTranslation();
  const circuit = useSandbox((s) => s.circuit);
  const world = useSandbox((s) => s.world);
  return useMemo(() => {
    const labels = assignLabels(circuit);
    const numbers = machineNumbers(world);
    for (const c of circuit.components) {
      const machine = c.machineId ? world.machines.find((m) => m.id === c.machineId) : undefined;
      if (machine) labels[c.id] = `${t(`machines.${machine.kind}.name`)} ${numbers[machine.id]}`;
    }
    return labels;
  }, [circuit, world, t]);
}

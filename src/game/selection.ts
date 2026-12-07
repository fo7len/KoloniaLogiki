import { findComponent } from '../engine';
import type { Component } from '../engine';
import { LOGIC_SCALE, canHoldCrate, cellKey, cellsUnder, findMachine, moveMachine } from '../world';
import type { Cell, Crate, Machine } from '../world';
import { LOGIC_CELL, occupancy } from '../ui/geometry';
import type { Project } from './runtime';
import { placeError, syncPorts, wireError } from './underground';

/**
 * Zaznaczenie wielu rzeczy naraz. Id rzeczy różnych rodzajów się nie powtarzają
 * (maszyna m..., pojemnik k..., klocek logiki c...), więc grupa to zwykła lista id.
 * Port maszyny w grupie zastępuje sama maszyna (port jeździ razem z nią).
 */

export type ItemType = 'component' | 'machine' | 'crate';

/** Rodzaj rzeczy o danym id w projekcie (null: nie ma jej). */
export function itemType(project: Project, id: string): ItemType | null {
  if (findComponent(project.circuit, id)) return 'component';
  if (findMachine(project.world, id)) return 'machine';
  if (project.world.crates.some((c) => c.id === id)) return 'crate';
  return null;
}

/** Id rzeczy w grupie: port maszyny zamienia się w id maszyny. */
export function groupId(project: Project, id: string): string {
  return findComponent(project.circuit, id)?.machineId ?? id;
}

/** Części grupy: rzeczy ze świata i klocki logiki (bez portów: jeżdżą z maszynami). */
export interface GroupParts {
  machines: Machine[];
  crates: Crate[];
  components: Component[];
}

export function groupParts(project: Project, ids: readonly string[]): GroupParts {
  const set = new Set(ids.map((id) => groupId(project, id)));
  const { world, circuit } = project;
  return {
    machines: world.machines.filter((m) => set.has(m.id)),
    crates: world.crates.filter((c) => set.has(c.id)),
    components: circuit.components.filter((c) => !c.machineId && set.has(c.id)),
  };
}

/** Czy w grupie są rzeczy ze świata (wtedy przesuwa się o całe pola świata). */
export function groupHasWorld(parts: GroupParts): boolean {
  return parts.machines.length + parts.crates.length > 0;
}

export type GroupMoveError = 'occupied' | 'logicBelow' | 'rock' | 'machine' | 'outside';

/**
 * Przesuwa grupę o (dx, dy) pól podziemia. Rzeczy ze świata przesuwają się o całe pola świata,
 * więc gdy są w grupie, przesunięcie musi być wielokrotnością LOGIC_SCALE. Zasady jak przy
 * przesuwaniu pojedynczo: maszyna na wolne pole, bez klocków logiki pod nią; klocek nie na skałę
 * ani pod maszynę; przewody nie mogą przejść przez skałę. Zwraca nowy projekt albo powód odmowy
 * (z polem świata albo punktem podziemia, w którym coś nie pasuje).
 */
export function moveGroupBy(
  project: Project,
  ids: readonly string[],
  dx: number,
  dy: number,
): { project: Project } | { error: GroupMoveError; cell?: Cell; point?: { x: number; y: number } } {
  const parts = groupParts(project, ids);
  const world0 = project.world;
  const hasWorld = groupHasWorld(parts);
  if ((dx === 0 && dy === 0) || (hasWorld && (dx % LOGIC_SCALE !== 0 || dy % LOGIC_SCALE !== 0))) {
    return { error: 'occupied' };
  }
  const wx = dx / LOGIC_SCALE;
  const wy = dy / LOGIC_SCALE;

  // 1. Świat: przesuwane rzeczy są zdejmowane i stawiane po kolei w nowych miejscach.
  let world = hasWorld
    ? {
        ...world0,
        machines: world0.machines.filter((m) => !parts.machines.includes(m)),
        crates: world0.crates.filter((c) => !parts.crates.includes(c)),
      }
    : world0;
  for (const m of parts.machines) {
    const to = { x: m.x + wx, y: m.y + wy };
    const withIt = { ...world, machines: [...world.machines, m] };
    const moved = moveMachine(withIt, m.id, to);
    if (moved === withIt) return { error: 'occupied', cell: to };
    world = moved;
  }
  for (const c of parts.crates) {
    const to = { x: c.x + wx, y: c.y + wy };
    if (!canHoldCrate(world, to)) return { error: 'occupied', cell: to };
    world = { ...world, crates: [...world.crates, { ...c, ...to }] };
  }

  // 2. Podziemie: klocki grupy o ten sam wektor, porty pod swoimi maszynami.
  const moving = new Set(parts.components.map((c) => c.id));
  const shift = (c: Component): Component => ({ ...c, x: c.x + dx * LOGIC_CELL, y: c.y + dy * LOGIC_CELL });
  let circuit =
    moving.size > 0
      ? { ...project.circuit, components: project.circuit.components.map((c) => (moving.has(c.id) ? shift(c) : c)) }
      : project.circuit;
  if (hasWorld) circuit = syncPorts(circuit, world);

  // 3. Sprawdzenie: klocki na wolnych polach, pod maszynami tylko ich porty, przewody całe.
  for (const c of circuit.components) {
    if (!moving.has(c.id)) continue;
    const why = placeError(circuit, world, c, c);
    if (why) return { error: why, point: { x: c.x, y: c.y } };
  }
  const taken = occupancy(circuit);
  const movedMachines = new Set(parts.machines.map((m) => m.id));
  for (const m of world.machines) {
    if (!movedMachines.has(m.id)) continue;
    const below = cellsUnder(m).some((cell) => {
      const owner = taken.get(cellKey(cell));
      return owner !== undefined && findComponent(circuit, owner)?.machineId !== m.id;
    });
    if (below) return { error: 'logicBelow', cell: { x: m.x, y: m.y } };
  }
  const touched = new Set([
    ...moving,
    ...circuit.components.filter((c) => c.machineId && movedMachines.has(c.machineId)).map((c) => c.id),
  ]);
  for (const w of circuit.wires) {
    if (!touched.has(w.from.componentId) && !touched.has(w.to.componentId)) continue;
    if (wireError(circuit, world, w.from, w.to)) return { error: 'rock' };
  }
  return { project: { ...project, world, circuit } };
}

import { MACHINE_DEFS, cellKey, isDirectional, rotateClockwise } from './machines';
import type { Cell, Crate, Machine, MachineConfig, MachineKind, WorldLayout } from './types';

/**
 * Operacje na układzie świata. Tak jak w `engine/circuit.ts` wszystkie są czyste:
 * zwracają nowy układ (albo ten sam obiekt, gdy nic się nie zmieniło).
 */

export const DEFAULT_WORLD_W = 14;
export const DEFAULT_WORLD_H = 9;

export function createWorld(width = DEFAULT_WORLD_W, height = DEFAULT_WORLD_H): WorldLayout {
  return { width, height, walls: [], machines: [], crates: [], rock: [], nextId: 1 };
}

export function inBounds(layout: WorldLayout, cell: Cell): boolean {
  return cell.x >= 0 && cell.y >= 0 && cell.x < layout.width && cell.y < layout.height;
}

/**
 * Zbiory ścian i mapy maszyn liczone raz na tablicę (układ jest niezmienny: każda zmiana tworzy nową
 * tablicę). Długość jest sprawdzana na wszelki wypadek.
 */
const keySets = new WeakMap<readonly string[], { n: number; set: Set<string> }>();
function keySet(keys: readonly string[]): Set<string> {
  let e = keySets.get(keys);
  if (!e || e.n !== keys.length) {
    e = { n: keys.length, set: new Set(keys) };
    keySets.set(keys, e);
  }
  return e.set;
}
const machineMaps = new WeakMap<readonly Machine[], { n: number; map: Map<string, Machine> }>();
function machineMap(machines: readonly Machine[]): Map<string, Machine> {
  let e = machineMaps.get(machines);
  if (!e || e.n !== machines.length) {
    const map = new Map<string, Machine>();
    // Pierwsza maszyna na polu wygrywa (jak przy szukaniu po kolei).
    for (const m of machines) {
      const k = cellKey(m);
      if (!map.has(k)) map.set(k, m);
    }
    e = { n: machines.length, map };
    machineMaps.set(machines, e);
  }
  return e.map;
}

export function isWall(layout: WorldLayout, cell: Cell): boolean {
  return keySet(layout.walls).has(cellKey(cell));
}

export function findMachine(layout: WorldLayout, id: string): Machine | undefined {
  return layout.machines.find((m) => m.id === id);
}

export function machineAt(layout: WorldLayout, cell: Cell): Machine | undefined {
  return machineMap(layout.machines).get(cellKey(cell));
}

export function crateAt(crates: readonly Crate[], cell: Cell): Crate | undefined {
  return crates.find((c) => c.x === cell.x && c.y === cell.y);
}

/** Pole bez ściany, maszyny i pojemnika. */
export function isEmptyCell(layout: WorldLayout, cell: Cell): boolean {
  return inBounds(layout, cell) && !isWall(layout, cell) && !machineAt(layout, cell) && !crateAt(layout.crates, cell);
}

export function placeMachine(
  layout: WorldLayout,
  kind: MachineKind,
  cell: Cell,
  dir: Machine['dir'] = 'E',
): { layout: WorldLayout; id: string } | null {
  if (!isEmptyCell(layout, cell)) return null;
  const id = `m${layout.nextId}`;
  const machine: Machine = { id, kind, dir, x: cell.x, y: cell.y };
  return { id, layout: { ...layout, nextId: layout.nextId + 1, machines: [...layout.machines, machine] } };
}

/** Zmienia ustawienia maszyny (łączy z dotychczasowymi). */
export function setMachineConfig(layout: WorldLayout, id: string, config: MachineConfig): WorldLayout {
  const machine = findMachine(layout, id);
  if (!machine) return layout;
  // Bez zmiany ten sam układ (kliknięcie wybranej już opcji nie resetuje biegu i nie dokłada cofania).
  const merged = { ...machine.config, ...config };
  if (JSON.stringify(merged) === JSON.stringify({ ...machine.config })) return layout;
  return { ...layout, machines: layout.machines.map((m) => (m.id === id ? { ...m, config: merged } : m)) };
}

/** Zmienia liczbę na pojemniku ustawionym na starcie. */
export function setCrateValue(layout: WorldLayout, id: string, value: number): WorldLayout {
  const crate = layout.crates.find((c) => c.id === id);
  if (!crate || crate.value === value) return layout;
  return { ...layout, crates: layout.crates.map((c) => (c.id === id ? { ...c, value } : c)) };
}

/** Czy pojemnik może stać na tym polu w układzie startowym (np. na taśmie, ale nie w tłoku). */
export function canHoldCrate(layout: WorldLayout, cell: Cell): boolean {
  if (!inBounds(layout, cell) || isWall(layout, cell) || crateAt(layout.crates, cell)) return false;
  const machine = machineAt(layout, cell);
  // Magazyn od razu by go zabrał.
  return !machine || (!MACHINE_DEFS[machine.kind].solid && machine.kind !== 'STORAGE');
}

export function placeCrate(layout: WorldLayout, cell: Cell, value = 0): { layout: WorldLayout; id: string } | null {
  if (!canHoldCrate(layout, cell)) return null;
  const id = `k${layout.nextId}`;
  return {
    id,
    layout: { ...layout, nextId: layout.nextId + 1, crates: [...layout.crates, { id, x: cell.x, y: cell.y, value }] },
  };
}

/** Stawia albo zdejmuje ścianę. Ścianę można postawić tylko na pustym polu. */
export function setWall(layout: WorldLayout, cell: Cell, wall: boolean): WorldLayout {
  const key = cellKey(cell);
  const has = layout.walls.includes(key);
  if (wall === has) return layout;
  if (!wall) return { ...layout, walls: layout.walls.filter((k) => k !== key) };
  if (!isEmptyCell(layout, cell)) return layout;
  return { ...layout, walls: [...layout.walls, key] };
}

export function removeMachine(layout: WorldLayout, id: string): WorldLayout {
  if (!findMachine(layout, id)) return layout;
  return { ...layout, machines: layout.machines.filter((m) => m.id !== id) };
}

export function removeCrate(layout: WorldLayout, id: string): WorldLayout {
  if (!layout.crates.some((c) => c.id === id)) return layout;
  return { ...layout, crates: layout.crates.filter((c) => c.id !== id) };
}

/**
 * Gumka: zdejmuje z pola najpierw pojemnik, potem maszynę, a na końcu ścianę. Zwraca też id usuniętej
 * maszyny, żeby można było usunąć jej port z planszy logiki.
 */
export function removeAt(layout: WorldLayout, cell: Cell): { layout: WorldLayout; machineId: string | null } {
  const crate = crateAt(layout.crates, cell);
  if (crate) return { layout: removeCrate(layout, crate.id), machineId: null };
  const machine = machineAt(layout, cell);
  if (machine) return { layout: removeMachine(layout, machine.id), machineId: machine.id };
  if (isWall(layout, cell)) return { layout: setWall(layout, cell, false), machineId: null };
  return { layout, machineId: null };
}

export function rotateMachine(layout: WorldLayout, id: string): WorldLayout {
  const machine = findMachine(layout, id);
  if (!machine || !isDirectional(machine.kind)) return layout;
  return { ...layout, machines: layout.machines.map((m) => (m.id === id ? { ...m, dir: rotateClockwise(m.dir) } : m)) };
}

/** Przenosi maszynę na wolne pole. Pojemnik na tym polu blokuje ruch. */
export function moveMachine(layout: WorldLayout, id: string, cell: Cell): WorldLayout {
  const machine = findMachine(layout, id);
  if (!machine || (machine.x === cell.x && machine.y === cell.y) || !isEmptyCell(layout, cell)) return layout;
  return { ...layout, machines: layout.machines.map((m) => (m.id === id ? { ...m, x: cell.x, y: cell.y } : m)) };
}

export function moveCrate(layout: WorldLayout, id: string, cell: Cell): WorldLayout {
  const crate = layout.crates.find((c) => c.id === id);
  if (!crate || (crate.x === cell.x && crate.y === cell.y) || !canHoldCrate(layout, cell)) return layout;
  return { ...layout, crates: layout.crates.map((c) => (c.id === id ? { ...c, x: cell.x, y: cell.y } : c)) };
}

const idNumber = (id: string) => parseInt(id.slice(1), 10);

/** Numer maszyny wśród maszyn tego samego rodzaju (Piston 1, Piston 2...), w kolejności tworzenia. */
export function machineNumbers(layout: WorldLayout): Record<string, number> {
  const counters: Partial<Record<MachineKind, number>> = {};
  const numbers: Record<string, number> = {};
  [...layout.machines]
    .sort((a, b) => idNumber(a.id) - idNumber(b.id))
    .forEach((m) => {
      counters[m.kind] = (counters[m.kind] ?? 0) + 1;
      numbers[m.id] = counters[m.kind]!;
    });
  return numbers;
}

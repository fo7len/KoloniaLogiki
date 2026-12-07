import { findComponent, moveComponent } from '../engine';
import type { Circuit, Component, PinRef } from '../engine';
import { canHoldCrate, cellKey, cellsUnder, isEmptyCell, isRock, logicRegions, machineAbove, moveMachine, regionOf } from '../world';
import type { Cell, WorldLayout } from '../world';
import { LOGIC_CELL, boardCells, cellAt, footprintCells, occupancy, pinPosition, portOrigin } from '../ui/geometry';
import type { Point } from '../ui/geometry';
import type { Project } from './runtime';

/**
 * Zasady podziemia (warstwy logiki pod światem):
 * - klocek zajmuje całe pola, nie może leżeć na skale, na innym klocku ani pod maszyną,
 * - port maszyny leży zawsze w polach pod swoją maszyną i przesuwa się razem z nią,
 * - przewód łączy tylko piny z tego samego obszaru (skała rozdziela obszary).
 */

export type PlaceError = 'outside' | 'rock' | 'occupied' | 'machine';
export type WireError = 'rock';

/** Ustawia porty maszyn pod ich maszynami (po każdej zmianie świata). */
export function syncPorts(circuit: Circuit, world: WorldLayout): Circuit {
  let next = circuit;
  for (const c of circuit.components) {
    if (!c.machineId) continue;
    const machine = world.machines.find((m) => m.id === c.machineId);
    if (!machine) continue;
    const at = portOrigin(machine);
    next = moveComponent(next, c.id, at.x, at.y);
  }
  return next;
}

/** Czy klocek może stać w położeniu `at`. Zwraca powód odmowy albo null. */
export function placeError(circuit: Circuit, world: WorldLayout, component: Component, at: Point): PlaceError | null {
  if (component.machineId) return null;
  const size = boardCells(world);
  const taken = occupancy(circuit, component.id);
  for (const cell of footprintCells(component, at)) {
    if (cell.x < 0 || cell.y < 0 || cell.x >= size.width || cell.y >= size.height) return 'outside';
    if (isRock(world, cell)) return 'rock';
    if (machineAbove(world, cell)) return 'machine';
    if (taken.has(cellKey(cell))) return 'occupied';
  }
  return null;
}

/**
 * Czy maszyna może stanąć na polu świata: pod nią nie może być klocków logiki (poza jej portem).
 * Skała pod spodem nie przeszkadza, ale zostaje skałą: przewód dojdzie tylko do pinu, którego pole
 * nie jest skałą. Dlatego przenoszona maszyna nie może zerwać swoich przewodów (pin w skale albo
 * skała między portem a resztą układu).
 */
export function machineFits(project: Project, cell: Cell, machineId?: string): boolean {
  return machineFitError(project, cell, machineId) === null;
}

/** Dlaczego maszyna nie stanie na polu: 'logicBelow' (klocki pod spodem), 'wireCut' (przewody przez skałę) albo null. */
export type MachineFitError = 'logicBelow' | 'wireCut';

/** Powód, dla którego maszyna nie stanie na polu świata (null: może stanąć). Zasady jak w `machineFits`. */
export function machineFitError(project: Project, cell: Cell, machineId?: string): MachineFitError | null {
  const taken = occupancy(project.circuit);
  const free = cellsUnder(cell).every((c) => {
    const owner = taken.get(cellKey(c));
    if (!owner) return true;
    return machineId !== undefined && findComponent(project.circuit, owner)?.machineId === machineId;
  });
  if (!free) return 'logicBelow';
  if (machineId === undefined) return null;
  const world = moveMachine(project.world, machineId, cell);
  if (world === project.world) return null;
  return wiresIntact(syncPorts(project.circuit, world), world) ? null : 'wireCut';
}

/**
 * Pola podziemia, na których przenoszony albo trzymany klocek nie stanie: zajęte przez inne
 * klocki (`ignoreId`: sam przenoszony klocek), skała i pola pod maszynami (jak `placeError`).
 */
export function blockedLogicCells(circuit: Circuit, world: WorldLayout, ignoreId?: string): Cell[] {
  const size = boardCells(world);
  const taken = occupancy(circuit, ignoreId);
  const cells: Cell[] = [];
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const cell = { x, y };
      if (taken.has(cellKey(cell)) || isRock(world, cell) || machineAbove(world, cell)) cells.push(cell);
    }
  }
  return cells;
}

/**
 * Pola świata, na które nie da się przenieść chwyconej maszyny (zajęte albo z klockami logiki
 * pod spodem) albo pojemnika (ściana, inny pojemnik, maszyna bez miejsca). Własne pole rzeczy
 * jest zawsze wolne.
 */
export function blockedWorldCells(project: Project, item: { type: 'machine' | 'crate'; id: string }): Cell[] {
  const { world } = project;
  const own = item.type === 'machine' ? world.machines.find((m) => m.id === item.id) : world.crates.find((c) => c.id === item.id);
  if (!own) return [];
  const crateless = { ...world, crates: world.crates.filter((c) => c.id !== item.id) };
  const cells: Cell[] = [];
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const cell = { x, y };
      if (x === own.x && y === own.y) continue;
      const blocked =
        item.type === 'machine' ? !isEmptyCell(world, cell) || !machineFits(project, cell, item.id) : !canHoldCrate(crateless, cell);
      if (blocked) cells.push(cell);
    }
  }
  return cells;
}

/** Pole, w którym leży pin (do sprawdzania obszarów). */
export function pinCell(circuit: Circuit, ref: PinRef, side: 'in' | 'out'): Cell | null {
  const c = findComponent(circuit, ref.componentId);
  if (!c) return null;
  const p = pinPosition(c, side, ref.pin);
  // Pin leży na krawędzi rysunku, a rysunek jest wewnątrz pól klocka: liczy się pole lekko do środka.
  return cellAt({ x: p.x + (side === 'in' ? 1 : -1), y: p.y });
}

/** Czy przewód od `from` do `to` da się poprowadzić (oba piny w tym samym obszarze podziemia). */
export function wireError(
  circuit: Circuit,
  world: WorldLayout,
  from: PinRef,
  to: PinRef,
  regions = logicRegions(world),
): WireError | null {
  const a = pinCell(circuit, from, 'out');
  const b = pinCell(circuit, to, 'in');
  if (!a || !b) return null;
  const ra = regionOf(regions, a);
  const rb = regionOf(regions, b);
  return ra >= 0 && ra === rb ? null : 'rock';
}

/** Czy wszystkie przewody układu dają się poprowadzić (np. po postawieniu skały). */
export function wiresIntact(circuit: Circuit, world: WorldLayout): boolean {
  const regions = logicRegions(world);
  return circuit.wires.every((w) => wireError(circuit, world, w.from, w.to, regions) === null);
}

/** Czy na polu logiki można postawić skałę (nie leży tam klocek ani nie przetnie przewodu). */
export function rockAllowed(project: Project, cell: Cell): boolean {
  if (occupancy(project.circuit).has(cellKey(cell))) return false;
  const world = { ...project.world, rock: [...project.world.rock, cellKey(cell)] };
  return wiresIntact(project.circuit, world);
}

/** Najbliższe wolne położenie dla klocka (szukanie po pierścieniach wokół `at`). */
export function nearestFreeSpot(circuit: Circuit, world: WorldLayout, component: Component, at: Point): Point | null {
  const size = boardCells(world);
  // Punkt poza planszą jest dociągany do jej krawędzi.
  const raw = cellAt(at);
  const start = {
    x: Math.min(Math.max(raw.x, 0), size.width - 1),
    y: Math.min(Math.max(raw.y, 0), size.height - 1),
  };
  const maxRing = Math.max(size.width, size.height);
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const p = { x: (start.x + dx) * LOGIC_CELL, y: (start.y + dy) * LOGIC_CELL };
        if (!placeError(circuit, world, component, p)) return p;
      }
    }
  }
  return null;
}

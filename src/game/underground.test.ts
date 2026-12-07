import { describe, expect, it } from 'vitest';
import { addComponent, connect, createCircuit, findPort } from '../engine';
import type { Circuit } from '../engine';
import { cellKey, createWorld, logicRegions, regionOf, setRock } from '../world';
import type { WorldLayout } from '../world';
import { LOGIC_CELL, footprint } from '../ui/geometry';
import { addMachine } from './runtime';
import type { Project } from './runtime';
import {
  blockedLogicCells,
  blockedWorldCells,
  machineFitError,
  machineFits,
  placeError,
  rockAllowed,
  syncPorts,
  wireError,
} from './underground';

const L = LOGIC_CELL;

/** Pionowa ściana skał w kolumnie `x` podziemia (na całą wysokość). */
function rockWall(world: WorldLayout, x: number): WorldLayout {
  let w = world;
  for (let y = 0; y < world.height * 2; y++) w = setRock(w, { x, y }, true);
  return w;
}

function add(circuit: Circuit, kind: Parameters<typeof addComponent>[1], cx: number, cy: number) {
  return addComponent(circuit, kind, cx * L, cy * L);
}

describe('podziemie', () => {
  it('skała dzieli podziemie na obszary', () => {
    const world = rockWall(createWorld(4, 2), 3);
    const regions = logicRegions(world);
    expect(regionOf(regions, { x: 0, y: 0 })).toBe(regionOf(regions, { x: 2, y: 3 }));
    expect(regionOf(regions, { x: 0, y: 0 })).not.toBe(regionOf(regions, { x: 5, y: 0 }));
    expect(regionOf(regions, { x: 3, y: 1 })).toBe(-1);
  });

  it('przewód przez skałę jest odrzucany', () => {
    const world = rockWall(createWorld(4, 2), 3);
    const sw = add(createCircuit(), 'SWITCH', 0, 0);
    const lamp = add(sw.circuit, 'LAMP', 6, 0);
    const near = add(lamp.circuit, 'LAMP', 2, 2);
    expect(wireError(near.circuit, world, { componentId: sw.id, pin: 0 }, { componentId: lamp.id, pin: 0 })).toBe('rock');
    expect(wireError(near.circuit, world, { componentId: sw.id, pin: 0 }, { componentId: near.id, pin: 0 })).toBeNull();
  });

  it('klocek nie stanie na skale, na innym klocku ani pod maszyną', () => {
    let world = setRock(createWorld(4, 2), { x: 1, y: 0 }, true);
    const project0: Project = { circuit: createCircuit(), world };
    const placed = addMachine(project0, 'PISTON', { x: 3, y: 1 }, 'E', () => ({ x: 6 * L, y: 2 * L }))!;
    world = placed.project.world;
    const gate = add(placed.project.circuit, 'AND', 0, 0);
    const c = gate.circuit.components.find((x) => x.id === gate.id)!;
    expect(placeError(gate.circuit, world, c, { x: 0, y: 0 })).toBeNull();
    expect(placeError(gate.circuit, world, c, { x: L, y: 0 })).toBe('rock');
    expect(placeError(gate.circuit, world, c, { x: 7 * L, y: 3 * L })).toBe('machine');
    expect(placeError(gate.circuit, world, c, { x: 8 * L, y: 0 })).toBe('outside');
    const other = add(gate.circuit, 'OR', 2, 2);
    expect(placeError(other.circuit, world, c, { x: 2 * L, y: 2 * L })).toBe('occupied');
  });

  it('port stoi pod maszyną i przesuwa się z nią', () => {
    const project0: Project = { circuit: createCircuit(), world: createWorld(4, 2) };
    const placed = addMachine(project0, 'CONVEYOR', { x: 1, y: 1 }, 'E', () => ({ x: 0, y: 0 }))!;
    const moved = { ...placed.project.world, machines: placed.project.world.machines.map((m) => ({ ...m, x: 2 })) };
    const circuit = syncPorts(placed.project.circuit, moved);
    const port = findPort(circuit, placed.machineId)!;
    expect([port.x, port.y]).toEqual([4 * L, 2 * L]);
    expect(footprint(port)).toEqual({ w: 2, h: 2 });
  });

  it('szare pola: podziemie (klocki, skała, maszyny) i świat (maszyna, pojemnik)', () => {
    const gate = add(createCircuit(), 'NOT', 2, 0);
    const other = add(gate.circuit, 'NOT', 4, 0);
    let world = setRock(createWorld(4, 2), { x: 6, y: 3 }, true);
    const placed = addMachine({ circuit: other.circuit, world }, 'CONVEYOR', { x: 3, y: 0 }, 'E', () => ({ x: 0, y: 0 }))!;
    world = placed.project.world;
    // Porty pod swoimi maszynami.
    const circuit1 = syncPorts(placed.project.circuit, world);
    const keys = (cells: { x: number; y: number }[]) => new Set(cells.map(cellKey));
    // Przenoszona bramka: jej własne pole jest wolne, drugie zajęte; skała i pola pod maszyną zajęte.
    const logic = keys(blockedLogicCells(circuit1, world, gate.id));
    expect(logic.has('2,0')).toBe(false);
    expect(logic.has('4,0')).toBe(true);
    expect(logic.has('6,3')).toBe(true);
    expect(logic.has('7,1')).toBe(true);
    expect(logic.has('0,0')).toBe(false);

    // Maszyna: nie wejdzie na pole z klockami pod spodem ani na inną maszynę; pojemnik może stanąć na taśmie.
    const project: Project = { circuit: circuit1, world };
    const second = addMachine(project, 'PISTON', { x: 0, y: 1 }, 'E', () => ({ x: 0, y: 0 }))!;
    const p2 = { ...second.project, circuit: syncPorts(second.project.circuit, second.project.world) };
    const forPiston = keys(blockedWorldCells(p2, { type: 'machine', id: second.machineId }));
    expect(forPiston.has('1,0')).toBe(true);
    expect(forPiston.has('3,0')).toBe(true);
    expect(forPiston.has('0,1')).toBe(false);
    expect(forPiston.has('0,0')).toBe(false);
    const withCrate = { ...p2, world: { ...p2.world, crates: [{ id: 'c1', x: 1, y: 1, value: 0 }] } };
    const forCrate = keys(blockedWorldCells(withCrate, { type: 'crate', id: 'c1' }));
    expect(forCrate.has('3,0')).toBe(false);
    expect(forCrate.has('0,1')).toBe(true);
  });

  it('maszyna nie stanie nad klockami, ale może stanąć na skale (skała zostaje skałą)', () => {
    const gate = add(createCircuit(), 'NOT', 2, 0);
    const world = setRock(createWorld(4, 2), { x: 6, y: 3 }, true);
    const project: Project = { circuit: gate.circuit, world };
    expect(machineFits(project, { x: 0, y: 0 })).toBe(true);
    expect(machineFits(project, { x: 1, y: 0 })).toBe(false);
    expect(machineFits(project, { x: 3, y: 1 })).toBe(true);
    // Skała pod maszyną dalej jest skałą dla przewodów.
    const placed = addMachine(project, 'CONVEYOR', { x: 3, y: 1 }, 'E', () => ({ x: 6 * L, y: 2 * L }))!;
    expect(regionOf(logicRegions(placed.project.world), { x: 6, y: 3 })).toBe(-1);
  });

  it('przewód dojdzie do maszyny na skale tylko wtedy, gdy pole jej pinu nie jest skałą', () => {
    const wireTo = (rocks: [number, number][]) => {
      let world = createWorld(4, 2);
      for (const [x, y] of rocks) world = setRock(world, { x, y }, true);
      // Tłok (wejście po lewej stronie portu: kolumna 6) nad polami 6-7 × 2-3.
      const placed = addMachine({ circuit: createCircuit(), world }, 'PISTON', { x: 3, y: 1 }, 'E', () => ({ x: 0, y: 0 }))!;
      const circuit = syncPorts(placed.project.circuit, placed.project.world);
      const port = findPort(circuit, placed.machineId)!;
      const sw = add(circuit, 'SWITCH', 0, 2);
      return wireError(sw.circuit, placed.project.world, { componentId: sw.id, pin: 0 }, { componentId: port.id, pin: 0 });
    };
    // Cała maszyna nad skałą: pin zabudowany, przewodu nie ma.
    expect(wireTo([[6, 2], [7, 2], [6, 3], [7, 3]])).toBe('rock');
    // Skała tylko pod prawą połową: pin wejścia jest wolny.
    expect(wireTo([[7, 2], [7, 3]])).toBeNull();
  });

  it('przeniesienie maszyny nie może zerwać jej przewodów skałą', () => {
    // Skała w kolumnie 4 dzieli podziemie na lewą i prawą część.
    const world0 = rockWall(createWorld(4, 2), 4);
    const placed = addMachine({ circuit: createCircuit(), world: world0 }, 'PISTON', { x: 0, y: 0 }, 'E', () => ({ x: 0, y: 0 }))!;
    const port = findPort(placed.project.circuit, placed.machineId)!;
    const sw = add(placed.project.circuit, 'SWITCH', 0, 3);
    const wired = connect(sw.circuit, { componentId: sw.id, pin: 0 }, { componentId: port.id, pin: 0 });
    if (!wired.ok) throw new Error(wired.reason);
    const project: Project = { ...placed.project, circuit: wired.circuit };
    // W tej samej części wolno, za skałą nie (przewód przeszedłby przez skałę).
    expect(machineFits(project, { x: 1, y: 0 }, placed.machineId)).toBe(true);
    expect(machineFits(project, { x: 3, y: 0 }, placed.machineId)).toBe(false);
    // Powody: przewody przez skałę albo klocki pod polem (przełącznik stoi w polu świata 0, 1).
    expect(machineFitError(project, { x: 3, y: 0 }, placed.machineId)).toBe('wireCut');
    expect(machineFitError(project, { x: 0, y: 1 }, placed.machineId)).toBe('logicBelow');
    expect(machineFitError(project, { x: 1, y: 0 }, placed.machineId)).toBeNull();
  });

  it('skała nie powstanie na klocku ani w poprzek przewodu', () => {
    const sw = add(createCircuit(), 'SWITCH', 0, 0);
    const lamp = add(sw.circuit, 'LAMP', 2, 0);
    const r = connect(lamp.circuit, { componentId: sw.id, pin: 0 }, { componentId: lamp.id, pin: 0 });
    if (!r.ok) throw new Error(r.reason);
    const world = createWorld(2, 1);
    const project: Project = { circuit: r.circuit, world };
    expect(rockAllowed(project, { x: 0, y: 0 })).toBe(false);
    // Kolumna 1 w wierszu 0 i 1 rozcięłaby przewód dopiero razem: pojedyncze pole jeszcze nie.
    expect(rockAllowed(project, { x: 1, y: 0 })).toBe(true);
    const almost = { ...project, world: setRock(world, { x: 1, y: 0 }, true) };
    expect(rockAllowed(almost, { x: 1, y: 1 })).toBe(false);
  });

});

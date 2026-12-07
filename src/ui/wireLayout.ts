import { isGate, outKey, pinCounts } from '../engine';
import type { Circuit, Component } from '../engine';
import { LOGIC_CELL, componentSize, pinPosition, symbolOrigin } from './geometry';
import type { Point, SpreadMap } from './geometry';
import { routeCircuit } from './router';
import type { Box, RouteGrid, RoutePin, RouteResult, RouteWire } from './router';

/** Trasy przewodów planszy i piny w postaci dla routera (do przewodu w ręce). */
export type BoardRoutes = RouteResult & { grid: RouteGrid; pinAt: Map<string, RoutePin> };

/**
 * Trasy wszystkich przewodów planszy (router po siatce, `router.ts`). Przeszkody to rysunki
 * klocków z rozsunięciem `spread`, miękkie miejsca to napisy, piny
 * należą do swojego sygnału (wejście: źródło dochodzącego przewodu).
 */
export function routeBoard(input: {
  circuit: Circuit;
  spread: SpreadMap;
  rocks: readonly string[];
  cells: { width: number; height: number };
}): BoardRoutes {
  const { circuit, spread } = input;
  const inOwner = new Map<string, string>();
  for (const w of circuit.wires) inOwner.set(`${w.to.componentId}:${w.to.pin}`, outKey(w.from.componentId, w.from.pin));
  const pins: RoutePin[] = [];
  const pinAt = new Map<string, RoutePin>();
  const obstacles: Box[] = [];
  const soft: (Box & { cost: number })[] = [];
  // Prostokąt rysunku klocka z rozsunięciem (skala wokół środka i przesunięcie).
  const rectOf = (c: Component, at: Point = c): Box => {
    const o = symbolOrigin(c, at);
    const size = componentSize(c);
    const sp = spread.get(c.id);
    if (!sp) return { x: o.x, y: o.y, w: size.w, h: size.h };
    const cx = o.x + size.w / 2 + sp.dx;
    const cy = o.y + size.h / 2 + sp.dy;
    return { x: cx - (size.w * sp.s) / 2, y: cy - (size.h * sp.s) / 2, w: size.w * sp.s, h: size.h * sp.s };
  };
  const grow = (b: Box, d: number): Box => ({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d });
  for (const c of circuit.components) {
    const r = rectOf(c);
    obstacles.push(grow(r, 4));
    // Napisy: nazwa bramki nad nią, etykieta pod klockiem.
    if (isGate(c.kind)) soft.push({ x: r.x + 10, y: r.y - 24, w: r.w - 20, h: 22, cost: 30 });
    else if (!c.machineId) soft.push({ x: r.x, y: r.y + r.h + 2, w: r.w, h: 18, cost: 30 });
    const counts = pinCounts(c);
    for (const side of ['in', 'out'] as const) {
      const n = side === 'in' ? counts.inputs : counts.outputs;
      for (let pin = 0; pin < n; pin++) {
        const p = pinPosition(c, side, pin, spread);
        const owner = side === 'out' ? outKey(c.id, pin) : (inOwner.get(`${c.id}:${pin}`) ?? `free:${c.id}:${pin}`);
        const rp: RoutePin = { x: p.x, y: p.y, side, owner };
        pins.push(rp);
        pinAt.set(`${side}:${c.id}:${pin}`, rp);
      }
    }
  }
  const rocks = input.rocks.map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
  });
  const wires: RouteWire[] = [];
  for (const w of circuit.wires) {
    const from = pinAt.get(`out:${w.from.componentId}:${w.from.pin}`);
    const to = pinAt.get(`in:${w.to.componentId}:${w.to.pin}`);
    if (from && to) wires.push({ id: w.id, source: outKey(w.from.componentId, w.from.pin), from, to });
  }
  const result = routeCircuit({
    width: input.cells.width * LOGIC_CELL,
    height: input.cells.height * LOGIC_CELL,
    rocks,
    cell: LOGIC_CELL,
    obstacles,
    soft,
    pins,
    wires,
  });
  return { ...result, pinAt };
}

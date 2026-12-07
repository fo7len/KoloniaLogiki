import { describe, expect, it } from 'vitest';
import { outKey } from '../engine';
import type { Circuit, Component, Wire } from '../engine';
import { LOGIC_CELL, componentSize, pinOffset, pinPosition, spreadLayout, symbolOrigin } from './geometry';
import type { Point } from './geometry';
import { routeBoard } from './wireLayout';

const C = LOGIC_CELL;
const part = (id: string, kind: Component['kind'], cx: number, cy: number, extra: Partial<Component> = {}): Component => ({
  id,
  kind,
  x: cx * C,
  y: cy * C,
  ...extra,
});
let wireNo = 0;
const wire = (from: string, to: string, toPin = 0, fromPin = 0): Wire => ({
  id: `w${++wireNo}`,
  from: { componentId: from, pin: fromPin },
  to: { componentId: to, pin: toPin },
});
const route = (components: Component[], wires: Wire[], rocks: string[] = []) => {
  const circuit: Circuit = { components, wires, nextId: 1 };
  return { circuit, ...routeBoard({ circuit, spread: new Map(), rocks, cells: { width: 20, height: 14 } }) };
};

/** Punkty co 2 jednostki wzdłuż łamanej. */
function samples(pts: Point[]): Point[] {
  const out: Point[] = [];
  pts.slice(1).forEach((q, i) => {
    const p = pts[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2));
    for (let k = 0; k <= steps; k++) out.push({ x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps });
  });
  return out;
}

/** Przewód nie wchodzi w rysunek żadnego klocka (poza krótkimi nóżkami przy własnych pinach). */
function crossesBodies(circuit: Circuit, pts: Point[]): string | null {
  const ends = [pts[0], pts[pts.length - 1]];
  for (const p of samples(pts)) {
    if (ends.some((e) => Math.abs(e.y - p.y) < 0.5 && Math.abs(e.x - p.x) < 14)) continue;
    for (const c of circuit.components) {
      const o = symbolOrigin(c);
      const size = componentSize(c);
      if (p.x > o.x + 2 && p.x < o.x + size.w - 2 && p.y > o.y + 2 && p.y < o.y + size.h - 2) return c.id;
    }
  }
  return null;
}

/** Przewód przechodzi przez obcy pin (pin innego sygnału albo pin bez przewodu). */
function touchesForeignPin(circuit: Circuit, pts: Point[]): boolean {
  const own = [pts[0], pts[pts.length - 1]];
  for (const c of circuit.components) {
    for (const side of ['in', 'out'] as const) {
      const n = side === 'in' ? (c.pins?.inputs ?? (c.kind === 'LAMP' || c.kind === 'NOT' ? 1 : 2)) : 1;
      for (let pin = 0; pin < n; pin++) {
        const p = pinPosition(c, side, pin);
        if (own.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 1)) continue;
        if (samples(pts).some((s) => Math.hypot(s.x - p.x, s.y - p.y) < 6)) return true;
      }
    }
  }
  return false;
}

const bends = (pts: Point[]) => Math.max(0, pts.length - 2);

describe('router przewodów', () => {
  it('dwie stykające się bramki NIE: przewód to jedna krótka prosta', () => {
    const r = route([part('a', 'NOT', 3, 3), part('b', 'NOT', 4, 3)], [wire('a', 'b')]);
    const pts = [...r.paths.values()][0];
    expect(bends(pts)).toBe(0);
  });

  it('lampka nad bramką z wejściem po lewej: przewód obchodzi bramkę bez przecinania', () => {
    const r = route([part('g', 'AND', 4, 4), part('q', 'LAMP', 4, 3)], [wire('g', 'q')]);
    const pts = [...r.paths.values()][0];
    expect(crossesBodies(r.circuit, pts)).toBeNull();
    expect(bends(pts)).toBeLessThanOrEqual(4);
  });

  it('połączenie wsteczne (wejście za wyjściem): bez przecinania klocków', () => {
    const r = route([part('a', 'NOT', 6, 4), part('b', 'NOT', 3, 4), part('m', 'AND', 4, 4)], [wire('a', 'b')]);
    const pts = [...r.paths.values()][0];
    expect(crossesBodies(r.circuit, pts)).toBeNull();
  });

  it('macierz położeń drugiej bramki: nigdy przez klocki, rozsądna liczba zakrętów', () => {
    const spots = [
      [5, 4],
      [2, 4],
      [4, 2],
      [4, 6],
      [6, 6],
      [2, 2],
      [5, 5],
      [3, 3],
    ];
    for (const [x, y] of spots) {
      const r = route([part('a', 'AND', 4, 4), part('b', 'OR', x, y), part('n', 'NOT', 4, 5)], [wire('a', 'b')]);
      const pts = [...r.paths.values()][0];
      expect(crossesBodies(r.circuit, pts), `do (${x},${y})`).toBeNull();
      expect(bends(pts), `do (${x},${y})`).toBeLessThanOrEqual(6);
    }
  });

  it('przewody z różnych źródeł nie biegną po tym samym torze (mogą się tylko przecinać)', () => {
    const r = route(
      [part('s1', 'SWITCH', 1, 2), part('s2', 'SWITCH', 1, 3), part('l1', 'LAMP', 6, 4), part('l2', 'LAMP', 6, 5)],
      [wire('s1', 'l1'), wire('s2', 'l2')],
    );
    const [a, b] = [...r.paths.values()];
    const segs = (pts: Point[]) => pts.slice(1).map((q, i) => [pts[i], q] as const);
    for (const [p1, q1] of segs(a)) {
      for (const [p2, q2] of segs(b)) {
        const vertical = p1.x === q1.x && p2.x === q2.x && Math.abs(p1.x - p2.x) < 1;
        const horizontal = p1.y === q1.y && p2.y === q2.y && Math.abs(p1.y - p2.y) < 1;
        if (vertical) {
          const lap = Math.min(Math.max(p1.y, q1.y), Math.max(p2.y, q2.y)) - Math.max(Math.min(p1.y, q1.y), Math.min(p2.y, q2.y));
          expect(lap).toBeLessThanOrEqual(1);
        }
        if (horizontal) {
          const lap = Math.min(Math.max(p1.x, q1.x), Math.max(p2.x, q2.x)) - Math.max(Math.min(p1.x, q1.x), Math.min(p2.x, q2.x));
          expect(lap).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('trzy przewody z jednego wyjścia: wspólny pień i kropki rozgałęzień bez dubli', () => {
    const r = route(
      [part('s', 'SWITCH', 1, 4), part('a', 'LAMP', 6, 2), part('b', 'LAMP', 6, 4), part('c', 'LAMP', 6, 6)],
      [wire('s', 'a'), wire('s', 'b'), wire('s', 'c')],
    );
    const paths = [...r.paths.values()];
    // Wszystkie wychodzą z pinu tym samym pierwszym odcinkiem (wspólny pień).
    const start = paths[0][0];
    const access = { x: Math.ceil((start.x + 10) / 20) * 20, y: start.y };
    for (const p of paths) expect(samples(p).some((q) => Math.abs(q.x - access.x) < 0.5 && Math.abs(q.y - access.y) < 0.5)).toBe(true);
    expect(r.junctions.length).toBeGreaterThanOrEqual(1);
    const keys = r.junctions.map((j) => `${j.at.x},${j.at.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const j of r.junctions) expect(j.source).toBe(outKey('s'));
  });

  it('skała jest omijana, a gdy zamyka drogę, przewód to prosta linia', () => {
    const rocks = ['5,0', '5,1', '5,2', '5,3', '5,5', '5,6'];
    const r = route([part('a', 'NOT', 3, 2), part('b', 'NOT', 7, 2)], [wire('a', 'b')], rocks);
    const pts = [...r.paths.values()][0];
    for (const p of samples(pts)) {
      const cell = `${Math.floor(p.x / C)},${Math.floor(p.y / C)}`;
      const inner = p.x % C > 1 && p.x % C < C - 1 && p.y % C > 1 && p.y % C < C - 1;
      expect(inner && rocks.includes(cell)).toBe(false);
    }
    const wall = Array.from({ length: 14 }, (_, y) => `5,${y}`);
    const blocked = route([part('a', 'NOT', 3, 2), part('b', 'NOT', 7, 2)], [wire('a', 'b')], wall);
    expect([...blocked.paths.values()][0]).toHaveLength(2);
  });

  it('kabel z zewnątrz nie przechodzi przez piny sąsiednich portów (skaner obok doku)', () => {
    const scanner = part('sc', 'SENSOR', 2, 2, { machineId: 'm1', pins: { inputs: 0, outputs: 5 } });
    const dock = part('dk', 'ACTUATOR', 4, 2, { machineId: 'm2', pins: { inputs: 1, outputs: 0 } });
    const sw = part('sw', 'SWITCH', 4, 0);
    const r = route([scanner, dock, sw], [wire('sw', 'dk')]);
    const pts = [...r.paths.values()][0];
    expect(crossesBodies(r.circuit, pts)).toBeNull();
    expect(touchesForeignPin(r.circuit, pts)).toBe(false);
  });

  it('wiele przewodów w ciasnym miejscu (skaner obok pistonu): tory różnych źródeł nie zlewają się', () => {
    // Pięć wyjść skanera do pięciu celów rozrzuconych wokół, tłok tuż obok skanera.
    const comps = [
      part('sc', 'SENSOR', 4, 4, { machineId: 'm1', pins: { inputs: 0, outputs: 5 } }),
      part('pi', 'ACTUATOR', 6, 4, { machineId: 'm2', pins: { inputs: 1, outputs: 0 } }),
      part('up', 'ACTUATOR', 6, 0, { machineId: 'm3', pins: { inputs: 1, outputs: 0 } }),
      part('l1', 'LAMP', 9, 2),
      part('l2', 'LAMP', 9, 8),
      part('l3', 'LAMP', 1, 9),
      // Przewody przelotowe z innych miejsc (jeden z rozgałęzieniem), które mogłyby zająć kanał.
      part('cv', 'ACTUATOR', 4, 2, { machineId: 'm4', pins: { inputs: 1, outputs: 0 } }),
      part('s1', 'SWITCH', 5, 11),
      part('l4', 'LAMP', 5, 0),
      part('s2', 'SWITCH', 1, 6),
      part('l5', 'LAMP', 9, 5),
    ];
    const wires = [
      wire('sc', 'up', 0, 0),
      wire('sc', 'l1', 0, 1),
      wire('sc', 'pi', 0, 2),
      wire('sc', 'l2', 0, 3),
      wire('sc', 'l3', 0, 4),
      wire('s1', 'l4'),
      wire('s2', 'l5'),
      wire('s1', 'cv'),
    ];
    const sourceOf = new Map(wires.map((w) => [w.id, outKey(w.from.componentId, w.from.pin)]));
    const circuit: Circuit = { components: comps, wires, nextId: 1 };
    const r = routeBoard({ circuit, spread: spreadLayout(circuit), rocks: [], cells: { width: 20, height: 14 } });
    // Odcinki równoległe różnych przewodów (różne źródła), które na siebie zachodzą, są oddalone o co najmniej 12.
    const segs = [...r.paths.entries()].flatMap(([id, pts]) => pts.slice(1).map((q, i) => ({ id, a: pts[i], b: q })));
    const tooClose: string[] = [];
    for (const s of segs) {
      for (const t of segs) {
        if (s.id >= t.id || sourceOf.get(s.id) === sourceOf.get(t.id)) continue;
        const sh = s.a.y === s.b.y;
        const th = t.a.y === t.b.y;
        if (sh !== th) continue;
        const [s0, s1, t0, t1, ds] = sh
          ? [Math.min(s.a.x, s.b.x), Math.max(s.a.x, s.b.x), Math.min(t.a.x, t.b.x), Math.max(t.a.x, t.b.x), Math.abs(s.a.y - t.a.y)]
          : [Math.min(s.a.y, s.b.y), Math.max(s.a.y, s.b.y), Math.min(t.a.y, t.b.y), Math.max(t.a.y, t.b.y), Math.abs(s.a.x - t.a.x)];
        const overlap = Math.min(s1, t1) - Math.max(s0, t0);
        if (overlap > 4 && ds < 12) tooClose.push(`${s.id}/${t.id} d=${ds.toFixed(1)}`);
      }
    }
    expect(tooClose).toEqual([]);
    for (const pts of r.paths.values()) expect(crossesBodies(circuit, pts)).toBeNull();
  });

  it('bardzo ciasny kanał (przewody z pinów w górę i w dół): przewody nie biegną po jednym torze', () => {
    // Wyjście 2 skanera idzie w dół, wyjście 4 w górę, przez kanał biegną przewody
    // przelotowe, a wejście bloku obok ma własny korytarz. Gęstsze tory przy pinach rozdzielają przewody.
    const comps = [
      part('sc', 'SENSOR', 4, 4, { machineId: 'm1', pins: { inputs: 0, outputs: 5 } }),
      part('pi', 'ACTUATOR', 6, 4, { machineId: 'm2', pins: { inputs: 1, outputs: 0 } }),
      part('up', 'ACTUATOR', 4, 0, { machineId: 'm3', pins: { inputs: 1, outputs: 0 } }),
      part('ar', 'ACTUATOR', 6, 0, { machineId: 'm5', pins: { inputs: 1, outputs: 0 } }),
      part('l1', 'LAMP', 9, 2),
      part('l2', 'LAMP', 9, 9),
      part('l3', 'LAMP', 1, 9),
      part('l6', 'LAMP', 2, 1),
      part('s1', 'SWITCH', 5, 12),
      part('l4', 'LAMP', 5, 2),
      part('s3', 'SWITCH', 7, 12),
      part('s4', 'SWITCH', 1, 12),
      part('l7', 'LAMP', 9, 0),
    ];
    const wires = [
      wire('sc', 'up', 0, 0),
      wire('sc', 'ar', 0, 1),
      wire('sc', 'l2', 0, 2),
      wire('sc', 'l6', 0, 3),
      wire('sc', 'l3', 0, 4),
      wire('s1', 'l4'),
      wire('s3', 'pi'),
      wire('s4', 'l7'),
      wire('s1', 'l1'),
    ];
    const sourceOf = new Map(wires.map((w) => [w.id, outKey(w.from.componentId, w.from.pin)]));
    const circuit: Circuit = { components: comps, wires, nextId: 1 };
    const r = routeBoard({ circuit, spread: spreadLayout(circuit), rocks: [], cells: { width: 20, height: 14 } });
    const segs = [...r.paths.entries()].flatMap(([id, pts]) => pts.slice(1).map((q, i) => ({ id, a: pts[i], b: q })));
    // Odcinki równoległe różnych źródeł, które na siebie zachodzą: osobne tory (co najmniej 8 jednostek).
    const merged: string[] = [];
    for (const s of segs) {
      for (const t of segs) {
        if (s.id >= t.id || sourceOf.get(s.id) === sourceOf.get(t.id)) continue;
        const sh = Math.abs(s.a.y - s.b.y) < 0.5;
        if (sh !== Math.abs(t.a.y - t.b.y) < 0.5) continue;
        const [s0, s1, t0, t1, ds] = sh
          ? [Math.min(s.a.x, s.b.x), Math.max(s.a.x, s.b.x), Math.min(t.a.x, t.b.x), Math.max(t.a.x, t.b.x), Math.abs(s.a.y - t.a.y)]
          : [Math.min(s.a.y, s.b.y), Math.max(s.a.y, s.b.y), Math.min(t.a.y, t.b.y), Math.max(t.a.y, t.b.y), Math.abs(s.a.x - t.a.x)];
        if (Math.min(s1, t1) - Math.max(s0, t0) > 2 && ds < 8) merged.push(`${s.id}/${t.id} d=${ds.toFixed(1)}`);
      }
    }
    expect(merged).toEqual([]);
    for (const pts of r.paths.values()) {
      expect(crossesBodies(circuit, pts)).toBeNull();
      pts.slice(1).forEach((q, i) => expect(Math.abs(pts[i].x - q.x) < 0.5 || Math.abs(pts[i].y - q.y) < 0.5).toBe(true));
    }
  });

  it('bramka rozsunięta tuż przy ścianie skały: przewód bez ukosów i bez wchodzenia w skałę', () => {
    const rocks = Array.from({ length: 14 }, (_, y) => `8,${y}`);
    const comps = [part('o', 'OR', 6, 5), part('g', 'AND', 7, 5), part('q', 'LAMP', 6, 3)];
    const circuit: Circuit = { components: comps, wires: [wire('g', 'q')], nextId: 1 };
    const r = routeBoard({ circuit, spread: spreadLayout(circuit), rocks, cells: { width: 20, height: 14 } });
    const pts = [...r.paths.values()][0];
    pts.slice(1).forEach((q, i) => expect(pts[i].x === q.x || pts[i].y === q.y).toBe(true));
  });

  it('duży układ (40 bramek, 40 przewodów) liczy się szybko', () => {
    const comps: Component[] = [];
    const wires: Wire[] = [];
    for (let i = 0; i < 40; i++) comps.push(part(`g${i}`, i % 3 === 0 ? 'NOT' : 'AND', 1 + (i % 8) * 2, 1 + Math.floor(i / 8) * 2));
    for (let i = 0; i < 40; i++) wires.push(wire(`g${i}`, `g${(i * 7 + 3) % 40}`, 0));
    const t = performance.now();
    route(comps, wires);
    expect(performance.now() - t).toBeLessThan(400);
  });
});

describe('krótsze piny i kwadratowe porty', () => {
  it('bramka ma pin wejścia na x = 4 i wyjścia na x = 74', () => {
    const gate = part('g', 'AND', 0, 0);
    expect(pinOffset(gate, 'in', 0).x).toBe(4);
    expect(pinOffset(gate, 'out', 0).x).toBe(74);
  });

  it('port jest prawie kwadratem wyśrodkowanym w swoich 2×2 polach', () => {
    const port = part('p', 'SENSOR', 2, 2, { machineId: 'm', pins: { inputs: 0, outputs: 5 } });
    const size = componentSize(port);
    expect(size.w).toBe(140);
    expect(size.h).toBeGreaterThanOrEqual(100);
    expect(size.h).toBeLessThanOrEqual(170);
    const o = symbolOrigin(port);
    expect(o.x - port.x).toBe(30);
  });
});

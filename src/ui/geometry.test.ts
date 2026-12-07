import { describe, expect, it } from 'vitest';
import type { Circuit, Component } from '../engine';
import {
  LOGIC_CELL,
  SPREAD_SCALE,
  SPREAD_SHIFT,
  componentSize,
  pinPosition,
  spreadLayout,
  symbolOrigin,
} from './geometry';

const at = (id: string, kind: Component['kind'], cx: number, cy: number, extra: Partial<Component> = {}): Component => ({
  id,
  kind,
  x: cx * LOGIC_CELL,
  y: cy * LOGIC_CELL,
  ...extra,
});
const circuitOf = (...components: Component[]): Circuit => ({ components, wires: [], nextId: 1 });

describe('spreadLayout (rozsuwanie sąsiednich klocków)', () => {
  it('dwie bramki obok siebie odsuwają się w przeciwne strony', () => {
    const map = spreadLayout(circuitOf(at('a', 'AND', 2, 2), at('b', 'OR', 3, 2)));
    expect(map.get('a')).toEqual({ dx: -SPREAD_SHIFT, dy: 0, s: 1 });
    expect(map.get('b')).toEqual({ dx: SPREAD_SHIFT, dy: 0, s: 1 });
  });

  it('w rzędzie trzech skrajne odsuwają się na zewnątrz, a środkowa się zmniejsza', () => {
    const map = spreadLayout(circuitOf(at('a', 'AND', 2, 2), at('b', 'NOT', 3, 2), at('c', 'OR', 4, 2)));
    expect(map.get('a')?.dx).toBe(-SPREAD_SHIFT);
    expect(map.get('c')?.dx).toBe(SPREAD_SHIFT);
    expect(map.get('b')).toEqual({ dx: 0, dy: 0, s: SPREAD_SCALE });
  });

  it('osie są niezależne: ściśnięta w pionie, odsunięta w poziomie', () => {
    const map = spreadLayout(
      circuitOf(at('m', 'AND', 3, 3), at('up', 'OR', 3, 2), at('down', 'OR', 3, 4), at('left', 'NOT', 2, 3)),
    );
    expect(map.get('m')).toEqual({ dx: SPREAD_SHIFT, dy: 0, s: SPREAD_SCALE });
  });

  it('port maszyny się nie rusza, ale odpycha sąsiada', () => {
    const port = at('p', 'SENSOR', 0, 0, { machineId: 'm1' });
    const map = spreadLayout(circuitOf(port, at('g', 'AND', 2, 0)));
    expect(map.has('p')).toBe(false);
    expect(map.get('g')?.dx).toBe(SPREAD_SHIFT);
  });

  it('bloki maszyn rozsuwają się tylko od innych bloków maszyn', () => {
    // Trzy porty w rzędzie (pola świata 0, 1, 2 -> pola logiki 0, 2, 4) i bramka tuż pod środkowym.
    const map = spreadLayout(
      circuitOf(
        at('p1', 'ACTUATOR', 0, 0, { machineId: 'm1' }),
        at('p2', 'ACTUATOR', 2, 0, { machineId: 'm2' }),
        at('p3', 'SENSOR', 4, 0, { machineId: 'm3' }),
        at('g', 'AND', 2, 2),
      ),
    );
    expect(map.get('p1')).toEqual({ dx: -SPREAD_SHIFT, dy: 0, s: 1 });
    expect(map.get('p3')).toEqual({ dx: SPREAD_SHIFT, dy: 0, s: 1 });
    // Środkowy ściśnięty w poziomie; bramka pod nim go nie rusza...
    expect(map.get('p2')).toEqual({ dx: 0, dy: 0, s: SPREAD_SCALE });
    // ...ale sama odsuwa się od portu.
    expect(map.get('g')?.dy).toBe(SPREAD_SHIFT);
  });

  it('przełącznik i lampka podlegają tej samej regule', () => {
    const map = spreadLayout(circuitOf(at('s', 'SWITCH', 1, 1), at('l', 'LAMP', 2, 1)));
    expect(map.get('s')?.dx).toBe(-SPREAD_SHIFT);
    expect(map.get('l')?.dx).toBe(SPREAD_SHIFT);
  });

  it('klocki po skosie się nie odpychają, a nieruchomy klocek nadal odpycha', () => {
    expect(spreadLayout(circuitOf(at('a', 'AND', 1, 1), at('b', 'AND', 2, 2))).size).toBe(0);
    const map = spreadLayout(circuitOf(at('a', 'AND', 1, 1), at('b', 'AND', 2, 1)), 'a');
    expect(map.has('a')).toBe(false);
    expect(map.get('b')?.dx).toBe(SPREAD_SHIFT);
  });
});

describe('pinPosition z rozsunięciem', () => {
  it('pin przesuwa się o dx/dy i skaluje wokół środka rysunku', () => {
    const gate = at('g', 'AND', 2, 2);
    const plain = pinPosition(gate, 'out', 0);
    const moved = pinPosition(gate, 'out', 0, new Map([['g', { dx: 5, dy: -3, s: 0.5 }]]));
    const origin = symbolOrigin(gate);
    const size = componentSize(gate);
    const cx = origin.x + size.w / 2;
    const cy = origin.y + size.h / 2;
    expect(moved).toEqual({ x: cx + (plain.x - cx) * 0.5 + 5, y: cy + (plain.y - cy) * 0.5 - 3 });
  });
});

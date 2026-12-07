import { describe, expect, it } from 'vitest';
import {
  addComponent,
  assignLabels,
  connect,
  createCircuit,
  disconnect,
  fragmentOf,
  pasteFragment,
  moveComponent,
  removeComponent,
  setDelay,
  setGateInputs,
  settle,
  swapGate,
  structureKey,
} from './index';
import type { Circuit, ComponentKind } from './index';

/** Pomocnik do składania układów w testach. */
class Builder {
  circuit: Circuit = createCircuit();

  add(kind: ComponentKind): string {
    const r = addComponent(this.circuit, kind, 0, 0);
    this.circuit = r.circuit;
    return r.id;
  }

  link(from: string, to: string, pin = 0): this {
    const r = connect(this.circuit, { componentId: from, pin: 0 }, { componentId: to, pin });
    if (!r.ok) throw new Error(`connect failed: ${r.reason}`);
    this.circuit = r.circuit;
    return this;
  }
}

/** Wyjście lampki dla każdego układu przełączników (wiersze w kolejności liczenia binarnego). */
function lampRows(circuit: Circuit, switches: string[], lamp: string): { inputs: boolean[]; out: boolean }[] {
  return Array.from({ length: 2 ** switches.length }, (_, row) => {
    const inputs = switches.map((_, i) => ((row >> (switches.length - 1 - i)) & 1) === 1);
    const r = settle(circuit, Object.fromEntries(switches.map((id, i) => [id, inputs[i]])));
    return { inputs, out: r.values[lamp] === true };
  });
}

describe('bramki', () => {
  const cases: [ComponentKind, boolean[][]][] = [
    ['AND', [[false, false, false], [false, true, false], [true, false, false], [true, true, true]]],
    ['OR', [[false, false, false], [false, true, true], [true, false, true], [true, true, true]]],
    ['NAND', [[false, false, true], [false, true, true], [true, false, true], [true, true, false]]],
    ['NOR', [[false, false, true], [false, true, false], [true, false, false], [true, true, false]]],
    ['XOR', [[false, false, false], [false, true, true], [true, false, true], [true, true, false]]],
    ['XNOR', [[false, false, true], [false, true, false], [true, false, false], [true, true, true]]],
  ];

  for (const [kind, rows] of cases) {
    it(`${kind} ma poprawną tabelę prawdy`, () => {
      const b = new Builder();
      const a = b.add('SWITCH');
      const c = b.add('SWITCH');
      const gate = b.add(kind);
      const lamp = b.add('LAMP');
      b.link(a, gate, 0).link(c, gate, 1).link(gate, lamp);

      for (const [x, y, expected] of rows) {
        const r = settle(b.circuit, { [a]: x, [c]: y });
        expect(r.status).toBe('stable');
        expect(r.values[lamp]).toBe(expected);
      }
    });
  }

  it('NOT odwraca sygnał', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const not = b.add('NOT');
    const lamp = b.add('LAMP');
    b.link(sw, not).link(not, lamp);
    expect(settle(b.circuit, { [sw]: false }).values[lamp]).toBe(true);
    expect(settle(b.circuit, { [sw]: true }).values[lamp]).toBe(false);
  });

  it('niepodłączone wejście ma wartość 0', () => {
    const b = new Builder();
    const not = b.add('NOT');
    const lamp = b.add('LAMP');
    b.link(not, lamp);
    expect(settle(b.circuit, {}).values[lamp]).toBe(true);
  });

  it('sygnał potrzebuje czasu, żeby przejść przez łańcuch elementów', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const n1 = b.add('NOT');
    const n2 = b.add('NOT');
    const lamp = b.add('LAMP');
    b.link(sw, n1).link(n1, n2).link(n2, lamp);
    const r = settle(b.circuit, { [sw]: true });
    expect(r.status).toBe('stable');
    expect(r.values[lamp]).toBe(true);
    expect(r.ticks).toBeGreaterThan(1);
  });
});

describe('sprzężenie zwrotne', () => {
  it('wykrywa oscylator (NOT połączony sam ze sobą)', () => {
    const b = new Builder();
    const not = b.add('NOT');
    b.link(not, not);
    const r = settle(b.circuit, {});
    expect(r.status).toBe('oscillating');
    expect(r.period).toBe(2);
    expect(r.oscillating).toContain(not);
  });

  it('zatrzask SR z dwóch NOR zaraz po zbudowaniu jest stabilny (wyścig rozstrzyga się sam)', () => {
    const b = new Builder();
    const s = b.add('SWITCH');
    const r = b.add('SWITCH');
    const n1 = b.add('NOR');
    const n2 = b.add('NOR');
    b.link(r, n1, 0).link(s, n2, 0).link(n1, n2, 1).link(n2, n1, 1);
    const start = settle(b.circuit, {});
    expect(start.status).toBe('stable');
    // Dokładnie jedno wyjście ma 1 (Q i nie-Q), i tak samo przy każdym uruchomieniu.
    expect(start.values[n1] !== start.values[n2]).toBe(true);
    expect(settle(b.circuit, {}).values).toEqual(start.values);
    // Dalej działa jak zatrzask: ustaw i kasuj.
    const set = settle(b.circuit, { [s]: true }, { initial: start.values });
    expect(set.values[n1]).toBe(true);
    const held = settle(b.circuit, {}, { initial: set.values });
    expect(held.values[n1]).toBe(true);
  });

  it('zatrzask SR (z bramek OR i NOT) pamięta stan', () => {
    const b = new Builder();
    const s = b.add('SWITCH');
    const r = b.add('SWITCH');
    const or1 = b.add('OR');
    const or2 = b.add('OR');
    const q = b.add('NOT');
    const qbar = b.add('NOT');
    const lamp = b.add('LAMP');
    // Q = NOR(R, Qbar), Qbar = NOR(S, Q)
    b.link(r, or1, 0).link(qbar, or1, 1).link(or1, q);
    b.link(s, or2, 0).link(q, or2, 1).link(or2, qbar);
    b.link(q, lamp);

    const set = settle(b.circuit, { [s]: true, [r]: false });
    expect(set.status).toBe('stable');
    expect(set.values[lamp]).toBe(true);

    const holdOne = settle(b.circuit, { [s]: false, [r]: false }, { initial: set.values });
    expect(holdOne.status).toBe('stable');
    expect(holdOne.values[lamp]).toBe(true);

    const reset = settle(b.circuit, { [s]: false, [r]: true }, { initial: holdOne.values });
    expect(reset.status).toBe('stable');
    expect(reset.values[lamp]).toBe(false);

    const holdZero = settle(b.circuit, { [s]: false, [r]: false }, { initial: reset.values });
    expect(holdZero.status).toBe('stable');
    expect(holdZero.values[lamp]).toBe(false);
  });
});

describe('operacje na układzie', () => {
  it('nowy przewód zastępuje stary na zajętym wejściu', () => {
    const b = new Builder();
    const a = b.add('SWITCH');
    const c = b.add('SWITCH');
    const lamp = b.add('LAMP');
    b.link(a, lamp).link(c, lamp);
    expect(b.circuit.wires).toHaveLength(1);
    expect(b.circuit.wires[0].from.componentId).toBe(c);
  });

  it('jedno wyjście może zasilać wiele wejść', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const l1 = b.add('LAMP');
    const l2 = b.add('LAMP');
    b.link(sw, l1).link(sw, l2);
    expect(b.circuit.wires).toHaveLength(2);
  });

  it('identyczne połączenie niczego nie zmienia', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const lamp = b.add('LAMP');
    b.link(sw, lamp);
    const before = b.circuit;
    b.link(sw, lamp);
    expect(b.circuit).toBe(before);
  });

  it('odrzuca nieistniejące piny i elementy', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const lamp = b.add('LAMP');
    const badIn = connect(b.circuit, { componentId: sw, pin: 0 }, { componentId: lamp, pin: 1 });
    const badOut = connect(b.circuit, { componentId: lamp, pin: 0 }, { componentId: lamp, pin: 0 });
    const unknown = connect(b.circuit, { componentId: 'x', pin: 0 }, { componentId: lamp, pin: 0 });
    expect(badIn).toEqual({ ok: false, reason: 'invalid-pin' });
    expect(badOut).toEqual({ ok: false, reason: 'invalid-pin' });
    expect(unknown).toEqual({ ok: false, reason: 'unknown-component' });
  });

  it('usunięcie elementu usuwa jego przewody', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    const not = b.add('NOT');
    const lamp = b.add('LAMP');
    b.link(sw, not).link(not, lamp);
    const after = removeComponent(b.circuit, not);
    expect(after.components).toHaveLength(2);
    expect(after.wires).toHaveLength(0);
    // oryginał nie został zmieniony
    expect(b.circuit.wires).toHaveLength(2);
  });

  it('disconnect i moveComponent nie tworzą nowych obiektów bez zmiany', () => {
    const b = new Builder();
    const sw = b.add('SWITCH');
    expect(disconnect(b.circuit, 'nie-ma')).toBe(b.circuit);
    expect(moveComponent(b.circuit, sw, 0, 0)).toBe(b.circuit);
    const moved = moveComponent(b.circuit, sw, 40, 60);
    expect(moved).not.toBe(b.circuit);
    expect(structureKey(moved)).toBe(structureKey(b.circuit));
  });
});

describe('etykiety', () => {
  it('przełączniki dostają litery, lampki Q z numerem', () => {
    const b = new Builder();
    const a = b.add('SWITCH');
    const c = b.add('SWITCH');
    const and = b.add('AND');
    const lamp = b.add('LAMP');
    b.link(a, and, 0).link(c, and, 1).link(and, lamp);
    expect(assignLabels(b.circuit)).toMatchObject({ [a]: 'A', [c]: 'B', [lamp]: 'Q1' });
  });
});

describe('bramki wielowejściowe i zamiana bramki', () => {
  it('AND i OR z 3 i 4 wejściami', () => {
    for (const n of [3, 4]) {
      for (const kind of ['AND', 'OR'] as const) {
        const b = new Builder();
        const g = b.add(kind);
        b.circuit = setGateInputs(b.circuit, g, n);
        const ins = Array.from({ length: n }, () => b.add('SWITCH'));
        ins.forEach((s, p) => b.link(s, g, p));
        const lamp = b.add('LAMP');
        b.link(g, lamp);
        const rows = lampRows(b.circuit, ins, lamp);
        expect(rows).toHaveLength(2 ** n);
        for (const row of rows) {
          const expected = kind === 'AND' ? row.inputs.every(Boolean) : row.inputs.some(Boolean);
          expect(row.out).toBe(expected);
        }
      }
    }
  });

  it('zmniejszenie liczby wejść usuwa przewody tylko z usuniętych pinów', () => {
    const b = new Builder();
    const g = b.add('OR');
    b.circuit = setGateInputs(b.circuit, g, 4);
    const ins = Array.from({ length: 4 }, () => b.add('SWITCH'));
    ins.forEach((s, p) => b.link(s, g, p));
    b.circuit = setGateInputs(b.circuit, g, 2);
    expect(b.circuit.wires.map((w) => w.to.pin).sort()).toEqual([0, 1]);
    // NOT nie ma ustawianej liczby wejść.
    const not = b.add('NOT');
    expect(setGateInputs(b.circuit, not, 3)).toBe(b.circuit);
  });

  it('zamiana bramki zachowuje przewody, które pasują', () => {
    const b = new Builder();
    const a = b.add('SWITCH');
    const c = b.add('SWITCH');
    const g = b.add('AND');
    const lamp = b.add('LAMP');
    b.link(a, g, 0).link(c, g, 1).link(g, lamp);
    const nand = swapGate(b.circuit, g, 'NAND');
    expect(nand.wires).toHaveLength(3);
    expect(nand.components.find((x) => x.id === g)!.kind).toBe('NAND');
    const not = swapGate(nand, g, 'NOT');
    // NOT ma jedno wejście: przewód do pinu 1 znika, reszta zostaje.
    expect(not.wires.map((w) => `${w.from.componentId}>${w.to.componentId}.${w.to.pin}`)).toEqual([
      `${a}>${g}.0`,
      `${g}>${lamp}.0`,
    ]);
    // Przełącznika nie da się zamienić w bramkę.
    expect(swapGate(b.circuit, a, 'OR')).toBe(b.circuit);
  });

  it('zamiana AND z 4 wejściami na OR zachowuje 4 wejścia, na XOR wraca do 2', () => {
    const b = new Builder();
    const g = b.add('AND');
    b.circuit = setGateInputs(b.circuit, g, 4);
    const or = swapGate(b.circuit, g, 'OR');
    expect(or.components.find((x) => x.id === g)!.inputs).toBe(4);
    const xor = swapGate(or, g, 'XOR');
    expect(xor.components.find((x) => x.id === g)!.inputs).toBeUndefined();
  });

  it('zmiana opóźnienia dotyczy tylko opóźniacza', () => {
    const b = new Builder();
    const d = b.add('DELAY');
    const n = b.add('NOT');
    expect(setDelay(b.circuit, d, 99).components[0].delay).toBe(20);
    expect(setDelay(b.circuit, n, 5)).toBe(b.circuit);
    expect(structureKey(setDelay(b.circuit, d, 7))).not.toBe(structureKey(b.circuit));
  });
});

describe('grupy: kopiowanie', () => {
  it('wklejona kopia ma nowe id i przewody wewnątrz grupy', () => {
    const b = new Builder();
    const a = b.add('NOT');
    const c = b.add('NOT');
    const outside = b.add('LAMP');
    b.link(a, c).link(c, outside);
    const pasted = pasteFragment(b.circuit, fragmentOf(b.circuit, [a, c]), 100, 0);
    expect(pasted.ids).toHaveLength(2);
    expect(pasted.ids.some((id) => id === a || id === c)).toBe(false);
    // Jeden przewód skopiowany (wewnątrz grupy), przewód do lampki nie.
    expect(pasted.circuit.wires).toHaveLength(3);
  });
});

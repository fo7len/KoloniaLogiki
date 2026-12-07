import { describe, expect, it } from 'vitest';
import {
  CRATE_VALUES,
  dockChoices,
  createWorld,
  initialWorldState,
  machineNumbers,
  placeCrate,
  placeMachine,
  readSensors,
  removeAt,
  rotateMachine,
  setMachineConfig,
  setWall,
  stepWorld,
} from './index';
import type { Dir, MachineKind, Signals, WorldLayout, WorldState } from './index';

/** Pomocnik do składania świata w testach. */
class Builder {
  layout: WorldLayout = createWorld(10, 5);

  machine(kind: MachineKind, x: number, y: number, dir: Dir = 'E'): string {
    const r = placeMachine(this.layout, kind, { x, y }, dir);
    if (!r) throw new Error(`nie można postawić ${kind} na ${x},${y}`);
    this.layout = r.layout;
    return r.id;
  }

  crate(x: number, y: number, value = 0): string {
    const r = placeCrate(this.layout, { x, y }, value);
    if (!r) throw new Error(`nie można postawić skrzynki na ${x},${y}`);
    this.layout = r.layout;
    return r.id;
  }

  wall(x: number, y: number): this {
    this.layout = setWall(this.layout, { x, y }, true);
    return this;
  }

  /** Wykonuje kroki z sygnałami jednobitowymi (id maszyny -> włączona). */
  run(signals: Record<string, boolean>, ticks = 1, from?: WorldState): WorldState {
    let state = from ?? initialWorldState(this.layout);
    for (let i = 0; i < ticks; i++) state = stepWorld(this.layout, state, toSignals(signals));
    return state;
  }
}

const positions = (state: WorldState) => state.crates.map((c) => `${c.id}@${c.x},${c.y}`);

function toSignals(signals: Record<string, boolean>): Signals {
  return Object.fromEntries(Object.entries(signals).map(([id, on]) => [id, [on]]));
}

describe('piston', () => {
  it('wysuwa się i pcha rząd skrzynek', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0);
    const k1 = b.crate(1, 0);
    const k2 = b.crate(2, 0);
    const s = b.run({ [p]: true });
    expect(s.active[p]).toBe(true);
    expect(positions(s)).toEqual([`${k1}@2,0`, `${k2}@3,0`]);
  });

  it('pcha skrzynki razem ze ścianą, ale nie przez krawędź mapy', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0);
    const k = b.crate(1, 0);
    b.wall(2, 0);
    const s = b.run({ [p]: true });
    expect(s.active[p]).toBe(true);
    expect(positions(s)).toEqual([`${k}@2,0`]);
    expect(s.walls).toEqual(['3,0']);
    // Ściana przy krawędzi: rząd nie ma dokąd jechać.
    const edge = new Builder();
    const p2 = edge.machine('PISTON', 7, 0);
    edge.crate(8, 0);
    edge.wall(9, 0);
    expect(edge.run({ [p2]: true }).active[p2]).toBe(false);
  });

  it('nie pcha więcej niż trzech skrzynek naraz', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0);
    [1, 2, 3, 4].forEach((x) => b.crate(x, 0));
    expect(b.run({ [p]: true }).active[p]).toBe(false);
  });

  it('cofa się bez sygnału i nie ciągnie skrzynki', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0);
    const k = b.crate(1, 0);
    const out = b.run({ [p]: true });
    const back = b.run({}, 1, out);
    expect(back.active[p]).toBe(false);
    expect(positions(back)).toEqual([`${k}@2,0`]);
  });
});

describe('taśmociąg', () => {
  it('wiezie skrzynkę tylko z sygnałem', () => {
    const b = new Builder();
    const t1 = b.machine('CONVEYOR', 0, 0);
    b.machine('CONVEYOR', 1, 0);
    const k = b.crate(0, 0);
    expect(positions(b.run({}))).toEqual([`${k}@0,0`]);
    expect(positions(b.run({ [t1]: true }))).toEqual([`${k}@1,0`]);
  });

  it('dwie skrzynki na jedno pole: jedzie tylko starsza', () => {
    const b = new Builder();
    const left = b.machine('CONVEYOR', 0, 1, 'E');
    const top = b.machine('CONVEYOR', 1, 0, 'S');
    const k1 = b.crate(0, 1);
    const k2 = b.crate(1, 0);
    const s = b.run({ [left]: true, [top]: true });
    expect(positions(s)).toEqual([`${k1}@1,1`, `${k2}@1,0`]);
  });

  it('rząd skrzynek na taśmie jedzie razem, bez przerw', () => {
    const b = new Builder();
    const ids = [0, 1, 2].map((x) => b.machine('CONVEYOR', x, 0));
    const signals = Object.fromEntries(ids.map((id) => [id, true]));
    const k1 = b.crate(0, 0);
    const k2 = b.crate(1, 0);
    expect(positions(b.run(signals))).toEqual([`${k1}@1,0`, `${k2}@2,0`]);
  });

  it('skrzynki jadące naprzeciw siebie nie przenikają', () => {
    const b = new Builder();
    const a = b.machine('CONVEYOR', 0, 0, 'E');
    const c = b.machine('CONVEYOR', 1, 0, 'W');
    const k1 = b.crate(0, 0);
    const k2 = b.crate(1, 0);
    expect(positions(b.run({ [a]: true, [c]: true }))).toEqual([`${k1}@0,0`, `${k2}@1,0`]);
  });
});

describe('dok i magazyn', () => {
  it('podajnik wydaje skrzynkę tylko przy włączeniu (zbocze)', () => {
    const b = new Builder();
    const d = b.machine('DISPENSER', 0, 0);
    const on = b.run({ [d]: true }, 3);
    expect(on.crates).toHaveLength(1);
    expect(on.crates[0]).toMatchObject({ x: 1, y: 0 });
    const off = b.run({}, 1, on);
    // Pole przed podajnikiem jest zajęte, więc drugie włączenie nic nie wyda.
    expect(b.run({ [d]: true }, 1, off).crates).toHaveLength(1);
  });

  it('dok czeka na wolne pole i wydaje, gdy się zwolni (przy trwającym sygnale)', () => {
    const b = new Builder();
    const d = b.machine('DISPENSER', 0, 0);
    const belt = b.machine('CONVEYOR', 1, 0);
    b.crate(1, 0);
    const blocked = b.run({ [d]: true });
    expect(blocked.crates).toHaveLength(1);
    // Taśma zabiera pojemnik sprzed doku, więc dok wydaje czekający pojemnik.
    expect(b.run({ [d]: true, [belt]: true }, 1, blocked).crates).toHaveLength(2);
    // Bez sygnału czekanie przepada.
    expect(b.run({ [belt]: true }, 1, blocked).crates).toHaveLength(1);
  });

  it('magazyn przyjmuje kilka pojemników w jednym kroku', () => {
    const b = new Builder();
    const west = b.machine('CONVEYOR', 0, 1, 'E');
    const east = b.machine('CONVEYOR', 2, 1, 'W');
    b.machine('STORAGE', 1, 1);
    b.crate(0, 1);
    b.crate(2, 1);
    expect(b.run({ [west]: true, [east]: true }).delivered).toBe(2);
  });

  it('tłok wpycha pojemnik do magazynu', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0);
    b.crate(1, 0);
    b.machine('STORAGE', 2, 0);
    expect(b.run({ [p]: true }).delivered).toBe(1);
  });

  it('magazyn zbiera skrzynki i je liczy', () => {
    const b = new Builder();
    const belt = b.machine('CONVEYOR', 0, 0);
    b.machine('STORAGE', 1, 0);
    b.crate(0, 0);
    const s = b.run({ [belt]: true });
    expect(s.crates).toHaveLength(0);
    expect(s.delivered).toBe(1);
    expect(s.events?.map((e) => `${e.kind}:${e.no}`)).toEqual(['delivered:1']);
  });
});

describe('dane na pojemnikach', () => {
  it('skaner podaje obecność i bity liczby pojemnika na polu przed sobą', () => {
    const b = new Builder();
    const scanner = b.machine('SCANNER', 2, 0, 'S');
    expect(readSensors(b.layout, initialWorldState(b.layout))[scanner]).toEqual([false, false, false, false, false]);
    b.layout = placeCrate(b.layout, { x: 2, y: 1 }, 11)!.layout;
    // Kolejność: obecność, bity 1, 2, 4, 8 (11 = 8 + 2 + 1).
    expect(readSensors(b.layout, initialWorldState(b.layout))[scanner]).toEqual([true, true, true, false, true]);
    b.layout = placeCrate(b.layout, { x: 1, y: 1 }, 0)!.layout;
    const other = b.machine('SCANNER', 1, 2, 'N');
    // Pojemnik z zerem też jest widoczny (pin obecności).
    expect(readSensors(b.layout, initialWorldState(b.layout))[other]).toEqual([true, false, false, false, false]);
  });

  it('dok bez wyboru losuje ze wszystkich 16 liczb', () => {
    expect(dockChoices()).toEqual(CRATE_VALUES);
    expect(CRATE_VALUES).toHaveLength(16);
    expect(dockChoices({ pick: [7, 3, 3, 99] })).toEqual([3, 7]);
  });

  it('ramię przenosi pojemnik zza siebie przed siebie przy włączeniu', () => {
    const b = new Builder();
    const arm = b.machine('ARM', 1, 0, 'E');
    const k = b.crate(0, 0);
    // Trzy kroki z sygnałem 1: pojemnik przeniesiony raz (za ramieniem nic już nie ma).
    expect(positions(b.run({ [arm]: true }, 3))).toEqual([`${k}@2,0`]);
  });

  it('ramię z sygnałem 1 zdejmuje kolejne pojemniki z jadącej taśmy prosto do magazynu', () => {
    const b = new Builder();
    const belts = [0, 1, 2, 3, 4, 5, 6].map((x) => b.machine('CONVEYOR', x, 1, 'E'));
    const arm = b.machine('ARM', 4, 2, 'S');
    b.machine('STORAGE', 4, 3);
    b.crate(1, 1);
    b.crate(2, 1);
    b.crate(3, 1);
    const on = Object.fromEntries([...belts, arm].map((id) => [id, true]));
    const s = b.run(on, 6);
    expect(s.delivered).toBe(3);
    expect(s.crates).toHaveLength(0);
  });

  it('ramię z sygnałem włączonym wcześniej czeka na pojemnik, który dopiero dojedzie', () => {
    const b = new Builder();
    const belt0 = b.machine('CONVEYOR', 0, 1, 'E');
    const belt1 = b.machine('CONVEYOR', 1, 1, 'E');
    const arm = b.machine('ARM', 2, 2, 'S');
    const k = b.crate(0, 1);
    // Gdyby ramię reagowało tylko na zbocze, „zużyłoby” włączenie na pustym polu i pojemnik by przejechał.
    const s = b.run({ [belt0]: true, [belt1]: true, [arm]: true }, 4);
    expect(positions(s)).toEqual([`${k}@2,3`]);
  });

  it('ramię i tłok w tym samym kroku: ramię przenosi pojemnik w następnym kroku', () => {
    const b = new Builder();
    const piston = b.machine('PISTON', 0, 1, 'E');
    const arm = b.machine('ARM', 3, 1, 'E');
    const k = b.crate(1, 1);
    const s = b.run({ [piston]: true, [arm]: true }, 2);
    expect(positions(s)).toEqual([`${k}@4,1`]);
  });

  it('ramię nie odkłada pojemnika na zajęte pole', () => {
    const b = new Builder();
    const arm = b.machine('ARM', 1, 0, 'E');
    const k1 = b.crate(0, 0);
    const k2 = b.crate(2, 0);
    const s = b.run({ [arm]: true });
    expect(s.active[arm]).toBe(false);
    expect(positions(s)).toEqual([`${k1}@0,0`, `${k2}@2,0`]);
  });

  /** Kolory pojemników wydanych przez dok (co drugi krok zbocze, taśma odwozi do magazynu). */
  const dockRun = (config: Parameters<typeof setMachineConfig>[2], seed?: number) => {
    const b = new Builder();
    const d = b.machine('DISPENSER', 0, 0);
    b.layout = setMachineConfig(b.layout, d, config);
    b.machine('CONVEYOR', 1, 0);
    b.machine('STORAGE', 2, 0);
    const belt = b.layout.machines.find((m) => m.kind === 'CONVEYOR')!.id;
    const values: number[] = [];
    const seen = new Set<string>();
    let s = initialWorldState(b.layout, seed);
    for (let i = 0; i < 200; i++) {
      s = stepWorld(b.layout, s, toSignals({ [d]: i % 2 === 0, [belt]: true }));
      for (const c of s.crates) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        values.push(c.value);
      }
    }
    return values;
  };

  it('dok losowo: wszystkie liczby 0-15, to samo ziarno daje to samo, inne ziarno co innego', () => {
    const a = dockRun({}, 7);
    expect(a.length).toBeGreaterThan(80);
    expect(new Set(a)).toEqual(new Set(CRATE_VALUES));
    expect(dockRun({}, 7)).toEqual(a);
    expect(dockRun({}, 8)).not.toEqual(a);
  });

  it('dok z wybranymi liczbami wydaje tylko je', () => {
    expect(new Set(dockRun({ pick: [9] }, 5))).toEqual(new Set([9]));
    expect(new Set(dockRun({ pick: [0] }, 5))).toEqual(new Set([0]));
    expect(new Set(dockRun({ pick: [2, 5] }, 5))).toEqual(new Set([2, 5]));
  });

  it('magazyn z wybranym kolorem odrzuca pojemnik w innym kolorze', () => {
    const b = new Builder();
    const belt = b.machine('CONVEYOR', 0, 0);
    const store = b.machine('STORAGE', 1, 0);
    b.layout = setMachineConfig(b.layout, store, { accept: 1 });
    const k = b.crate(0, 0, 0);
    const s = b.run({ [belt]: true });
    expect(s.delivered).toBe(0);
    expect(positions(s)).toEqual([`${k}@0,0`]);
  });

});

describe('układ świata', () => {
  it('nie pozwala postawić dwóch rzeczy na jednym polu', () => {
    const b = new Builder();
    b.machine('PISTON', 0, 0);
    expect(placeMachine(b.layout, 'CONVEYOR', { x: 0, y: 0 })).toBeNull();
    expect(placeCrate(b.layout, { x: 0, y: 0 })).toBeNull();
  });

  it('obraca maszynę zgodnie z ruchem wskazówek zegara', () => {
    const b = new Builder();
    const p = b.machine('PISTON', 0, 0, 'N');
    expect(rotateMachine(b.layout, p).machines[0].dir).toBe('E');
  });

  it('nie obraca maszyn, dla których kierunek nie ma znaczenia', () => {
    const b = new Builder();
    const store = b.machine('STORAGE', 0, 0);
    expect(rotateMachine(b.layout, store)).toBe(b.layout);
  });

  it('gumka usuwa najpierw skrzynkę, potem maszynę', () => {
    const b = new Builder();
    const belt = b.machine('CONVEYOR', 0, 0);
    b.crate(0, 0);
    const first = removeAt(b.layout, { x: 0, y: 0 });
    expect(first.machineId).toBeNull();
    expect(first.layout.crates).toHaveLength(0);
    expect(removeAt(first.layout, { x: 0, y: 0 }).machineId).toBe(belt);
  });

  it('numeruje maszyny osobno dla każdego rodzaju', () => {
    const b = new Builder();
    const p1 = b.machine('PISTON', 0, 0);
    const c1 = b.machine('CONVEYOR', 1, 0);
    const p2 = b.machine('PISTON', 2, 0);
    expect(machineNumbers(b.layout)).toEqual({ [p1]: 1, [c1]: 1, [p2]: 2 });
  });
});

it('świat jest deterministyczny', () => {
  const b = new Builder();
  const d = b.machine('DISPENSER', 0, 2);
  const belts = [1, 2, 3, 4].map((x) => b.machine('CONVEYOR', x, 2));
  const p = b.machine('PISTON', 4, 3, 'N');
  b.machine('STORAGE', 4, 0);
  const pattern = (i: number): Record<string, boolean> => ({
    [d]: i % 4 === 0,
    [p]: i % 3 === 0,
    ...Object.fromEntries(belts.map((id) => [id, true])),
  });
  const simulate = () => {
    let s = initialWorldState(b.layout);
    for (let i = 0; i < 40; i++) s = stepWorld(b.layout, s, toSignals(pattern(i)));
    return s;
  };
  expect(simulate()).toEqual(simulate());
});

describe('stempel i sumator', () => {
  it('stempel nadaje pojemnikowi przed sobą liczbę z wejść 1, 2, 4, 8', () => {
    const b = new Builder();
    const stamper = b.machine('STAMPER', 2, 0, 'S');
    const k = b.crate(2, 1, 3);
    // Wejścia 1 i 4: liczba 5.
    const s = stepWorld(b.layout, initialWorldState(b.layout), { [stamper]: [true, false, true, false] });
    expect(s.crates.find((c) => c.id === k)?.value).toBe(5);
    expect(s.active[stamper]).toBe(true);
    // Bez włączonych wejść pojemnik dostaje 0.
    expect(stepWorld(b.layout, s, { [stamper]: [false, false, false, false] }).crates[0].value).toBe(0);
  });

  it('stempel bez pojemnika przed sobą nic nie robi, a pojemnik na jadącej taśmie dostaje liczbę i jedzie dalej', () => {
    const b = new Builder();
    const stamper = b.machine('STAMPER', 1, 0, 'S');
    const belt = b.machine('CONVEYOR', 1, 1, 'E');
    b.machine('CONVEYOR', 2, 1, 'E');
    const k = b.crate(1, 1, 0);
    const signals = { [stamper]: [false, false, false, true], [belt]: [true] };
    const s = stepWorld(b.layout, initialWorldState(b.layout), signals);
    expect(s.crates).toEqual([expect.objectContaining({ id: k, x: 2, y: 1, value: 8 })]);
    const later = stepWorld(b.layout, s, signals);
    expect(later.active[stamper]).toBe(false);
    expect(later.crates[0].value).toBe(8);
  });

  /** Sumator na (3,2) wydaje na wschód: A czeka na (3,1), B na (3,3). */
  function adder(a: number, bValue: number) {
    const b = new Builder();
    const id = b.machine('ADDER', 3, 2, 'E');
    b.crate(3, 1, a);
    b.crate(3, 3, bValue);
    return { b, id };
  }

  it('sumator wciąga parę, a w następnym kroku wydaje jeden pojemnik z sumą', () => {
    const { b, id } = adder(9, 4);
    const pulled = b.run({ [id]: false });
    expect(pulled.merging?.[id]).toHaveLength(2);
    expect(pulled.crates.every((c) => c.x === 3 && c.y === 2)).toBe(true);
    const out = b.run({ [id]: false }, 1, pulled);
    expect(out.merging).toBeUndefined();
    expect(out.crates).toEqual([expect.objectContaining({ x: 4, y: 2, value: 13 })]);
  });

  it('sumator odejmuje B od A przy wejściu 1 i liczy modulo 16', () => {
    expect(adder(9, 4).b.run({ [adder(9, 4).id]: true }, 2).crates[0].value).toBe(5);
    const minus = adder(3, 5);
    expect(minus.b.run({ [minus.id]: true }, 2).crates[0].value).toBe(14);
    const plus = adder(9, 9);
    expect(plus.b.run({ [plus.id]: false }, 2).crates[0].value).toBe(2);
  });

  it('sumator czeka z wynikiem, dopóki pole przed nim jest zajęte', () => {
    const { b, id } = adder(1, 2);
    b.crate(4, 2, 7);
    const s = b.run({ [id]: false }, 3);
    expect(s.merging?.[id]).toBeDefined();
    expect(s.crates).toHaveLength(3);
  });

  it('sumator bez pary nic nie robi', () => {
    const b = new Builder();
    const id = b.machine('ADDER', 3, 2, 'E');
    const k = b.crate(3, 1, 6);
    const s = b.run({ [id]: false }, 3);
    expect(positions(s)).toEqual([`${k}@3,1`]);
  });

  it('pchnięty tłokiem sumator zabiera pojemniki ze środka', () => {
    const { b, id } = adder(1, 2);
    const p = b.machine('PISTON', 2, 2, 'E');
    const pulled = b.run({ [id]: false, [p]: false });
    const pushed = b.run({ [id]: false, [p]: true }, 1, pulled);
    expect(pushed.placed?.[id]).toEqual({ x: 4, y: 2 });
    // Pojemniki jadą razem z sumatorem, a wynik wychodzi przed jego nowym miejscem.
    expect(pushed.crates).toEqual([expect.objectContaining({ x: 5, y: 2, value: 3 })]);
  });
});

describe('radar', () => {
  /** Liczba z wyjść radaru (bity 1, 2, 4, 8). */
  const count = (b: Builder, id: string, state = initialWorldState(b.layout)) =>
    readSensors(b.layout, state)[id].reduce((sum, on, bit) => sum + (on ? 1 << bit : 0), 0);

  it('liczy pojemniki na 8 polach: po bokach i w dwóch rzędach przed sobą', () => {
    const b = new Builder();
    const radar = b.machine('RADAR', 4, 4, 'N');
    expect(readSensors(b.layout, initialWorldState(b.layout))[radar]).toEqual([false, false, false, false]);
    b.crate(3, 4);
    b.crate(5, 2, 9);
    b.crate(4, 3);
    expect(count(b, radar)).toBe(3);
    // Pola za radarem i dalej niż dwa rzędy nie należą do obszaru.
    b.crate(4, 1);
    b.crate(6, 3);
    expect(count(b, radar)).toBe(3);
  });

  it('pełny obszar daje 8 (tylko pin 8)', () => {
    const b = new Builder();
    const radar = b.machine('RADAR', 4, 2, 'E');
    for (const [x, y] of [[4, 1], [4, 3], [5, 1], [5, 2], [5, 3], [6, 1], [6, 2], [6, 3]]) b.crate(x, y);
    expect(readSensors(b.layout, initialWorldState(b.layout))[radar]).toEqual([false, false, false, true]);
  });

  it('obrót zmienia obszar', () => {
    const b = new Builder();
    const radar = b.machine('RADAR', 4, 2, 'E');
    b.crate(3, 2);
    expect(count(b, radar)).toBe(0);
    b.layout = rotateMachine(rotateMachine(b.layout, radar), radar);
    expect(count(b, radar)).toBe(1);
  });

  it('przy krawędzi planszy liczy tylko pola na planszy', () => {
    const b = new Builder();
    const radar = b.machine('RADAR', 0, 4, 'N');
    b.crate(1, 4);
    b.crate(0, 3);
    b.crate(1, 2);
    expect(count(b, radar)).toBe(3);
  });

  it('nie liczy pojemników wciągniętych przez sumator', () => {
    const b = new Builder();
    const adder = b.machine('ADDER', 3, 2, 'E');
    b.crate(3, 1, 1);
    b.crate(3, 3, 2);
    const radar = b.machine('RADAR', 2, 2, 'E');
    expect(count(b, radar)).toBe(2);
    const pulled = b.run({ [adder]: false });
    expect(pulled.merging?.[adder]).toHaveLength(2);
    expect(count(b, radar, pulled)).toBe(0);
  });
});

describe('sumator: działanie z chwili wciągnięcia pary', () => {
  it('odejmuje, gdy przy wciągnięciu wejście było 1, nawet jeśli potem spadło do 0', () => {
    const b = new Builder();
    const id = b.machine('ADDER', 3, 2, 'E');
    b.crate(3, 1, 9);
    b.crate(3, 3, 4);
    const pulled = b.run({ [id]: true });
    const out = b.run({ [id]: false }, 1, pulled);
    expect(out.crates).toEqual([expect.objectContaining({ x: 4, y: 2, value: 5 })]);
  });
});

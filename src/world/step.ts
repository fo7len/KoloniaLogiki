import { CRATE_BITS, MACHINE_DEFS, cellKey, dockChoices, isFloor, nextRandom, offset, opposite, radarCells, rotateClockwise } from './machines';
import { crateAt, inBounds, isWall, machineAt } from './world';
import type { Cell, Crate, CrateEvent, Machine, Readings, Signals, WorldLayout, WorldState } from './types';

/** Ile rzeczy w rzędzie (pojemników, ścian, maszyn) może naraz pchnąć jeden tłok. */
export const MAX_PUSH = 3;

/** Stan na starcie biegu; `seed`: ziarno losowania doków (bez niego zawsze to samo). */
export function initialWorldState(layout: WorldLayout, seed?: number): WorldState {
  return {
    // Pojemniki z układu dostają numery 1...n (w kolejności układu); doki liczą dalej.
    crates: layout.crates.map((c, i) => ({ ...c, no: i + 1 })),
    nextCrateNo: layout.crates.length + 1,
    active: {},
    received: {},
    ...(seed !== undefined ? { rng: seed | 0 } : {}),
    tick: 0,
    delivered: 0,
    nextCrateId: 1,
  };
}

/**
 * Układ efektywny: maszyny i ściany na ich bieżących miejscach w tym biegu (tłoki mogą je
 * przesuwać). Logika maszyn się nie zmienia: id, porty i przewody zostają.
 */
export function effectiveLayout(layout: WorldLayout, state: WorldState): WorldLayout {
  const { placed } = state;
  if (!placed && !state.walls) return layout;
  return {
    ...layout,
    machines: placed ? layout.machines.map((m) => (placed[m.id] ? { ...m, ...placed[m.id] } : m)) : layout.machines,
    walls: state.walls ?? layout.walls,
  };
}

/** Pola zajęte przez wysunięte głowice tłoków. */
function pistonHeads(layout: WorldLayout, active: Record<string, boolean>): Set<string> {
  const heads = new Set<string>();
  for (const m of layout.machines) {
    if (m.kind === 'PISTON' && active[m.id]) heads.add(cellKey(offset(m, m.dir)));
  }
  return heads;
}

/** Czy pole jest zablokowane dla pojemnika: poza mapą, ściana, obudowa maszyny albo wysunięta głowica tłoka. */
function isBlocked(layout: WorldLayout, heads: Set<string>, cell: Cell): boolean {
  if (!inBounds(layout, cell) || isWall(layout, cell) || heads.has(cellKey(cell))) return true;
  const machine = machineAt(layout, cell);
  return !!machine && MACHINE_DEFS[machine.kind].solid;
}

/** Czy magazyn na polu odmówi pojemnika (przyjmuje tylko swoją liczbę, gdy ją ustawiono). */
function refused(layout: WorldLayout, crate: Crate, cell: Cell): boolean {
  const machine = machineAt(layout, cell);
  const accept = machine?.kind === 'STORAGE' ? machine.config?.accept : undefined;
  return accept !== undefined && crate.value !== accept;
}

const sortById = (a: { id: string }, b: { id: string }) => parseInt(a.id.slice(1), 10) - parseInt(b.id.slice(1), 10);

/**
 * Jeden krok świata. Deterministyczny: ten sam układ, stan i sygnały zawsze dają ten sam wynik.
 *
 * Kolejność: 0) stemple, 1) taśmy przyjmują sygnał, 2) tłoki (pchają pojemniki, ściany i maszyny),
 * 3) ramiona (dopóki mają sygnał), 4) taśmy wiozą pojemniki, 5) magazyny, 6) sumatory, 7) doki.
 */
export function stepWorld(layout: WorldLayout, state: WorldState, signals: Signals): WorldState {
  const placed: Record<string, Cell> = { ...state.placed };
  let walls: string[] = state.walls ?? layout.walls;
  // Czy w tym biegu ściany stoją gdzie indziej niż w układzie (wtedy są zapisane w stanie).
  let wallsMoved = state.walls !== undefined;
  let L = effectiveLayout(layout, state);
  const rebuild = () => {
    L = { ...layout, machines: layout.machines.map((m) => (placed[m.id] ? { ...m, ...placed[m.id] } : m)), walls };
  };
  const machines = () => [...L.machines].sort(sortById);
  const active: Record<string, boolean> = { ...state.active };
  let crates: Crate[] = state.crates.map((c) => ({ ...c }));
  const sig = (m: Machine) => signals[m.id]?.[0] === true;
  const events: CrateEvent[] = [];
  let nextCrateNo = state.nextCrateNo ?? state.crates.length + 1;
  const event = (c: Crate, kind: CrateEvent['kind'], at: Cell, machine?: string) =>
    events.push({ no: c.no ?? 0, kind, value: c.value, x: at.x, y: at.y, ...(machine ? { machine } : {}) });
  // Zbocze narastające: sygnał jest teraz 1, a w poprzednim kroku był 0.
  const rising = (m: Machine) => sig(m) && state.received[m.id]?.[0] !== true;
  // Pojemniki wciągnięte przez sumatory: stoją w środku sumatora i nic ich nie rusza.
  const merging: Record<string, [string, string]> = { ...state.merging };
  const inside = new Set(Object.values(merging).flat());

  // 0. Stemple: pojemnik na polu przed stemplem dostaje liczbę z wejść stempla (1, 2, 4, 8).
  for (const m of machines()) {
    if (m.kind !== 'STAMPER') continue;
    const crate = crateAt(crates, offset(m, m.dir));
    active[m.id] = !!crate && !inside.has(crate.id);
    if (!crate || !active[m.id]) continue;
    const value = (signals[m.id] ?? []).reduce((sum, on, b) => sum + (on ? 1 << b : 0), 0);
    crates = crates.map((c) => (c.id === crate.id ? { ...c, value } : c));
  }

  // 1. Taśmy przyjmują sygnał.
  for (const m of machines()) {
    if (m.kind === 'CONVEYOR') active[m.id] = sig(m);
  }

  // 2. Tłoki: najpierw cofają się wszystkie bez sygnału, potem wysuwają pozostałe. Wysuwający się
  //    tłok pcha rząd przed sobą: pojemniki, ściany i maszyny (także inne, niewysunięte tłoki),
  //    najwyżej MAX_PUSH pól. Maszyny podłogowe (taśma, magazyn) zostają na miejscu; jadą tylko
  //    pojemniki z nich.
  const moved = new Set<string>();
  for (const m of machines()) {
    if (m.kind === 'PISTON') active[m.id] = sig(m) && active[m.id] === true;
  }
  for (const first of machines()) {
    // Bieżące miejsce: tłok mógł zostać przesunięty przez inny tłok wcześniej w tym kroku.
    const m = L.machines.find((x) => x.id === first.id) ?? first;
    if (m.kind !== 'PISTON' || !sig(m) || active[m.id]) continue;
    const heads = pistonHeads(L, active);
    type Item = { cell: Cell; crate?: Crate; machine?: Machine; wall: boolean };
    const row: Item[] = [];
    let cursor = offset(m, m.dir);
    let fail = false;
    for (;;) {
      if (!inBounds(L, cursor) || heads.has(cellKey(cursor))) {
        fail = true;
        break;
      }
      const crate = crateAt(crates, cursor);
      const machine = machineAt(L, cursor);
      const wall = isWall(L, cursor);
      // Wszystko oprócz maszyn podłogowych jest pchane jak blok.
      const pushable = machine !== undefined && !isFloor(machine.kind);
      // Wysunięty tłok stoi w miejscu.
      if (pushable && machine!.kind === 'PISTON' && active[machine!.id]) {
        fail = true;
        break;
      }
      if (!crate && !pushable && !wall) break;
      row.push({ cell: cursor, crate, machine: pushable ? machine : undefined, wall });
      if (row.length > MAX_PUSH) {
        fail = true;
        break;
      }
      cursor = offset(cursor, m.dir);
    }
    if (!fail && row.length > 0) {
      // Ściana albo maszyna nie wjedzie na pole z inną maszyną (np. na taśmę); pojemnik może.
      const lands = (item: Item, target: Cell) =>
        !(item.machine || item.wall) || !machineAt(L, target) || row.some((r) => r.machine && r.cell.x === target.x && r.cell.y === target.y);
      const last = row[row.length - 1];
      const endOk = !last.machine && !last.wall ? !isBlocked(L, heads, cursor) : !machineAt(L, cursor) && !isBlocked(L, heads, cursor);
      // Pojemnik nie wjedzie do magazynu, który go nie przyjmie.
      const accepted = (item: Item, target: Cell) => !item.crate || !refused(L, item.crate, target);
      fail =
        !endOk ||
        row.some((item, i) => {
          const target = i + 1 < row.length ? row[i + 1].cell : cursor;
          return !lands(item, target) || !accepted(item, target);
        });
    }
    if (fail) continue;
    // Przesunięcie całego rzędu o jedno pole.
    const shift = (c: Cell) => offset(c, m.dir);
    const crateIds = new Set(row.filter((r) => r.crate).map((r) => r.crate!.id));
    for (const r of row) for (const id of (r.machine && merging[r.machine.id]) || []) crateIds.add(id);
    crates = crates.map((c) => (crateIds.has(c.id) ? { ...c, ...shift(c) } : c));
    crateIds.forEach((id) => moved.add(id));
    const from = new Set(row.filter((r) => r.wall).map((r) => cellKey(r.cell)));
    if (from.size > 0) {
      wallsMoved = true;
      walls = [...walls.filter((k) => !from.has(k)), ...row.filter((r) => r.wall).map((r) => cellKey(shift(r.cell)))];
    }
    for (const r of row) if (r.machine) placed[r.machine.id] = shift(r.cell);
    if (row.some((r) => r.machine || r.wall)) rebuild();
    active[m.id] = true;
  }

  // 3. Ramiona robotyczne: dopóki mają sygnał 1, w każdym kroku przenoszą (najwyżej jeden) pojemnik
  //    z pola za sobą na pole przed sobą. Dzięki temu zdejmują pojemniki także z jadącej taśmy
  //    i nie gubią polecenia, gdy pojemnik dojedzie chwilę później.
  for (const m of machines()) {
    if (m.kind !== 'ARM') continue;
    active[m.id] = false;
    if (!sig(m)) continue;
    const heads = pistonHeads(L, active);
    const from = offset(m, opposite(m.dir));
    const to = offset(m, m.dir);
    const crate = crateAt(crates, from);
    if (!crate || moved.has(crate.id) || inside.has(crate.id)) continue;
    if (isBlocked(L, heads, to) || crateAt(crates, to)) continue;
    if (refused(L, crate, to)) {
      event(crate, 'refusedOrder', to, machineAt(L, to)?.id);
      continue;
    }
    crates = crates.map((c) => (c.id === crate.id ? { ...c, x: to.x, y: to.y } : c));
    moved.add(crate.id);
    active[m.id] = true;
  }

  // 4. Taśmy: zamiary ruchu wszystkich pojemników, potem odrzucenie konfliktów, na końcu wszystkie
  //    ruchy naraz. Pojemnik przeniesiony w tym kroku już nie jedzie. Magazyn, który pojemnika
  //    nie przyjmie, stoi przed nim jak ściana.
  const heads = pistonHeads(L, active);
  const targets = new Map<string, Cell>();
  for (const c of crates) {
    if (moved.has(c.id)) continue;
    const belt = machineAt(L, c);
    if (belt?.kind === 'CONVEYOR' && active[belt.id]) targets.set(c.id, offset(c, belt.dir));
  }
  const order = new Map(crates.map((c, i) => [c.id, i] as const));
  const valid = new Set(targets.keys());
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...valid]) {
      const target = targets.get(id)!;
      const self = crates[order.get(id)!];
      const occupant = crateAt(crates, target);
      const sink = machineAt(L, target)?.kind;
      const blocked =
        isBlocked(L, heads, target) ||
        refused(L, self, target) ||
        // Pole zajęte przez pojemnik, który stoi albo jedzie prosto na nas (zamiana miejsc).
        (occupant !== undefined &&
          (!valid.has(occupant.id) ||
            (targets.get(occupant.id)!.x === self.x && targets.get(occupant.id)!.y === self.y))) ||
        // Dwa pojemniki na jedno pole: pierwszeństwo ma starszy (wcześniej na liście).
        // Magazyn przyjmuje naraz dowolnie wiele pojemników.
        (sink !== 'STORAGE' &&
          [...valid].some(
            (other) =>
              other !== id &&
              order.get(other)! < order.get(id)! &&
              targets.get(other)!.x === target.x &&
              targets.get(other)!.y === target.y,
          ));
      if (blocked) {
        valid.delete(id);
        changed = true;
      }
    }
  }
  // Odmowy (pojemnik czeka przed magazynem, który go nie przyjmie): do animacji.
  for (const [id, target] of targets) {
    if (valid.has(id)) continue;
    const self = crates[order.get(id)!];
    if (refused(L, self, target)) event(self, 'refusedOrder', target, machineAt(L, target)?.id);
  }
  crates = crates.map((c) => (valid.has(c.id) ? { ...c, ...targets.get(c.id)! } : c));

  // 5. Magazyny zbierają pojemniki, które na nie wjechały (dostarczone).
  let delivered = state.delivered;
  crates = crates.filter((c) => {
    const m = machineAt(L, c);
    if (m?.kind !== 'STORAGE') return true;
    delivered++;
    event(c, 'delivered', c, m.id);
    return false;
  });

  // 6. Sumatory. Sumator z parą w środku wydaje przed sobą jeden pojemnik z wynikiem, gdy to pole
  //    jest wolne: wejście 0 daje A + B, wejście 1 daje A − B (liczy się wejście z chwili wciągnięcia
  //    pary). Wynik spoza 0-15 traci piąty bit
  //    (wynik modulo 16, jak w prawdziwym sumatorze 4-bitowym): 9 + 9 = 2, 3 − 5 = 14.
  //    Potem wolne sumatory wciągają parę: A z pola po lewej, B z pola po prawej (patrząc tam,
  //    gdzie sumator wydaje). Oba pojemniki muszą tam stać od poprzedniego kroku.
  let nextCrateId = state.nextCrateId;
  const span = 1 << CRATE_BITS;
  for (const m of machines()) {
    if (m.kind !== 'ADDER') continue;
    const pair = merging[m.id];
    if (!pair) {
      active[m.id] = sig(m);
      continue;
    }
    const [a, b] = pair.map((id) => crates.find((c) => c.id === id));
    const front = offset(m, m.dir);
    if (a && b && (isBlocked(L, heads, front) || crateAt(crates, front) || machineAt(L, front)?.kind === 'STORAGE')) continue;
    delete merging[m.id];
    if (!a || !b) continue;
    const value = (active[m.id] ? a.value - b.value + span : a.value + b.value) % span;
    crates = crates.filter((c) => c !== a && c !== b);
    crates.push({ id: `d${nextCrateId}`, no: nextCrateNo++, x: front.x, y: front.y, value });
    nextCrateId++;
  }
  const stood = (c: Crate | undefined): c is Crate =>
    !!c && !moved.has(c.id) && !valid.has(c.id) && !inside.has(c.id) && state.crates.some((o) => o.id === c.id);
  for (const m of machines()) {
    if (m.kind !== 'ADDER' || merging[m.id]) continue;
    const right = rotateClockwise(m.dir);
    const a = crateAt(crates, offset(m, opposite(right)));
    const b = crateAt(crates, offset(m, right));
    if (!stood(a) || !stood(b)) continue;
    crates = crates.map((c) => (c === a || c === b ? { ...c, x: m.x, y: m.y } : c));
    merging[m.id] = [a.id, b.id];
    active[m.id] = sig(m);
  }

  // 7. Doki wydają pojemnik przy zmianie sygnału z 0 na 1 (zbocze narastające). Gdy pole przed
  //    dokiem jest zajęte, dok czeka i wydaje, kiedy się zwolni (o ile sygnał nadal trwa).
  let rng = state.rng;
  const pending: Record<string, boolean> = {};
  for (const m of machines()) {
    if (m.kind !== 'DISPENSER') continue;
    active[m.id] = sig(m);
    if (!rising(m) && !(sig(m) && state.pending?.[m.id])) continue;
    const front = offset(m, m.dir);
    if (isBlocked(L, heads, front) || crateAt(crates, front) || machineAt(L, front)?.kind === 'STORAGE') {
      pending[m.id] = true;
      continue;
    }
    // Losowo spośród dozwolonych liczb (jeden dozwolony: zawsze ten sam, bez losowania).
    const choices = dockChoices(m.config);
    let value = choices[0];
    if (choices.length > 1) {
      const draw = nextRandom(rng ?? 1);
      rng = draw.state;
      value = choices[Math.floor(draw.value * choices.length)];
    }
    crates.push({ id: `d${nextCrateId}`, no: nextCrateNo++, x: front.x, y: front.y, value });
    nextCrateId++;
  }

  // Zapis sygnałów maszyn wykonawczych (do wykrywania zboczy w następnym kroku).
  const received: Record<string, boolean[]> = {};
  for (const m of L.machines) {
    const def = MACHINE_DEFS[m.kind];
    if (def.role !== 'actuator') continue;
    received[m.id] = Array.from({ length: def.pins }, (_, p) => signals[m.id]?.[p] === true);
  }

  return {
    crates,
    active,
    received,
    tick: state.tick + 1,
    delivered,
    nextCrateId,
    pending,
    ...(rng !== undefined ? { rng } : {}),
    ...(Object.keys(placed).length > 0 ? { placed } : {}),
    ...(wallsMoved ? { walls } : {}),
    ...(events.length > 0 ? { events } : {}),
    ...(Object.keys(merging).length > 0 ? { merging } : {}),
    nextCrateNo,
  };
}

/** Odczyty czujników dla logiki: id maszyny -> wartości jej wyjść. */
export function readSensors(layout: WorldLayout, state: WorldState): Readings {
  const out: Readings = {};
  const inside = new Set(Object.values(state.merging ?? {}).flat());
  for (const m of effectiveLayout(layout, state).machines) {
    if (m.kind === 'RADAR') {
      // Radar liczy pojemniki na polach swojego obszaru, bez pojemników w sumatorach.
      const area = new Set(radarCells(m).filter((c) => inBounds(layout, c)).map(cellKey));
      const count = state.crates.filter((c) => area.has(cellKey(c)) && !inside.has(c.id)).length;
      out[m.id] = Array.from({ length: CRATE_BITS }, (_, b) => (count >> b) % 2 === 1);
      continue;
    }
    if (m.kind !== 'SCANNER') continue;
    // Skaner czyta pole przed sobą: obecność pojemnika, a potem bity liczby 1, 2, 4, 8
    // (bez pojemnika same zera).
    const crate = crateAt(state.crates, offset(m, m.dir));
    const value = crate?.value ?? 0;
    out[m.id] = [!!crate, ...Array.from({ length: CRATE_BITS }, (_, b) => (value >> b) % 2 === 1)];
  }
  return out;
}

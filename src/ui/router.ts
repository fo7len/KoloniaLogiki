/**
 * Trasowanie przewodów w podziemiu (jak w edytorach schematów): wszystkie przewody po kolei
 * na wspólnej siatce co 20 jednostek, najtańszą drogą (A* z kierunkiem, więc liczy zakręty).
 *
 * - Klocki i skała to przeszkody; przewód nie przechodzi przez rysunek klocka.
 * - Pin i krótki odcinek przy nim (korytarz) należą tylko do przewodów tego sygnału.
 * - Przewody różnych źródeł nie biegną po tym samym torze (mogą się tylko przecinać).
 * - Przewody z jednego wyjścia tworzą drzewo: kolejny startuje z dowolnego miejsca już
 *   poprowadzonych, więc mają wspólny pień, a w miejscu odejścia jest jedna kropka.
 * Czysty TypeScript (bez Reacta).
 */

export interface Point {
  x: number;
  y: number;
}

/** Prostokąt w jednostkach planszy. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pin na planszy: wyjście (przewód odchodzi w prawo) albo wejście (dochodzi z lewej). */
export interface RoutePin {
  x: number;
  y: number;
  side: 'in' | 'out';
  /** Sygnał, do którego należy pin (wyjście: ono samo, wejście: źródło dochodzącego przewodu). */
  owner: string;
}

export interface RouteWire {
  id: string;
  /** Klucz wyjścia (źródła). */
  source: string;
  from: RoutePin;
  to: RoutePin;
}

export interface RouteInput {
  /** Rozmiar planszy w jednostkach. */
  width: number;
  height: number;
  /** Pola skały (w polach logiki o boku `cell`). */
  rocks: { x: number; y: number }[];
  cell: number;
  /** Rysunki klocków (przewód przez nie nie przechodzi). */
  obstacles: Box[];
  /** Miejsca, którędy lepiej nie prowadzić przewodów (napisy), z kosztem. */
  soft: (Box & { cost: number })[];
  /** Wszystkie piny na planszy (także te bez przewodów). */
  pins: RoutePin[];
  wires: RouteWire[];
}

export interface RouteResult {
  paths: Map<string, Point[]>;
  junctions: { source: string; at: Point }[];
}

/** Odstęp torów siatki. */
const STEP = 20;
/**
 * Przy pinach siatka jest dwa razy gęstsza (tory co 10 w promieniu `FINE_REACH`): w ciasnych
 * kanałach między blokami jest wtedy dość torów. Kara `SIDE` sprawia, że gdy jest miejsce,
 * przewody i tak trzymają odstęp ok. 20. Dalej od pinów zostaje rzadka siatka (szybkość).
 */
const FINE = 10;
/** Waga heurystyki A* (nieco ponad 1: szybciej, trasy prawie zawsze tak samo dobre). */
const HEURISTIC = 1.25;
const FINE_REACH = 60;
const BEND = 40;
const OVERLAP = 150;
const CROSS = 25;
const NEAR = 8;
/** Bieg tuż obok cudzego przewodu (tory bliżej niż `SIDE_GAP`): kosztuje, żeby przewody się nie zlewały. */
const SIDE = 40;
const SIDE_GAP = 15;
/** Zwykłe wiersze siatki bliżej niż tyle od wiersza pinu znikają (bez bliźniaczych torów). */
const ROW_GAP = 9;
/** Wnętrze klocka w drugim przebiegu (gdy inaczej nie ma drogi): bardzo drogie, ale przejezdne. */
const THROUGH = 400;

// Kierunki: 0 prawo, 1 dół, 2 lewo, 3 góra, 4 brak (start).
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

const inside = (b: Box, x: number, y: number, pad = 0) =>
  x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;

/** Kopiec minimalny po kosztach (A*). */
class Heap {
  private items: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, key: number) {
    const a = this.items;
    const k = this.keys;
    a.push(item);
    k.push(key);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [a[p], a[i]] = [a[i], a[p]];
      [k[p], k[i]] = [k[i], k[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const k = this.keys;
    const top = a[0];
    const lastItem = a.pop()!;
    const lastKey = k.pop()!;
    if (a.length > 0) {
      a[0] = lastItem;
      k[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && k[l] < k[m]) m = l;
        if (r < a.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        [k[m], k[i]] = [k[i], k[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Siatka trasowania: węzły, przeszkody i zajętość przez już poprowadzone przewody. */
export class RouteGrid {
  readonly xs: number[];
  readonly ys: number[];
  readonly nx: number;
  readonly ny: number;
  /** 0 wolny, 1 przeszkoda (klocek), 2 skała (zawsze twarda). */
  readonly hard: Uint8Array;
  readonly extra: Float32Array;
  /** Numery sygnałów (tablice liczb zamiast map z napisami: wyszukiwanie zagląda tu na każdym kroku). */
  private readonly ids = new Map<string, number>();
  /** Węzeł zarezerwowany dla sygnału (pin i jego korytarz): numer sygnału albo -1. */
  private readonly reservedId: Int32Array;
  /**
   * Zajętość: sygnały biegnące przez węzeł poziomo (H) i pionowo (V). Zapamiętane są dwa pierwsze;
   * -2 w drugim miejscu znaczy „jeszcze inne” (wystarczy do kar za nakładanie się).
   */
  private readonly occH1: Int32Array;
  private readonly occH2: Int32Array;
  private readonly occV1: Int32Array;
  private readonly occV2: Int32Array;

  constructor(input: Omit<RouteInput, 'wires'>) {
    const near = (v: number, at: number[]) => at.some((a) => Math.abs(a - v) <= FINE_REACH);
    const pinXs = input.pins.map((p) => p.x);
    const xs: number[] = [];
    for (let x = 0; x <= input.width; x += FINE) if (x % STEP === 0 || near(x, pinXs)) xs.push(x);
    // Wiersze na wysokościach pinów: przewód wychodzi z pinu prosto, bez ząbka. Zwykłe wiersze
    // tuż obok wiersza pinu znikają: dwa tory 1-7 jednostek od siebie wyglądają jak jeden przewód.
    const pinRows = [...new Set(input.pins.filter((p) => p.y > 0 && p.y < input.height).map((p) => rowKey(p.y)))];
    const ys = new Set<number>(pinRows);
    for (let y = 0; y <= input.height; y += FINE) {
      if (y % STEP !== 0 && !near(y, pinRows)) continue;
      if (y === 0 || y >= input.height || !pinRows.some((r) => Math.abs(r - y) < ROW_GAP)) ys.add(y);
    }
    this.xs = xs;
    this.ys = [...ys].sort((a, b) => a - b);
    this.nx = this.xs.length;
    this.ny = this.ys.length;
    const n = this.nx * this.ny;
    this.hard = new Uint8Array(n);
    this.extra = new Float32Array(n);
    this.reservedId = new Int32Array(n).fill(-1);
    this.occH1 = new Int32Array(n).fill(-1);
    this.occH2 = new Int32Array(n).fill(-1);
    this.occV1 = new Int32Array(n).fill(-1);
    this.occV2 = new Int32Array(n).fill(-1);

    const rockSet = new Set(input.rocks.map((r) => `${r.x},${r.y}`));
    const colsCount = Math.round(input.width / input.cell);
    const rowsCount = Math.round(input.height / input.cell);
    for (let j = 0; j < this.ny; j++) {
      const y = this.ys[j];
      for (let i = 0; i < this.nx; i++) {
        const x = this.xs[i];
        const id = j * this.nx + i;
        // Skała: węzeł jest zablokowany, gdy wszystkie pola, których dotyka, to skała albo
        // obszar poza planszą (przewód może biec wzdłuż ściany skały, ale nie przez nią ani brzegiem planszy).
        if (rockSet.size > 0) {
          const cx = x % input.cell === 0 ? [x / input.cell - 1, x / input.cell] : [Math.floor(x / input.cell)];
          const cy = y % input.cell === 0 ? [y / input.cell - 1, y / input.cell] : [Math.floor(y / input.cell)];
          const solid = (a: number, b: number) =>
            a < 0 || b < 0 || a >= colsCount || b >= rowsCount || rockSet.has(`${a},${b}`);
          if (cx.every((a) => cy.every((b) => solid(a, b)))) this.hard[id] = 2;
        }
        if (this.hard[id]) continue;
        for (const o of input.obstacles) {
          if (inside(o, x, y)) {
            this.hard[id] = 1;
            break;
          }
          // Tuż przy krawędzi klocka trochę drożej: przewody nie kleją się do bramek.
          if (inside(o, x, y, 12)) this.extra[id] += NEAR;
        }
        for (const s of input.soft) if (inside(s, x, y)) this.extra[id] += s.cost;
      }
    }
    // Pin i jego korytarz (od pinu do pierwszego wolnego węzła) należą tylko do jego sygnału.
    for (const p of input.pins) {
      const j = this.row(p.y);
      if (j < 0) continue;
      const out = p.side === 'out';
      const access = this.accessCol(p);
      const lo = out ? this.colAtOrAfter(p.x) : access;
      const hi = out ? access : this.colAtOrBefore(p.x);
      for (let i = lo; i <= hi; i++) if (i >= 0 && i < this.nx) this.reservedId[j * this.nx + i] = this.idOf(p.owner);
    }
  }

  row(y: number): number {
    return this.ys.indexOf(rowKey(y));
  }

  /** Pierwsza kolumna o x ≥ podanego (siatka ma nierówne odstępy: gęściej przy pinach). */
  private colAtOrAfter(x: number) {
    let lo = 0;
    let hi = this.nx - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.xs[mid] >= x - 1e-6) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** Ostatnia kolumna o x ≤ podanego. */
  private colAtOrBefore(x: number) {
    const i = this.colAtOrAfter(x);
    return this.xs[i] <= x + 1e-6 ? i : Math.max(0, i - 1);
  }

  /** Kolumna pierwszego węzła obok pinu: co najmniej 10 jednostek od niego, na zewnątrz klocka. */
  accessCol(p: RoutePin): number {
    const out = p.side === 'out';
    const preferred = out ? this.colAtOrAfter(p.x + 10) : this.colAtOrBefore(p.x - 10);
    // Gdy ten węzeł wypada w skale albo w innym klocku (np. bramka tuż przy ścianie skały),
    // wybierana jest najbliższa wolna kolumna tuż przy pinie.
    const j = this.row(p.y);
    if (j < 0) return preferred;
    const free = (i: number) => i >= 0 && i < this.nx && !this.hard[j * this.nx + i];
    if (free(preferred)) return preferred;
    const near = out ? this.colAtOrAfter(p.x + 4) : this.colAtOrBefore(p.x - 4);
    for (let k = 0; k < 3; k++) {
      const i = out ? near + k : near - k;
      if (free(i)) return i;
    }
    return preferred;
  }

  /** Węzeł dostępu pinu i kierunek, w którym przewód z niego wychodzi (dla wejścia: dochodzi). */
  access(p: RoutePin): { node: number; dir: number } | null {
    const j = this.row(p.y);
    if (j < 0) return null;
    const out = p.side === 'out';
    return { node: j * this.nx + this.accessCol(p), dir: out ? 0 : 2 };
  }

  point(node: number): Point {
    return { x: this.xs[node % this.nx], y: this.ys[Math.floor(node / this.nx)] };
  }

  // Bufory wyszukiwania używane ponownie (bez alokacji przy każdym przewodzie).
  private cost: Float64Array = new Float64Array(0);
  private parent: Int32Array = new Int32Array(0);
  private seen: Uint32Array = new Uint32Array(0);
  private generation = 0;

  /** Zapisuje przewód (łamaną węzłów) w zajętości siatki. */
  /** Numer sygnału (nadawany przy pierwszym użyciu). */
  idOf(source: string): number {
    let id = this.ids.get(source);
    if (id === undefined) {
      id = this.ids.size;
      this.ids.set(source, id);
    }
    return id;
  }

  /** Czy węzeł należy do korytarza pinu innego sygnału. */
  reservedForOther(node: number, source: string): boolean {
    const owner = this.reservedId[node];
    return owner !== -1 && owner !== this.idOf(source);
  }

  occupy(nodes: number[], source: string) {
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k];
      const prev = nodes[k - 1];
      const next = nodes[k + 1];
      const horizontal = (m: number | undefined) => m !== undefined && Math.floor(m / this.nx) === Math.floor(n / this.nx);
      const vertical = (m: number | undefined) => m !== undefined && m % this.nx === n % this.nx;
      const id = this.idOf(source);
      if (horizontal(prev) || horizontal(next)) mark(this.occH1, this.occH2, n, id);
      if (vertical(prev) || vertical(next)) mark(this.occV1, this.occV2, n, id);
    }
  }

  /**
   * Najtańsza droga od któregoś ze startów do węzła `goal` (A*). `through`: wnętrza klocków
   * przejezdne za wysoką opłatą (drugi przebieg). Zwraca listę węzłów albo null.
   */
  search(
    starts: { node: number; dir: number }[],
    goal: number,
    goalDir: number | null,
    source: string,
    through: boolean,
  ): number[] | null {
    const n = this.nx * this.ny;
    if (this.cost.length !== n * 5) {
      this.cost = new Float64Array(n * 5);
      this.parent = new Int32Array(n * 5);
      this.seen = new Uint32Array(n * 5);
    }
    const gen = ++this.generation;
    const { cost, parent, seen } = this;
    const costOf = (st: number) => (seen[st] === gen ? cost[st] : Infinity);
    const setCost = (st: number, value: number, from: number) => {
      seen[st] = gen;
      cost[st] = value;
      parent[st] = from;
    };
    const heap = new Heap();
    const goalP = this.point(goal);
    const { xs, ys, nx } = this;
    const h = (node: number) => Math.abs(xs[node % nx] - goalP.x) + Math.abs(ys[(node - (node % nx)) / nx] - goalP.y);
    const me = this.idOf(source);
    const { occH1, occH2, occV1, occV2, reservedId } = this;
    const blockedFor = (node: number) => {
      if (this.hard[node] === 2) return true;
      if (this.hard[node] === 1 && !through) return true;
      const owner = reservedId[node];
      return owner !== -1 && owner !== me;
    };
    // Czy przez węzeł biegnie ten sygnał / jakiś inny (w danym kierunku).
    const mine = (a: Int32Array, b: Int32Array, node: number) => a[node] === me || b[node] === me;
    const foreign = (a: Int32Array, b: Int32Array, node: number) =>
      (a[node] !== -1 && a[node] !== me) || (b[node] !== -1 && b[node] !== me);
    for (const s of starts) {
      const st = s.node * 5 + s.dir;
      if (costOf(st) <= 0) continue;
      setCost(st, 0, -2);
      heap.push(st, HEURISTIC * h(s.node));
    }
    let found = -1;
    while (heap.size > 0) {
      const st = heap.pop();
      const node = Math.floor(st / 5);
      const dir = st % 5;
      const g = costOf(st);
      if (node === goal) {
        found = st;
        break;
      }
      const i = node % this.nx;
      const j = Math.floor(node / this.nx);
      for (let d = 0; d < 4; d++) {
        // Bez zawracania w miejscu.
        if (dir < 4 && (d + 2) % 4 === dir) continue;
        const ni = i + DX[d];
        const nj = j + DY[d];
        if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.ny) continue;
        const next = nj * this.nx + ni;
        if (blockedFor(next) && next !== goal) continue;
        // Długość kroku (siatka ma nierówne odstępy: gęściej przy pinach).
        let step = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + this.extra[next];
        if (this.hard[next] === 1) step += THROUGH;
        if (dir < 4 && d !== dir) step += BEND;
        const horizontal = d === 0 || d === 2;
        // Wzdłuż własnego przewodu (wspólny pień) taniej, wzdłuż cudzego: drogo (bez nakładania).
        if (horizontal) {
          if (mine(occH1, occH2, next)) step *= 0.3;
          if (foreign(occH1, occH2, next)) step += OVERLAP;
          if (foreign(occV1, occV2, next)) step += CROSS;
        } else {
          if (mine(occV1, occV2, next)) step *= 0.3;
          if (foreign(occV1, occV2, next)) step += OVERLAP;
          if (foreign(occH1, occH2, next)) step += CROSS;
        }
        // Tuż obok cudzego przewodu biegnącego w tę samą stronę (sąsiedni tor bliżej niż SIDE_GAP):
        // przewody by się zlewały, więc tylko wtedy, gdy nie ma innej drogi.
        if (horizontal) {
          if (nj > 0 && this.ys[nj] - this.ys[nj - 1] < SIDE_GAP && foreign(occH1, occH2, next - this.nx)) step += SIDE;
          if (nj < this.ny - 1 && this.ys[nj + 1] - this.ys[nj] < SIDE_GAP && foreign(occH1, occH2, next + this.nx)) step += SIDE;
        } else {
          if (ni > 0 && this.xs[ni] - this.xs[ni - 1] < SIDE_GAP && foreign(occV1, occV2, next - 1)) step += SIDE;
          if (ni < this.nx - 1 && this.xs[ni + 1] - this.xs[ni] < SIDE_GAP && foreign(occV1, occV2, next + 1)) step += SIDE;
        }
        // Dojście do celu pod złym kątem (pin wejścia przyjmuje przewód poziomo).
        if (next === goal && goalDir !== null && d !== goalDir) step += BEND;
        const ns = next * 5 + d;
        const ng = g + step;
        if (ng < costOf(ns)) {
          setCost(ns, ng, st);
          heap.push(ns, ng + HEURISTIC * h(next));
        }
      }
    }
    if (found < 0) return null;
    const nodes: number[] = [];
    for (let st = found; st >= 0; st = seen[st] === gen ? parent[st] : -1) nodes.push(Math.floor(st / 5));
    return nodes.reverse();
  }
}

/** Zapisuje sygnał `id` w węźle (dwa pierwsze miejsca; -2: jeszcze inne sygnały). */
function mark(first: Int32Array, second: Int32Array, node: number, id: number) {
  if (first[node] === -1 || first[node] === id) first[node] = id;
  else if (second[node] === -1 || second[node] === id) second[node] = id;
  else second[node] = -2;
}

/**
 * Wysokość wiersza siatki dla pinu: prawie dokładna (piny portów leżą na ułamkach), żeby
 * przewód wychodził z pinu idealnie poziomo, bez mikroskopijnego schodka.
 */
const rowKey = (y: number) => Math.round(y * 100) / 100;

/** Usuwa punkty powtórzone i leżące na prostej między sąsiadami. */
export function simplifyPath(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const n = out.length;
    if (n > 0 && Math.abs(out[n - 1].x - p.x) < 0.01 && Math.abs(out[n - 1].y - p.y) < 0.01) continue;
    if (n >= 2) {
      const a = out[n - 2];
      const b = out[n - 1];
      if ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - p.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - p.y) < 0.01)) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** Drzewo przewodów jednego źródła: węzły i to, który przewód (i jego miejsce) przez nie biegnie. */
interface Tree {
  nodes: Map<number, { wire: string; index: number; dir: number }>;
}

/**
 * Trasy wszystkich przewodów. Kolejność: najpierw źródła z większą liczbą przewodów, w nich
 * najpierw bliższe cele. Każdy przewód to pełna łamana od pinu wyjścia do pinu wejścia
 * (wspólny pień + własna gałąź).
 */
export function routeCircuit(input: RouteInput): RouteResult & { grid: RouteGrid } {
  const grid = new RouteGrid(input);
  const bySource = new Map<string, RouteWire[]>();
  for (const w of input.wires) {
    const list = bySource.get(w.source);
    if (list) list.push(w);
    else bySource.set(w.source, [w]);
  }
  // Najpierw źródła z najkrótszymi połączeniami (lokalne przewody zajmują ciasne kanały przy
  // pinach, a długie, przelotowe obchodzą je), przy równej długości: z większą liczbą przewodów.
  const span = (w: RouteWire) => Math.abs(w.to.x - w.from.x) + Math.abs(w.to.y - w.from.y);
  const shortest = (ws: RouteWire[]) => Math.min(...ws.map(span));
  const order = [...bySource.entries()].sort((a, b) => shortest(a[1]) - shortest(b[1]) || b[1].length - a[1].length);
  const paths = new Map<string, Point[]>();
  const nodeLists = new Map<string, number[]>();
  const junctions: { source: string; at: Point }[] = [];

  for (const [source, wires] of order) {
    const sorted = [...wires].sort(
      (a, b) =>
        Math.abs(a.to.x - a.from.x) + Math.abs(a.to.y - a.from.y) - (Math.abs(b.to.x - b.from.x) + Math.abs(b.to.y - b.from.y)),
    );
    const tree: Tree = { nodes: new Map() };
    for (const w of sorted) {
      const start = grid.access(w.from);
      const end = grid.access(w.to);
      if (!start || !end) {
        paths.set(w.id, [w.from, w.to]);
        continue;
      }
      const starts =
        tree.nodes.size > 0 ? [...tree.nodes.entries()].map(([node, t]) => ({ node, dir: t.dir })) : [start];
      // Do pinu wejścia przewód dochodzi poziomo, w stronę pinu.
      const goalDir = (end.dir + 2) % 4;
      // Ostatnia próba bez narzuconego kierunku startu (gdy pin stoi ciasno przy przeszkodzie).
      const anyDir = starts.map((st) => ({ ...st, dir: 4 }));
      let nodes =
        grid.search(starts, end.node, goalDir, source, false) ??
        grid.search(starts, end.node, goalDir, source, true) ??
        grid.search(anyDir, end.node, goalDir, source, true);
      if (!nodes) {
        paths.set(w.id, [w.from, w.to]);
        continue;
      }
      // Gałąź z drzewa: wspólny kawałek przewodu, z którego odchodzi, plus nowa droga.
      let prefix: number[] = [];
      const branch = tree.nodes.get(nodes[0]);
      if (branch) {
        prefix = nodeLists.get(branch.wire)!.slice(0, branch.index);
        if (branch.index > 0) {
          // Rozgałęzienie (nie w samym pinie): jedna kropka w węźle odejścia.
          const at = grid.point(nodes[0]);
          if (!junctions.some((j) => j.source === source && j.at.x === at.x && j.at.y === at.y)) {
            junctions.push({ source, at });
          }
        }
      }
      nodes = [...prefix, ...nodes];
      nodeLists.set(w.id, nodes);
      grid.occupy(nodes, source);
      nodes.forEach((node, index) => {
        if (tree.nodes.has(node)) return;
        const next = nodes[index + 1];
        const prev = nodes[index - 1];
        const a = grid.point(prev ?? node);
        const b = grid.point(next ?? node);
        const dir = next === undefined && prev === undefined ? 4 : Math.abs(a.x - b.x) > 0 ? (b.x > a.x ? 0 : 2) : b.y > a.y ? 1 : 3;
        tree.nodes.set(node, { wire: w.id, index, dir });
      });
      paths.set(w.id, simplifyPath([w.from, ...nodes.map((n) => grid.point(n)), w.to]));
    }
  }
  // Kropka tylko tam, gdzie przewody naprawdę się rozchodzą (nie w środku wspólnego odcinka bez odgałęzienia).
  return { paths, junctions, grid };
}

/**
 * Przewód w ręce: od pinu do punktu pod kursorem, po siatce z już poprowadzonymi przewodami
 * (omija klocki i obce piny, nie nakłada się na cudze przewody).
 */
export function routeLoose(grid: RouteGrid, pin: RoutePin, target: Point, source: string): Point[] {
  const start = grid.access(pin);
  if (!start) return [pin, target];
  // Najbliższy wolny węzeł przy kursorze.
  let goal = -1;
  let best = Infinity;
  for (let j = 0; j < grid.ny; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const node = j * grid.nx + i;
      if (grid.hard[node]) continue;
      if (grid.reservedForOther(node, source)) continue;
      const p = grid.point(node);
      const d = Math.abs(p.x - target.x) + Math.abs(p.y - target.y);
      if (d < best) {
        best = d;
        goal = node;
      }
    }
  }
  if (goal < 0) return [pin, target];
  const nodes = grid.search([start], goal, null, source, false) ?? grid.search([start], goal, null, source, true);
  if (!nodes) return [pin, target];
  const last = grid.point(goal);
  return simplifyPath([pin, ...nodes.map((n) => grid.point(n)), ...(best > 1 ? [{ x: target.x, y: last.y }, target] : [])]);
}

/** Trasa jednego przewodu od pinu wyjścia do pinu wejścia na siatce z już poprowadzonymi (przewód w ręce). */
export function routeBetween(grid: RouteGrid, from: RoutePin, to: RoutePin, source: string): Point[] {
  const start = grid.access(from);
  const end = grid.access(to);
  if (!start || !end) return [from, to];
  const goalDir = (end.dir + 2) % 4;
  const nodes = grid.search([start], end.node, goalDir, source, false) ?? grid.search([start], end.node, goalDir, source, true);
  if (!nodes) return [from, to];
  return simplifyPath([from, ...nodes.map((n) => grid.point(n)), to]);
}

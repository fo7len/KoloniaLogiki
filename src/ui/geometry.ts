import { MULTI_INPUT_GATES, isGate, pinCounts } from '../engine';
import type { Circuit, Component, ComponentKind, PinRef } from '../engine';
import { LOGIC_SCALE, cellKey, logicSize } from '../world';
import type { Cell, WorldLayout } from '../world';

/**
 * Geometria planszy logiki (podziemia). Plansza to siatka pól o boku `LOGIC_CELL`
 * jednostek; jedno pole świata to LOGIC_SCALE × LOGIC_SCALE pól logiki. Każdy klocek
 * zajmuje całe pola (`footprint`), a jego rysunek jest wyśrodkowany w tych polach.
 * Czysty TypeScript (bez Reacta): korzysta z tego także store.
 */

/** Bok pola logiki w jednostkach planszy. */
export const LOGIC_CELL = 100;
/** Krok przesuwania klocków (całe pole). */
export const GRID = LOGIC_CELL;
export const PIN_VISUAL_R = 6;
export const PIN_HIT_R = 20;
/** Jak blisko pinu trzeba puścić przewód, żeby "przykleił się" do niego. */
export const PIN_SNAP_R = 32;
/**
 * Port maszyny jest prawie kwadratem wyśrodkowanym w swoich 2×2 polach: piny leżą z dala
 * od krawędzi pól, więc między sąsiednimi portami zostaje miejsce na przewody.
 */
const PORT_W = 140;
const PORT_MIN_H = 100;
const PORT_MAX_H = 170;
/** Odstęp pinów portu. */
const PORT_PIN_SPACING = 22;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

/** Podstawowy rozmiar rysunku elementu (wliczając wystające końcówki pinów). */
export const COMPONENT_SIZE: Record<ComponentKind, Size> = {
  SWITCH: { w: 80, h: 40 },
  PUSH: { w: 80, h: 40 },
  LAMP: { w: 60, h: 60 },
  TIMER: { w: 80, h: 40 },
  DELAY: { w: 80, h: 40 },
  AND: { w: 80, h: 60 },
  OR: { w: 80, h: 60 },
  NOT: { w: 80, h: 60 },
  NAND: { w: 80, h: 60 },
  NOR: { w: 80, h: 60 },
  XOR: { w: 80, h: 60 },
  XNOR: { w: 80, h: 60 },
  SENSOR: { w: PORT_W, h: PORT_MIN_H },
  ACTUATOR: { w: PORT_W, h: PORT_MIN_H },
};

/** Rzeczywisty rozmiar rysunku: porty i bramki 3-4 wejściowe rosną z liczbą pinów. */
export function componentSize(component: Component): Size {
  const base = COMPONENT_SIZE[component.kind];
  const pins = pinCounts(component);
  if (component.kind === 'SENSOR' || component.kind === 'ACTUATOR') {
    const n = Math.max(pins.inputs, pins.outputs);
    return { w: base.w, h: Math.min(PORT_MAX_H, Math.max(PORT_MIN_H, Math.ceil(((n + 1) * PORT_PIN_SPACING) / 10) * 10)) };
  }
  // Bramka z 3-4 wejściami rośnie tylko trochę (70 i 80), żeby zostać w jednym polu.
  if (MULTI_INPUT_GATES.includes(component.kind) && pins.inputs > 2) {
    return { w: base.w, h: base.h + (pins.inputs - 2) * 10 };
  }
  return base;
}

/** Margines na podpisy (nazwa bramki nad rysunkiem, etykieta pod nim). */
const LABEL_MARGIN = 40;

/** Ile pól logiki (szerokość × wysokość) zajmuje klocek. Port zajmuje pola pod swoją maszyną. */
export function footprint(component: Component): Size {
  if (component.machineId) return { w: LOGIC_SCALE, h: LOGIC_SCALE };
  // Każda bramka (także z 4 wejściami) zajmuje jedno pole.
  if (isGate(component.kind)) return { w: 1, h: 1 };
  const size = componentSize(component);
  return {
    w: Math.max(1, Math.ceil((size.w + 20) / LOGIC_CELL)),
    h: Math.max(1, Math.ceil((size.h + LABEL_MARGIN) / LOGIC_CELL)),
  };
}

/** Lewy górny róg rysunku: rysunek jest wyśrodkowany w polach klocka. */
export function symbolOrigin(component: Component, at: Point = component): Point {
  const size = componentSize(component);
  const cells = footprint(component);
  return {
    x: at.x + Math.round((cells.w * LOGIC_CELL - size.w) / 2),
    y: at.y + Math.round((cells.h * LOGIC_CELL - size.h) / 2),
  };
}

/** Pole logiki, w którym leży punkt planszy. */
export function cellAt(point: Point): Cell {
  return { x: Math.floor(point.x / LOGIC_CELL), y: Math.floor(point.y / LOGIC_CELL) };
}

/** Pola zajęte przez klocek w położeniu `at`. */
export function footprintCells(component: Component, at: Point = component): Cell[] {
  const cells = footprint(component);
  const base = cellAt(at);
  const list: Cell[] = [];
  for (let dy = 0; dy < cells.h; dy++) {
    for (let dx = 0; dx < cells.w; dx++) list.push({ x: base.x + dx, y: base.y + dy });
  }
  return list;
}

/** Mapa zajętości: klucz pola logiki -> id klocka. */
export function occupancy(circuit: Circuit, ignoreId?: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of circuit.components) {
    if (c.id === ignoreId) continue;
    for (const cell of footprintCells(c)) map.set(cellKey(cell), c.id);
  }
  return map;
}

/** Rozmiar planszy w polach (podziemie świata). */
export function boardCells(world: WorldLayout): { width: number; height: number } {
  return logicSize(world);
}

/** Położenie portu maszyny: lewy górny róg pól pod maszyną. */
export function portOrigin(machine: Cell): Point {
  return { x: machine.x * LOGIC_SCALE * LOGIC_CELL, y: machine.y * LOGIC_SCALE * LOGIC_CELL };
}

/**
 * Wcięcie pinów (krótsze nóżki) w rysunku: pin wejścia stoi na x = `in`, pin wyjścia na
 * x = szerokość − `out`. Rysunek (`symbols.tsx`) rysuje nóżki z tych samych liczb.
 */
const GATE_INSET = { in: 4, out: 6 };
export const PIN_INSET: Partial<Record<ComponentKind, { in: number; out: number }>> = {
  AND: GATE_INSET,
  OR: GATE_INSET,
  NOT: GATE_INSET,
  NAND: GATE_INSET,
  NOR: GATE_INSET,
  XOR: GATE_INSET,
  XNOR: GATE_INSET,
  SWITCH: { in: 0, out: 8 },
  TIMER: { in: 0, out: 8 },
  DELAY: { in: 3, out: 3 },
  LAMP: { in: 3, out: 0 },
};

/**
 * Położenie pinu względem lewego górnego rogu rysunku. Wejścia są na lewej krawędzi,
 * wyjścia na prawej (z krótką nóżką: `PIN_INSET`), rozłożone równo na wysokości rysunku.
 */
export function pinOffset(
  component: Component,
  side: 'in' | 'out',
  pin: number,
): Point {
  const size = componentSize(component);
  const counts = pinCounts(component);
  const n = side === 'in' ? counts.inputs : counts.outputs;
  const inset = PIN_INSET[component.kind] ?? { in: 0, out: 0 };
  return { x: side === 'in' ? inset.in : size.w - inset.out, y: (size.h * (pin + 1)) / (n + 1) };
}

/** Położenie pinu na planszy. */
export function pinPosition(component: Component, side: 'in' | 'out', pin: number, spread?: SpreadMap): Point {
  const origin = symbolOrigin(component);
  const offset = pinOffset(component, side, pin);
  const p = { x: origin.x + offset.x, y: origin.y + offset.y };
  const sp = spread?.get(component.id);
  if (!sp) return p;
  // Pin rusza się razem z rysunkiem: skala wokół środka rysunku, potem przesunięcie.
  const size = componentSize(component);
  const cx = origin.x + size.w / 2;
  const cy = origin.y + size.h / 2;
  return { x: cx + (p.x - cx) * sp.s + sp.dx, y: cy + (p.y - cy) * sp.s + sp.dy };
}

/**
 * Wizualne odsunięcie klocka od sąsiadów (pole klocka się nie zmienia): przesunięcie
 * `dx`, `dy` i skala `s` wokół środka rysunku.
 */
export interface Spread {
  dx: number;
  dy: number;
  s: number;
}
export type SpreadMap = ReadonlyMap<string, Spread>;

/** O ile klocek odsuwa się od sąsiada z jednej strony (pole ma 100 jednostek). */
export const SPREAD_SHIFT = 8;
/** Skala klocka ściśniętego między dwoma sąsiadami z przeciwnych stron. */
export const SPREAD_SCALE = 0.85;

/** Czy klocek się rozsuwa: jednopolowe bramki, przełączniki, timery, zegary i lampki (bez portów). */
function spreads(c: Component): boolean {
  if (c.machineId) return false;
  const f = footprint(c);
  return f.w === 1 && f.h === 1;
}

/**
 * Rozsunięcie sąsiednich klocków, żeby było je lepiej widać. Na każdej osi osobno:
 * sąsiad z jednej strony odpycha klocek, sąsiedzi z obu stron zmniejszają go.
 * Dla bramki (i innych jednopolowych klocków) sąsiadem jest każdy klocek na sąsiednim polu
 * (także port). Blok maszyny rozsuwa się tak samo, ale tylko od innych
 * bloków maszyn w sąsiednich polach świata. `still` to klocek, który się nie rusza (przeciągany), ale nadal odpycha innych.
 */
export function spreadLayout(circuit: Circuit, still?: string): Map<string, Spread> {
  const taken = occupancy(circuit);
  // Bloki maszyn w polach świata (pole świata = LOGIC_SCALE × LOGIC_SCALE pól logiki).
  const ports = new Map<string, string>();
  for (const c of circuit.components) {
    if (!c.machineId) continue;
    const cell = cellAt(c);
    ports.set(cellKey({ x: Math.floor(cell.x / LOGIC_SCALE), y: Math.floor(cell.y / LOGIC_SCALE) }), c.id);
  }
  const out = new Map<string, Spread>();
  const axis = (before: boolean, after: boolean) =>
    before && after ? { shift: 0, squeeze: true } : { shift: before ? SPREAD_SHIFT : after ? -SPREAD_SHIFT : 0, squeeze: false };
  for (const c of circuit.components) {
    if (c.id === still) continue;
    const cell = cellAt(c);
    let has: (dx: number, dy: number) => boolean;
    if (c.machineId) {
      // Blok maszyny reaguje tylko na bloki maszyn w sąsiednich polach świata.
      const sx = Math.floor(cell.x / LOGIC_SCALE);
      const sy = Math.floor(cell.y / LOGIC_SCALE);
      has = (dx, dy) => ports.has(cellKey({ x: sx + dx, y: sy + dy }));
    } else if (spreads(c)) {
      // Bramka i inne jednopolowe klocki reagują na każdy klocek na sąsiednim polu.
      has = (dx, dy) => {
        const id = taken.get(cellKey({ x: cell.x + dx, y: cell.y + dy }));
        return id !== undefined && id !== c.id;
      };
    } else continue;
    const h = axis(has(-1, 0), has(1, 0));
    const v = axis(has(0, -1), has(0, 1));
    const s = h.squeeze || v.squeeze ? SPREAD_SCALE : 1;
    if (h.shift !== 0 || v.shift !== 0 || s !== 1) out.set(c.id, { dx: h.shift, dy: v.shift, s });
  }
  return out;
}

/** Łamana jako ścieżka SVG z lekko zaokrąglonymi rogami. */
export function polylinePath(points: Point[]): string {
  if (points.length < 2) return '';
  const r = 10;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const a = points[i - 1];
    const b = points[i + 1];
    const ra = Math.min(r, Math.hypot(p.x - a.x, p.y - a.y) / 2);
    const rb = Math.min(r, Math.hypot(b.x - p.x, b.y - p.y) / 2);
    // Kierunek odcinka to jego główna oś: prawie poziomy odcinek (np. pin na ułamku jednostki)
    // nie może dać ukośnego zaokrąglenia.
    const axis = (dx: number, dy: number) => (Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);
    const [ux, uy] = axis(p.x - a.x, p.y - a.y);
    const [vx, vy] = axis(b.x - p.x, b.y - p.y);
    d += ` L ${p.x - ux * ra} ${p.y - uy * ra} Q ${p.x} ${p.y} ${p.x + vx * rb} ${p.y + vy * rb}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

/** Najbliższy pin danej strony (wejście albo wyjście) w promieniu `maxDist`. */
export function findNearestPin(
  circuit: Circuit,
  point: Point,
  maxDist: number,
  side: 'in' | 'out',
  spread?: SpreadMap,
): PinRef | null {
  let best: PinRef | null = null;
  let bestDistance = maxDist;
  for (const component of circuit.components) {
    const n = side === 'in' ? pinCounts(component).inputs : pinCounts(component).outputs;
    for (let pin = 0; pin < n; pin++) {
      const p = pinPosition(component, side, pin, spread);
      const distance = Math.hypot(p.x - point.x, p.y - point.y);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { componentId: component.id, pin };
      }
    }
  }
  return best;
}

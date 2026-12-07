import { cellKey } from './machines';
import type { Cell, Machine, WorldLayout } from './types';

/**
 * Podziemie: warstwa logiki pod światem, na siatce dwa razy gęstszej
 * (jedno pole świata = LOGIC_SCALE × LOGIC_SCALE pól logiki). Skały blokują
 * klocki i przewody.
 */
export const LOGIC_SCALE = 2;

export function logicSize(layout: Pick<WorldLayout, 'width' | 'height'>): { width: number; height: number } {
  return { width: layout.width * LOGIC_SCALE, height: layout.height * LOGIC_SCALE };
}

export function inLogicBounds(layout: Pick<WorldLayout, 'width' | 'height'>, cell: Cell): boolean {
  const { width, height } = logicSize(layout);
  return cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height;
}

export function isRock(layout: WorldLayout, cell: Cell): boolean {
  return (layout.rock ?? []).includes(cellKey(cell));
}

/** Stawia albo zdejmuje skałę na polu logiki (bez sprawdzania klocków: to robi wywołujący). */
export function setRock(layout: WorldLayout, cell: Cell, rock: boolean): WorldLayout {
  if (!inLogicBounds(layout, cell)) return layout;
  const key = cellKey(cell);
  const current = layout.rock ?? [];
  const has = current.includes(key);
  if (has === rock) return layout;
  return { ...layout, rock: rock ? [...current, key] : current.filter((k) => k !== key) };
}

/** Pola logiki pod maszyną (port maszyny zajmuje je wszystkie). */
export function cellsUnder(machine: Cell): Cell[] {
  const cells: Cell[] = [];
  for (let dy = 0; dy < LOGIC_SCALE; dy++) {
    for (let dx = 0; dx < LOGIC_SCALE; dx++) {
      cells.push({ x: machine.x * LOGIC_SCALE + dx, y: machine.y * LOGIC_SCALE + dy });
    }
  }
  return cells;
}

/** Pole świata nad polem logiki. */
export function surfaceCell(cell: Cell): Cell {
  return { x: Math.floor(cell.x / LOGIC_SCALE), y: Math.floor(cell.y / LOGIC_SCALE) };
}

/** Maszyna stojąca nad danym polem logiki. */
export function machineAbove(layout: WorldLayout, cell: Cell): Machine | undefined {
  const s = surfaceCell(cell);
  return layout.machines.find((m) => m.x === s.x && m.y === s.y);
}

/**
 * Obszary podziemia: pola bez skał połączone bokami mają ten sam numer.
 * Przewód da się poprowadzić tylko w obrębie jednego obszaru. Skała ma numer -1.
 */
export function logicRegions(layout: WorldLayout): { width: number; height: number; region: Int32Array } {
  const { width, height } = logicSize(layout);
  const region = new Int32Array(width * height).fill(-2);
  for (const key of layout.rock ?? []) {
    const [x, y] = key.split(',').map(Number);
    if (x >= 0 && y >= 0 && x < width && y < height) region[y * width + x] = -1;
  }
  let next = 0;
  const stack: number[] = [];
  for (let start = 0; start < region.length; start++) {
    if (region[start] !== -2) continue;
    region[start] = next;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        y > 0 ? i - width : -1,
        y < height - 1 ? i + width : -1,
      ];
      for (const n of neighbours) {
        if (n >= 0 && region[n] === -2) {
          region[n] = next;
          stack.push(n);
        }
      }
    }
    next++;
  }
  return { width, height, region };
}

/** Numer obszaru pola (albo -1 dla skały i pola poza planszą). */
export function regionOf(regions: ReturnType<typeof logicRegions>, cell: Cell): number {
  if (cell.x < 0 || cell.y < 0 || cell.x >= regions.width || cell.y >= regions.height) return -1;
  return regions.region[cell.y * regions.width + cell.x];
}

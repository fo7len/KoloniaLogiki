import type { Cell, Dir, MachineConfig, MachineKind } from './types';

export type MachineRole = 'actuator' | 'sensor' | 'none';

export interface MachineDef {
  /** actuator: przyjmuje sygnał z logiki; sensor: wysyła sygnał do logiki. */
  readonly role: MachineRole;
  /** Czy obudowa maszyny zajmuje pole (pojemnik nie może na nie wjechać). */
  readonly solid: boolean;
  /** Liczba sygnałów (wejść maszyny wykonawczej albo wyjść czujnika). */
  readonly pins: number;
}

/** Nowa maszyna = nowy wpis tutaj + zachowanie w `step.ts` + rysunek w UI. */
export const MACHINE_DEFS: Record<MachineKind, MachineDef> = {
  PISTON: { role: 'actuator', solid: true, pins: 1 },
  ARM: { role: 'actuator', solid: true, pins: 1 },
  CONVEYOR: { role: 'actuator', solid: false, pins: 1 },
  DISPENSER: { role: 'actuator', solid: true, pins: 1 },
  STORAGE: { role: 'none', solid: false, pins: 0 },
  // Skaner stoi obok taśmy i czyta pole przed sobą: obecność pojemnika i bity jego liczby.
  SCANNER: { role: 'sensor', solid: true, pins: 1 + 4 },
  // Stempel stoi obok taśmy i nadaje pojemnikowi na polu przed sobą liczbę z wejść 1, 2, 4, 8.
  STAMPER: { role: 'actuator', solid: true, pins: 4 },
  // Sumator łączy pojemniki A (z lewej) i B (z prawej) w jeden przed sobą. Wejście: 0 dodaje, 1 odejmuje.
  ADDER: { role: 'actuator', solid: true, pins: 1 },
  // Radar liczy pojemniki na 8 polach wokół siebie (0-8) i podaje wynik w bitach 1, 2, 4, 8.
  RADAR: { role: 'sensor', solid: true, pins: 4 },
};

/**
 * Maszyny podłogowe: można na nich coś postawić (pojemnik). Tłok ich nie przesuwa, tylko to,
 * co na nich stoi. Wszystkie inne maszyny tłok pcha jak bloki.
 */
export function isFloor(kind: MachineKind): boolean {
  return kind === 'CONVEYOR' || kind === 'STORAGE';
}

/** Czy kierunek maszyny ma znaczenie (tylko takie da się obracać). */
export function isDirectional(kind: MachineKind): boolean {
  return kind !== 'STORAGE';
}

/** Liczba bitów na pojemniku: pojemnik niesie liczbę od 0 do 15. */
export const CRATE_BITS = 4;

/** Wszystkie liczby, jakie może nieść pojemnik (0-15). */
export const CRATE_VALUES: readonly number[] = Array.from({ length: 1 << CRATE_BITS }, (_, v) => v);

/** Liczby, spośród których dok losuje pojemnik (wybrane w doku, a bez wyboru wszystkie). */
export function dockChoices(config?: MachineConfig): readonly number[] {
  const picked = (config?.pick ?? []).filter((v) => CRATE_VALUES.includes(v));
  return picked.length > 0 ? [...new Set(picked)].sort((a, b) => a - b) : CRATE_VALUES;
}

/**
 * Losowanie (mulberry32): z bieżącego stanu liczba z przedziału [0, 1) i następny stan.
 * Ten sam stan daje zawsze ten sam wynik, więc krok świata zostaje powtarzalny.
 */
export function nextRandom(state: number): { value: number; state: number } {
  const next = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(next ^ (next >>> 15), 1 | next);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return { value: ((r ^ (r >>> 14)) >>> 0) / 4294967296, state: next };
}

const DELTA: Record<Dir, Cell> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

const CLOCKWISE: Record<Dir, Dir> = { N: 'E', E: 'S', S: 'W', W: 'N' };
const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

export function offset(cell: Cell, dir: Dir, steps = 1): Cell {
  return { x: cell.x + DELTA[dir].x * steps, y: cell.y + DELTA[dir].y * steps };
}

export function rotateClockwise(dir: Dir): Dir {
  return CLOCKWISE[dir];
}

export function opposite(dir: Dir): Dir {
  return OPPOSITE[dir];
}

/** Kąt obrotu rysunku (rysunki maszyn są zwrócone na wschód). */
export function dirAngle(dir: Dir): number {
  return { E: 0, S: 90, W: 180, N: 270 }[dir];
}

/**
 * Pola liczone przez radar: kwadrat 3×3, w którym radar stoi na środku tylnej krawędzi.
 * Dwa pola po bokach radaru i sześć w dwóch rzędach przed nim (także poza planszą).
 */
export function radarCells(m: Cell & { dir: Dir }): Cell[] {
  const side = rotateClockwise(m.dir);
  const cells: Cell[] = [];
  for (let ahead = 0; ahead <= 2; ahead++) {
    for (const across of [-1, 0, 1]) {
      if (ahead === 0 && across === 0) continue;
      cells.push(offset(offset(m, m.dir, ahead), side, across));
    }
  }
  return cells;
}

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`;
}

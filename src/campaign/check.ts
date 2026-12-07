import { settle } from '../engine';
import type { Inputs } from '../engine';
import { logicInputs } from '../game/runtime';
import type { DelayState, Project } from '../game/runtime';
import type { WorldState } from '../world';

/**
 * Sprawdzanie zadania poziomu w trakcie biegu. Czysty TypeScript, bez Reacta.
 *
 * Dwa rodzaje zadań:
 * - `logic`: tabela przypadków. Dla każdego ustawienia wejść (przełączniki autora, odczyty czujników)
 *   układ musi dać podane sygnały na portach maszyn.
 * - `deliver`: pojemniki trafiają do magazynów. Każdy magazyn ma listę dozwolonych liczb
 *   i liczbę pojemników do zebrania.
 */

/** Wiersz tabeli: ustawione wejścia i oczekiwane sygnały (klucze wejść portów, `inKey`). */
export interface Case {
  set: Inputs;
  want: Record<string, boolean>;
  /** Opis ustawienia w komunikacie o błędzie: nazwa wejścia (albo klucz tłumaczenia) i wartość. */
  show: { label: string; value: number }[];
}

export type Goal =
  | { type: 'logic'; cases: Case[] }
  | {
      type: 'deliver';
      /** Dozwolone liczby dla kolejnych magazynów (w kolejności w świecie); null: każda. */
      allow: (readonly number[] | null)[];
      /** Ile pojemników ma trafić do kolejnych magazynów. */
      need: number[];
      /** Odmowa magazynu nie przerywa zadania (domyślnie przerywa). */
      refusalsOk?: boolean;
      /** Zmiana przełącznika albo wciśnięcie przycisku zeruje licznik (dok ma działać sam). */
      handsOff?: boolean;
    };

export type Verdict =
  | { ok: true }
  | { ok: false; reason: 'logic'; show: Case['show'] }
  | { ok: false; reason: 'storage' | 'refused'; value: number };

/** Postęp zadania w biegu. */
export interface Check {
  /** Ile pojemników trafiło do kolejnych magazynów. */
  counts: number[];
  /** Wynik (null: zadanie trwa). */
  result: Verdict | null;
}

export function startCheck(goal: Goal): Check {
  return { counts: goal.type === 'deliver' ? goal.need.map(() => 0) : [], result: null };
}

/** Id magazynów świata w kolejności (do numerowania magazynów w zadaniu). */
function storages(project: Project): string[] {
  return project.world.machines.filter((m) => m.kind === 'STORAGE').map((m) => m.id);
}

/**
 * Sprawdza tabelę przypadków: dla każdego wiersza logika jest liczona od nowa z ustawionymi
 * wejściami (pozostałe wejścia jak w bieżącym biegu). Zwraca pierwszy wiersz, który się nie zgadza.
 */
export function checkLogic(project: Project, world: WorldState, switches: Inputs, cases: Case[], delays?: DelayState): Verdict {
  const base = logicInputs(project, world, switches, delays);
  for (const row of cases) {
    const { values } = settle(project.circuit, { ...base, ...row.set });
    const wrong = Object.entries(row.want).some(([key, want]) => (values[key] === true) !== want);
    if (wrong) return { ok: false, reason: 'logic', show: row.show };
  }
  return { ok: true };
}

/**
 * Jeden krok sprawdzania po kroku świata. Wynik `deliver` zostaje do końca biegu (zły pojemnik już
 * dojechał); wynik `logic` jest liczony w każdym kroku od nowa, więc poprawiony układ zalicza zadanie.
 */
export function checkStep(
  goal: Goal,
  project: Project,
  world: WorldState,
  switches: Inputs,
  check: Check,
  delays?: DelayState,
): Check {
  if (goal.type === 'logic') return { ...check, result: checkLogic(project, world, switches, goal.cases, delays) };
  if (check.result) return check;
  const ids = storages(project);
  const counts = [...check.counts];
  for (const e of world.events ?? []) {
    const i = e.machine ? ids.indexOf(e.machine) : -1;
    if (e.kind === 'refusedOrder' && !goal.refusalsOk) return { counts, result: { ok: false, reason: 'refused', value: e.value } };
    if (e.kind !== 'delivered' || i < 0) continue;
    const allowed = goal.allow[i];
    if (allowed && !allowed.includes(e.value)) return { counts, result: { ok: false, reason: 'storage', value: e.value } };
    counts[i] = (counts[i] ?? 0) + 1;
  }
  const done = goal.need.every((n, i) => (counts[i] ?? 0) >= n);
  return { counts, result: done ? { ok: true } : null };
}

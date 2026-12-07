import { COMPONENT_DEFS, createCircuit, type Inputs } from '../engine';
import type { Project } from '../game/runtime';
import { MACHINE_DEFS, createWorld } from '../world';
import type { LevelDef } from '../campaign/levels';
import { useSandbox } from './sandboxStore';

/**
 * Autozapis w przeglądarce: ostatni stan sandboxa (układ logiki, świat i przełączniki)
 * wraca po odświeżeniu strony. Każdy poziom kampanii ma osobny zapis pracy użytkownika.
 */
const STORAGE_KEY = 'logic-colony.sandbox';
const LEVEL_PREFIX = 'logic-colony.level.';
const SAVE_DELAY_MS = 500;

interface Saved {
  project: Project;
  inputs: Inputs;
}

function isSaved(data: unknown): data is Saved {
  const d = data as Saved | null;
  return (
    !!d &&
    Array.isArray(d.project?.circuit?.components) &&
    Array.isArray(d.project?.circuit?.wires) &&
    Array.isArray(d.project?.world?.machines) &&
    Array.isArray(d.project?.world?.crates) &&
    Array.isArray(d.project?.world?.walls) &&
    // Tylko części, które ta wersja zna.
    d.project.circuit.components.every((c) => c.kind in COMPONENT_DEFS) &&
    d.project.world.machines.every((m) => m.kind in MACHINE_DEFS)
  );
}

/** Klucz zapisu: sandbox albo dany poziom. */
const keyFor = (level: LevelDef | null) => (level ? LEVEL_PREFIX + level.id : STORAGE_KEY);

/** Odczytuje ostatni zapis sandboxa (albo poziomu); przy braku albo uszkodzonym zapisie zwraca null. */
export function loadSaved(level: LevelDef | null = null): Saved | null {
  try {
    const raw = localStorage.getItem(keyFor(level));
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    return isSaved(data) ? data : null;
  } catch {
    return null;
  }
}

/** Wczytuje ostatni zapis i od tej pory zapisuje każdą zmianę (z krótkim opóźnieniem). */
export function startAutosave(): () => void {
  const saved = loadSaved();
  if (saved) useSandbox.getState().loadProject(saved.project, saved.inputs);

  let timer: number | undefined;
  let pendingKey: string | null = null;
  const write = () => {
    if (pendingKey === null) return;
    const { circuit, world, inputs } = useSandbox.getState();
    const data: Saved = { project: { circuit, world }, inputs };
    try {
      localStorage.setItem(pendingKey, JSON.stringify(data));
    } catch {
      // Zapis może być zablokowany (tryb prywatny, brak miejsca); gra działa dalej bez niego.
    }
    pendingKey = null;
  };
  const unsubscribe = useSandbox.subscribe((s, prev) => {
    // Przejście między sandboxem a poziomem: najpierw zapis czekającej zmiany tam, skąd użytkownik wychodzi
    // (`openProject` zmienia poziom, zanim wczyta nowy projekt).
    if (s.level !== prev.level) {
      window.clearTimeout(timer);
      write();
      return;
    }
    if (s.circuit === prev.circuit && s.world === prev.world && s.inputs === prev.inputs) return;
    window.clearTimeout(timer);
    pendingKey = keyFor(s.level);
    timer = window.setTimeout(write, SAVE_DELAY_MS);
  });
  return () => {
    window.clearTimeout(timer);
    unsubscribe();
  };
}

/** Otwiera sandbox z ostatnim zapisem (bez zapisu: pusty). */
export function openSandbox(): void {
  const saved = loadSaved();
  useSandbox
    .getState()
    .openProject(saved?.project ?? { circuit: createCircuit(), world: createWorld() }, saved?.inputs ?? {}, null);
}

/** Otwiera poziom kampanii z zapisaną pracą użytkownika (`fresh`: zawsze od startu poziomu). */
export function openLevel(level: LevelDef, fresh = false): void {
  const saved = fresh ? null : loadSaved(level);
  // Zapis poziomu musi mieć ten sam świat co poziom (autor mógł go zmienić).
  const usable = saved && JSON.stringify(saved.project.world) === JSON.stringify(level.project.world);
  useSandbox.getState().openProject(usable ? saved.project : level.project, usable ? saved.inputs : {}, level);
}

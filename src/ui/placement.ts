import { MAX_GATE_INPUTS, MULTI_INPUT_GATES, isGate, pinCounts } from '../engine';
import type { Component, ComponentKind } from '../engine';
import { placeError } from '../game/underground';
import type { PlaceError } from '../game/underground';
import { useSandbox } from '../store/sandboxStore';
import type { PlacingItem } from '../store/sandboxStore';
import { LOGIC_CELL, cellAt, footprint } from './geometry';
import type { Point } from './geometry';

/** Próbny klocek (do sprawdzania miejsca i rysowania ducha) w lewym górnym rogu `at`. */
export function probeOf(item: PlacingItem, at: Point): Component {
  return { id: '__placing', kind: item.kind, x: at.x, y: at.y };
}

/** Lewy górny róg pól klocka tak, żeby jego pola były wyśrodkowane na punkcie (x, y). */
export function cornerFor(item: PlacingItem, p: Point): Point {
  const cells = footprint(probeOf(item, { x: 0, y: 0 }));
  const c = cellAt({
    x: p.x - ((cells.w - 1) * LOGIC_CELL) / 2,
    y: p.y - ((cells.h - 1) * LOGIC_CELL) / 2,
  });
  return { x: c.x * LOGIC_CELL, y: c.y * LOGIC_CELL };
}

/** Co przeszkadza klockowi dokładnie w tym miejscu (null: zmieści się). */
export function placeErrorAt(item: PlacingItem, at: Point): PlaceError | null {
  const s = useSandbox.getState();
  return placeError(s.circuit, s.world, probeOf(item, at), at);
}

/** Stawia klocek w lewym górnym rogu `at` (store i tak dociąga go do wolnego pola). */
export function addAt(item: PlacingItem, at: Point): string {
  return useSandbox.getState().addComponent(item.kind, at.x, at.y);
}

/**
 * Bramka położona na bramce: ta sama AND/OR dostaje kolejne wejście (do 4),
 * inna bramka zamienia rodzaj (przewody zostają na pasujących pinach).
 * Zwraca true, gdy tak to obsłużono.
 */
export function dropOnGate(item: PlacingItem, target: { id: string; kind: ComponentKind } | undefined): boolean {
  if (!target || !isGate(item.kind) || !isGate(target.kind)) return false;
  const s = useSandbox.getState();
  const current = s.circuit.components.find((c) => c.id === target.id);
  if (!current) return false;
  if (item.kind === target.kind) {
    if (MULTI_INPUT_GATES.includes(item.kind) && pinCounts(current).inputs < MAX_GATE_INPUTS) {
      s.setGateInputs(target.id, pinCounts(current).inputs + 1);
    }
    s.select({ type: 'component', id: target.id });
    return true;
  }
  s.swapGate(target.id, item.kind);
  return true;
}

/**
 * Położenie klocka z ręki w punkcie planszy: na bramce zamienia ją albo dodaje wejście,
 * na wolnym polu stawia klocek, a na zajętym pokazuje znak i nic nie stawia.
 */
export function placeFromHand(item: PlacingItem, p: Point, under: Component | undefined): boolean {
  if (dropOnGate(item, under)) return true;
  const at = cornerFor(item, p);
  const error = placeErrorAt(item, at);
  if (error) {
    useSandbox.getState().showNotice(error, { layer: 'underground', x: at.x, y: at.y });
    return false;
  }
  return addAt(item, at) !== '';
}

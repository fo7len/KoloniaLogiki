import { useRef } from 'react';
import { useApp } from '../store/appStore';
import { useSandbox } from '../store/sandboxStore';
import type { Layer } from '../store/sandboxStore';
import { useCamera } from './camera';
import type { Camera } from './camera';

/**
 * Piętro zakryte drugim (tryb warstw): nie widać go, więc nie musi się przerysowywać przy każdym
 * kroku przebiegu ani przy przesuwaniu kamery. Zastyga w chwili zmiany piętra (w czasie przejścia
 * pokazuje ostatni obraz), a odkryte przerysowuje się raz, z bieżącym stanem.
 */
export function layerHidden(layer: Layer): boolean {
  return useApp.getState().viewMode === 'layers' && useSandbox.getState().layer !== layer;
}

/**
 * Licznik odkryć każdego piętra: rośnie, gdy piętro z zakrytego staje się widoczne. Liczony przy
 * każdej zmianie stanu, zanim przeliczą się widoki (subskrypcja założona przed nimi).
 */
const epoch: Record<Layer, number> = { surface: 0, underground: 0 };
const wasHidden: Record<Layer, boolean> = { surface: false, underground: false };
const recount = () => {
  for (const l of ['surface', 'underground'] as const) {
    const hidden = layerHidden(l);
    if (wasHidden[l] && !hidden) epoch[l]++;
    wasHidden[l] = hidden;
  }
};
recount();
useSandbox.subscribe(recount);
useApp.subscribe(recount);

/** Przerysowanie piętra `layer` w chwili jego odkrycia. */
function useReveal(layer: Layer) {
  useSandbox(() => epoch[layer]);
  useApp(() => epoch[layer]);
}

type SandboxState = ReturnType<typeof useSandbox.getState>;

/**
 * Jak `useSandbox(selector)` dla widoku piętra `layer`: na zakrytym
 * piętrze zwraca ostatnią wartość, więc zmiany stanu go nie przerysowują.
 */
export function useLayerState<T>(layer: Layer, selector: (s: SandboxState) => T): T {
  useReveal(layer);
  const last = useRef<{ v: T } | null>(null);
  return useSandbox((s) => {
    if (last.current && layerHidden(layer)) return last.current.v;
    const v = selector(s);
    last.current = { v };
    return v;
  });
}

/** Wspólna kamera; na zakrytym piętrze ostatni kadr. */
export function useLayerCamera(layer: Layer): Camera {
  useReveal(layer);
  const last = useRef<Camera | null>(null);
  return useCamera((s) => {
    if (last.current && layerHidden(layer)) return last.current;
    last.current = s.camera;
    return s.camera;
  });
}

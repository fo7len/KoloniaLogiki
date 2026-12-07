import { useEffect, useRef, useState } from 'react';

/** Jak długo trwa rozciągnięcie przeciąganego bloku po przeskoku na nowe pole (ms). */
const STRETCH_MS = 140;

/**
 * Subtelna „galaretka” przeciąganego bloku: po przeskoku na nowe pole klasa ` stretch-x`
 * albo ` stretch-y` na chwilę rozciąga go w kierunku ruchu, a CSS płynnie go z tego zwalnia.
 */
export function useStretch(): [string, (axis: 'x' | 'y') => void] {
  const [axis, setAxis] = useState<'x' | 'y' | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const stretch = (next: 'x' | 'y') => {
    setAxis(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAxis(null), STRETCH_MS);
  };
  return [axis ? ` stretch-${axis}` : '', stretch];
}

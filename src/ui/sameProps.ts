/**
 * Porównanie właściwości rysunków (do `memo`): wartości proste wprost, a tablice i zwykłe obiekty
 * po zawartości (jeden poziom głębiej też po zawartości). Rysunki dostają co krok nowe tablice
 * sygnałów i nazw pinów o tej samej treści: bez tego każdy krok przerysowywałby cały świat.
 */
export function sameProps<P extends object>(a: Readonly<P>, b: Readonly<P>): boolean {
  const ka = Object.keys(a) as (keyof P)[];
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => sameValue(a[k], b[k], 2));
}

function sameValue(x: unknown, y: unknown, depth: number): boolean {
  if (Object.is(x, y)) return true;
  if (depth === 0 || typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
  if (Array.isArray(x) || Array.isArray(y)) {
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
    return x.every((v, i) => sameValue(v, y[i], depth - 1));
  }
  // Tylko zwykłe obiekty (np. { w, h }); elementy Reacta i inne są porównywane wprost.
  if (Object.getPrototypeOf(x) !== Object.prototype || Object.getPrototypeOf(y) !== Object.prototype) return false;
  const kx = Object.keys(x);
  if (kx.length !== Object.keys(y).length) return false;
  return kx.every((k) => sameValue((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], depth - 1));
}

import type { TFunction } from 'i18next';
import { CRATE_BITS } from '../world';
import type { MachineKind } from '../world';

/** Opis pojemnika dla czytnika ekranu, np. "pojemnik: 5". */
export function describeCrate(value: number, t: TFunction): string {
  return `${t('world.crate')}: ${value}`;
}

/**
 * Podpisy pinów portu maszyny, gdy ma ich więcej niż jeden: skaner (obecność pojemnika i bity
 * 1, 2, 4, 8), stempel i radar (bity 1, 2, 4, 8).
 */
export function portPinNames(kind: MachineKind, t: TFunction): string[] | null {
  const bits = Array.from({ length: CRATE_BITS }, (_, b) => String(1 << b));
  if (kind === 'SCANNER') return [t('crate.present'), ...bits];
  if (kind === 'STAMPER' || kind === 'RADAR') return bits;
  return null;
}

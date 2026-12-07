/**
 * Typy silnika logiki. Ten moduł (cały katalog `engine`) nie zależy od Reacta
 * ani od przeglądarki, więc można go testować osobno.
 */

export type GateKind = 'AND' | 'OR' | 'NOT' | 'NAND' | 'NOR' | 'XOR' | 'XNOR';
/**
 * SENSOR i ACTUATOR to porty maszyn ze świata: czujnik działa w logice jak przełącznik
 * (daje sygnał), a maszyna wykonawcza jak lampka (przyjmuje sygnał).
 *
 * TIMER to w interfejsie „Zegar”, DELAY to „Timer” opóźniający sygnał.
 * PUSH to przycisk w podziemiu: kliknięcie daje 1 przez kilka kroków świata (do testowania).
 */
export type ComponentKind = 'SWITCH' | 'PUSH' | 'LAMP' | 'TIMER' | 'DELAY' | 'SENSOR' | 'ACTUATOR' | GateKind;

/** Zegar: 1 przez `on` kroków świata, potem 0 przez `off` kroków, i tak w kółko. */
export interface TimerConfig {
  on: number;
  off: number;
}

export interface Component {
  id: string;
  kind: ComponentKind;
  /** Położenie na planszy (używane przez interfejs, nie wpływa na symulację). */
  x: number;
  y: number;
  /** Dla portów: id maszyny w świecie, z którą port jest powiązany. */
  machineId?: string;
  /** Dla portów: liczba pinów, jeśli maszyna ma ich więcej niż jeden (np. skaner). */
  pins?: { inputs: number; outputs: number };
  /** Dla zegarów: długość fazy włączonej i wyłączonej (w krokach świata). */
  timer?: TimerConfig;
  /** Dla opóźniacza: o ile kroków świata opóźnia sygnał (1-20). */
  delay?: number;
  /** Dla przycisku: ile kroków świata trwa wciśnięcie (1-8). */
  hold?: number;
  /** Dla bramek AND i OR: liczba wejść (2-4, domyślnie 2). */
  inputs?: number;
  /** Nazwa nadana przez autora poziomu (np. START); zastępuje literę albo numer na planszy. */
  name?: string;
}

/** Odwołanie do pinu: numer wejścia (dla końca przewodu) lub wyjścia (dla początku). */
export interface PinRef {
  componentId: string;
  pin: number;
}

/** Przewód zawsze biegnie od wyjścia (`from`) do wejścia (`to`). */
export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
}

export interface Circuit {
  components: Component[];
  wires: Wire[];
  /** Licznik do nadawania identyfikatorów (c1, c2, w3...). Nigdy nie maleje. */
  nextId: number;
}

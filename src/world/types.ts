/**
 * Typy silnika świata: płaska siatka widziana z góry, na której stoją maszyny
 * i leżą pojemniki. Tak jak `engine`, ten katalog nie zależy od Reacta ani przeglądarki.
 */

export type Dir = 'N' | 'E' | 'S' | 'W';

export type MachineKind = 'PISTON' | 'ARM' | 'CONVEYOR' | 'DISPENSER' | 'STORAGE' | 'SCANNER' | 'STAMPER' | 'ADDER' | 'RADAR';

export interface Cell {
  x: number;
  y: number;
}

/** Ustawienia maszyny (tylko dla maszyn, które je mają). */
export interface MachineConfig {
  /** Dok: liczby pojemników, spośród których losuje (co najmniej jeden; brak pola: wszystkie). */
  pick?: number[];
  /** Magazyn: jedyna przyjmowana liczba (brak pola: każdy). */
  accept?: number;
}

export interface Machine extends Cell {
  id: string;
  kind: MachineKind;
  /** Kierunek, w który maszyna jest zwrócona (tłok pcha, taśma wiezie, skaner patrzy). */
  dir: Dir;
  config?: MachineConfig;
}

/** Pojemnik. `value` to liczba, którą niesie (0-15). */
export interface Crate extends Cell {
  id: string;
  value: number;
  /** Numer pojemnika w biegu (#1, #2...), stały od startu albo od wydania z doku. */
  no?: number;
}

/** Co się stało z pojemnikiem (do animacji): trafił do magazynu albo magazyn go nie przyjął. */
export type CrateEventKind = 'delivered' | 'refusedOrder';

export interface CrateEvent extends Cell {
  /** Numer pojemnika. */
  no: number;
  kind: CrateEventKind;
  /** Liczba na pojemniku. */
  value: number;
  /** Maszyna, która to zrobiła (magazyn). */
  machine?: string;
}

/** To, co buduje użytkownik. Wchodzi do historii cofania, tak jak układ logiczny. */
export interface WorldLayout {
  width: number;
  height: number;
  /** Pola ze ścianą jako klucze "x,y". */
  walls: string[];
  machines: Machine[];
  /** Pojemniki ustawione na starcie. */
  crates: Crate[];
  /**
   * Skały w podziemiu (warstwie logiki) jako klucze "x,y" pól logiki. Siatka podziemia jest
   * dwa razy gęstsza: jedno pole świata to 2×2 pola logiki.
   */
  rock: string[];
  /** Licznik do nadawania identyfikatorów (m1, k2...). Nigdy nie maleje. */
  nextId: number;
}

/** Przebieg: to, co zmienia się w czasie, gdy świat działa. Reset odtwarza go z układu. */
export interface WorldState {
  crates: Crate[];
  /**
   * Stan maszyn wykonawczych: tłok wysunięty, taśma jedzie, ramię przeniosło pojemnik,
   * stempel odbił liczbę, sumator odejmuje.
   */
  active: Record<string, boolean>;
  /** Ostatnie sygnały, które dotarły do maszyn (do wykrywania zbocza). */
  received: Record<string, boolean[]>;
  /**
   * Stan losowania doków: zmienia się przy każdym losowaniu. Bieg w grze zaczyna z przypadkowym
   * ziarnem (za każdym razem inne pojemniki), a bez ziarna (testy) zawsze z tym samym.
   */
  rng?: number;
  tick: number;
  /** Ile pojemników trafiło do magazynów od startu. */
  delivered: number;
  nextCrateId: number;
  /** Doki, które dostały włączenie, ale nie miały gdzie wydać pojemnika (wydadzą, gdy pole się zwolni). */
  pending?: Record<string, boolean>;
  /**
   * Maszyny przesunięte w tym biegu przez tłoki: id -> bieżące pole (brak: miejsce z układu).
   * Logika się nie rusza: port, przewody i sygnały maszyny zostają te same.
   */
  placed?: Record<string, Cell>;
  /** Bieżące ściany (po pchnięciach tłoków); brak: jak w układzie. */
  walls?: string[];
  /** Co się w tym kroku stało z pojemnikami (do animacji). */
  events?: CrateEvent[];
  /** Następny numer pojemnika (#...). */
  nextCrateNo?: number;
  /** Sumatory, które wciągnęły parę pojemników: id sumatora -> [pojemnik A (z lewej), pojemnik B (z prawej)]. */
  merging?: Record<string, [string, string]>;
}

/** Sygnały z logiki dla maszyn wykonawczych: id maszyny -> wartości kolejnych wejść. */
export type Signals = Record<string, boolean[]>;

/** Odczyty czujników dla logiki: id maszyny -> wartości kolejnych wyjść. */
export type Readings = Record<string, boolean[]>;

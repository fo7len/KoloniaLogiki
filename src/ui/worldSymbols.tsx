import { memo } from 'react';
import { sameProps } from './sameProps';
import { dockChoices } from '../world';
import type { Machine, MachineKind } from '../world';

/** Rozmiar pola świata w pikselach (układ współrzędnych rysunków). */
export const CELL = 56;

interface ArtProps {
  kind: MachineKind;
  /** Stan maszyny: tłok wysunięty, taśma jedzie, czujnik wykrył. */
  active: boolean;
  /** Unikalny przedrostek identyfikatorów SVG (clipPath), bo ta sama maszyna bywa rysowana dwa razy. */
  uid: string;
  /** Mała ikona (port w podziemiu): ruchome części wysuwają się tylko trochę, żeby nie wyjść poza klocek. */
  compact?: boolean;
  /** Kąt obrotu maszyny: napisy na sumatorze obracają się o `-angle`, żeby stały prosto. */
  angle?: number;
  /** Radar: liczba wykrytych pojemników (cyfra na obudowie; brak: bez cyfry). */
  count?: number;
}

/** Napis, który stoi prosto mimo obrotu maszyny (środek w x, y). */
function Upright({ x, y, angle, className, children }: { x: number; y: number; angle: number; className: string; children: string }) {
  return (
    <g className="mode-upright" style={{ transform: `translate(${x}px, ${y}px) rotate(${-angle}deg)` }}>
      <text className={className} y="0.35em" textAnchor="middle">
        {children}
      </text>
    </g>
  );
}

/** Pas taśmy: granatowa rama i ciemny pas. */
function BeltBase({ uid }: { uid: string }) {
  return (
    <>
      <clipPath id={`${uid}-clip`}>
        <rect x="4" y="10" width="48" height="36" />
      </clipPath>
      <rect className="shadow" x="4" y="12" width="50" height="36" />
      <rect className="frame" x="2" y="8" width="52" height="40" />
      <rect className="belt" x="4" y="10" width="48" height="36" />
    </>
  );
}

/** Rząd szewronów (strzałek) jadących w prawo, przycięty do pasa `uid`. */
function Chevrons({ uid }: { uid: string }) {
  return (
    <g clipPath={`url(#${uid}-clip)`}>
      <g className="chevrons">
        {[-18, 0, 18, 36, 54].map((x) => (
          <path key={x} className="chevron" d={`M${x + 6} 18 L${x + 13} 28 L${x + 6} 38`} />
        ))}
      </g>
    </g>
  );
}

/** Co pokazuje plakietka trybu: pojemniki, spośród których dok losuje (`choices`); skaner czyta pojemnik. */
export type ModeInfo = { kind: 'DISPENSER'; choices: readonly number[] } | { kind: 'SCANNER' };

/** Plakietka trybu maszyny (null: maszyna bez trybu). */
export function modeOf(m: Pick<Machine, 'kind' | 'config'>): ModeInfo | null {
  if (m.kind === 'DISPENSER') return { kind: 'DISPENSER', choices: dockChoices(m.config) };
  if (m.kind === 'SCANNER') return { kind: 'SCANNER' };
  return null;
}

/**
 * Miejsce znaczka trybu na rysunku maszyny (środek i bok w układzie 56×56).
 * Znaczek obraca się razem z maszyną, ale sam zawsze stoi prosto.
 */
const MODE_ANCHOR: Record<ModeInfo['kind'], { x: number; y: number; size: number }> = {
  DISPENSER: { x: 13, y: 15, size: 14 },
  SCANNER: { x: 21, y: 31, size: 15 },
};

/**
 * Znaczek trybu na swoim miejscu rysunku maszyny. Rysowany wewnątrz obracanej maszyny (kąt
 * `angle`): przesuwa się z nią, a obrót o `-angle` trzyma go zawsze prosto.
 */
export const ModeMark = memo(function ModeMark({ info, angle = 0 }: { info: ModeInfo; angle?: number }) {
  const a = MODE_ANCHOR[info.kind];
  return (
    <g className="mode-upright" style={{ transform: `translate(${a.x}px, ${a.y}px) rotate(${-angle}deg)` }}>
      <ModeBadge info={info} size={a.size} />
    </g>
  );
}, sameProps);

/**
 * Znaczek trybu doku albo skanera (środek w x, y, bok `size`):
 * - dok z jedną liczbą: dokładnie taki pojemnik, jaki dok wyda,
 * - dok z kilkoma liczbami: dwa pojemniki jeden na drugim, najmniejsza i największa (losuje spośród nich),
 * - skaner: pole ze znakiem zapytania („czyta, co przyjedzie”).
 */
function ModeBadge({ info, size }: { info: ModeInfo; size: number }) {
  const crate = (value: number, at: number, scale: number) => (
    <g transform={`translate(${at} ${at}) scale(${scale / CELL})`}>
      <CrateArt value={value} />
    </g>
  );
  let body;
  if (info.kind === 'SCANNER') {
    body = (
      <>
        <rect className="badge-box" x="-11" y="-11" width="22" height="22" />
        <text className="badge-read" y="5.5" textAnchor="middle">
          ?
        </text>
      </>
    );
  } else if (info.choices.length === 1) {
    body = crate(info.choices[0], -14, 28);
  } else {
    body = (
      <>
        {crate(info.choices[info.choices.length - 1], -8, 22)}
        {crate(info.choices[0], -15, 22)}
      </>
    );
  }
  return (
    <g className="mode-badge" transform={`scale(${size / 24})`}>
      {body}
    </g>
  );
}

/**
 * Rysunek maszyny w polu 56×56, zwróconej na wschód (obrót robi wywołujący).
 * Styl papercraft: warstwy z cieniem, grube kontury. Stan pokazuje kształt
 * (wysunięta głowica, jadące szewrony), a nie tylko kolor.
 */
export const MachineArt = memo(function MachineArt({ kind, active, uid, compact = false, angle = 0, count }: ArtProps) {
  const state = active ? 'on' : 'off';
  switch (kind) {
    case 'ARM':
      // Ramię robotyczne: bierze pojemnik z pola za sobą (zachód) i odkłada przed sobą (wschód).
      // Ramię jest skierowane do tyłu w spoczynku, a do przodu po przeniesieniu.
      return (
        <g className={`mach arm ${state}`}>
          <circle className="shadow" cx="30" cy="30" r="15" />
          <circle className="base" cx="28" cy="28" r="15" />
          <g className="arm-swing">
            <rect className="limb" x="26" y="23" width="28" height="10" />
            <path className="claw" d="M50 18 L56 18 L56 23 M50 38 L56 38 L56 33" />
            <circle className="joint" cx="28" cy="28" r="6" />
          </g>
        </g>
      );

    case 'SCANNER':
      // Skaner stoi obok taśmy i czyta pojemnik na polu przed sobą.
      return (
        <g className={`mach scanner ${state}`}>
          <rect className="shadow" x="6" y="10" width="34" height="38" />
          <rect className="base" x="4" y="8" width="34" height="38" />
          <rect className="window" x="34" y="16" width="10" height="22" />
          <path className="scan-lines" d="M47 18 H54 M47 27 H54 M47 36 H54" />
          <circle className="led" cx="12" cy="16" r="4" />
        </g>
      );

    case 'RADAR':
      // Radar: obudowa z liczbą wykrytych pojemników i fale skierowane do przodu.
      return (
        <g className={`mach radar ${state}`}>
          <rect className="shadow" x="6" y="10" width="30" height="38" />
          <rect className="base" x="4" y="8" width="30" height="38" />
          <path className="waves" d="M39 17 A14 14 0 0 1 39 39 M44 11 A22 22 0 0 1 44 45" />
          {count !== undefined && (
            <Upright x={19} y={27} angle={angle} className="radar-count">
              {String(count)}
            </Upright>
          )}
        </g>
      );

    case 'STAMPER':
      // Stempel stoi obok taśmy; gdy przed nim stoi pojemnik, głowica uderza i nadaje mu liczbę.
      return (
        <g className={`mach stamper ${state}`}>
          <rect className="shadow" x="6" y="10" width="34" height="38" />
          <rect className="base" x="4" y="8" width="34" height="38" />
          <g className="stamp-head">
            <rect className="neck" x="34" y="23" width="10" height="10" />
            <rect className="pad" x="42" y="12" width="10" height="32" />
          </g>
          <path className="ink" d="M12 18 H28 M12 27 H28 M12 36 H28" />
        </g>
      );

    case 'ADDER':
      // Sumator: A wjeżdża z lewej (u góry rysunku), B z prawej (u dołu), wynik wyjeżdża przodem.
      // Znak pokazuje działanie: + (wejście 0) albo − (wejście 1).
      return (
        <g className={`mach adder ${state}`}>
          <rect className="shadow" x="7" y="7" width="44" height="44" />
          <rect className="base" x="5" y="5" width="44" height="44" />
          <rect className="slot" x="17" y="2" width="20" height="7" />
          <rect className="slot" x="17" y="45" width="20" height="7" />
          <rect className="mouth" x="45" y="17" width="9" height="20" />
          <Upright x={27} y={15} angle={angle} className="adder-in">
            A
          </Upright>
          <Upright x={27} y={28} angle={angle} className="adder-sign">
            {active ? '−' : '+'}
          </Upright>
          <Upright x={27} y={40} angle={angle} className="adder-in">
            B
          </Upright>
        </g>
      );

    case 'PISTON':
      return (
        <g className={`mach piston ${state}${compact ? ' compact' : ''}`}>
          <clipPath id={`${uid}-clip`}>
            <rect x="30" y="0" width="90" height={CELL} />
          </clipPath>
          {/* Tłoczysko i głowica przesuwają się razem; tłoczysko chowa się pod obudową. */}
          <g clipPath={`url(#${uid}-clip)`}>
            <g className="piston-slide">
              <rect className="rod" x="-30" y="23" width="74" height="10" />
              <rect className="head" x="40" y="6" width="12" height="44" />
            </g>
          </g>
          <rect className="shadow" x="6" y="9" width="30" height="42" />
          <rect className="base" x="4" y="7" width="30" height="42" />
          <path className="stripes" d="M10 13 L16 13 L10 21 Z M10 27 L22 13 L28 13 L10 35 Z M10 41 L28 19 L28 27 L16 43 L10 43 Z" />
        </g>
      );

    case 'CONVEYOR':
      return (
        <g className={`mach conveyor beltway${active ? ' moving' : ''} ${state}`}>
          <BeltBase uid={uid} />
          <Chevrons uid={uid} />
        </g>
      );

    case 'DISPENSER':
      return (
        <g className={`mach dispenser ${state}`}>
          <rect className="shadow" x="6" y="8" width="42" height="44" />
          <rect className="base" x="4" y="6" width="42" height="44" />
          <rect className="mouth" x="38" y="16" width="14" height="24" />
          <path className="arrow" d="M14 22 L26 22 L26 16 L36 28 L26 40 L26 34 L14 34 Z" />
        </g>
      );

    case 'STORAGE':
      return (
        <g className="mach storage">
          <rect className="rim" x="2" y="2" width="52" height="52" />
          <path className="hazard" d="M2 14 L14 2 L22 2 L2 22 Z M34 54 L54 34 L54 42 L42 54 Z" />
          <rect className="pit" x="10" y="10" width="36" height="36" />
          <path className="inward" d="M20 28 L28 36 L36 28" />
        </g>
      );
  }
}, sameProps);

/**
 * Pojemnik w polu 56×56: pudło z liczbą 0-15. Kolor idzie po tęczy od czerwonego (0)
 * do fioletowego (15), więc podobne liczby mają podobne kolory.
 */
export const CrateArt = memo(function CrateArt({ value = 0 }: { value?: number }) {
  const hue = Math.round((value * 280) / 15);
  return (
    <g className={`crate-art c${value}`}>
      <rect className="shadow" x="9" y="10" width="40" height="40" />
      <rect className="box" x="7" y="7" width="40" height="40" style={{ fill: `hsl(${hue} 80% 62%)` }} />
      <text className="digit" x="27" y="35" textAnchor="middle">
        {value}
      </text>
    </g>
  );
}, sameProps);

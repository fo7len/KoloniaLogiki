import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { sameProps } from './sameProps';
import { isGate } from '../engine';
import type { ComponentKind } from '../engine';
import type { MachineKind } from '../world';
import { COMPONENT_SIZE } from './geometry';
import type { Size } from './geometry';
import { MachineArt, ModeMark } from './worldSymbols';
import type { ModeInfo } from './worldSymbols';

/** Kształty bramek dla wysokości `h` (60 dla bramki z dwoma wejściami; wyższe dla 3-4 wejść). */
const andBody = (h: number) => `M10 5 H40 A25 ${(h - 10) / 2} 0 0 1 40 ${h - 5} H10 Z`;
const orBody = (h: number) =>
  `M10 5 C35 5 55 ${h * 0.25} 65 ${h / 2} C55 ${h * 0.75} 35 ${h - 5} 10 ${h - 5} C22 ${h * 0.7} 22 ${h * 0.3} 10 5 Z`;
/** Dodatkowy łuk z tyłu bramek XOR i XNOR. */
const xorArc = (h: number) => `M3 5 C15 ${h * 0.3} 15 ${h * 0.7} 3 ${h - 5}`;

/** Promienie lampki (osiem kresek wokół żarówki). */
const RAYS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i * Math.PI) / 4;
  return {
    x1: 30 + 24 * Math.cos(angle),
    y1: 30 + 24 * Math.sin(angle),
    x2: 30 + 29.5 * Math.cos(angle),
    y2: 30 + 29.5 * Math.sin(angle),
  };
});

/**
 * Faseta skały: kwadrat `size` podzielony na n×n pól, każde przecięte na dwa trójkąty w jednym
 * z czterech odcieni szarości. Zwraca jedną ścieżkę na odcień (od najciemniejszego). Odcienie są
 * stałe (skrót z położenia), więc skała wygląda tak samo przy każdym rysowaniu.
 */
export function rockFacets(size: number, n: number): string[] {
  const paths = ['', '', '', ''];
  const s = size / n;
  const shade = (i: number, j: number, t: number) => ((((i * 73856093) ^ (j * 19349663) ^ (t * 83492791)) >>> 0) % 7) % 4;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i * s;
      const y = j * s;
      // Przekątna na przemian w obie strony: trójkąty układają się w nieregularną mozaikę.
      const [a, b] =
        (i + j) % 2 === 0
          ? [`M${x} ${y} L${x + s} ${y} L${x} ${y + s} Z`, `M${x + s} ${y} L${x + s} ${y + s} L${x} ${y + s} Z`]
          : [`M${x} ${y} L${x + s} ${y} L${x + s} ${y + s} Z`, `M${x} ${y} L${x + s} ${y + s} L${x} ${y + s} Z`];
      paths[shade(i, j, 0)] += a;
      paths[shade(i, j, 1)] += b;
    }
  }
  return paths;
}

interface SymbolProps {
  kind: ComponentKind;
  /** Czy sygnał na wyjściu elementu (dla lampki: czy świeci) jest włączony. */
  on?: boolean;
  /** Krótka nazwa egzemplarza pod elementem, np. A albo Q1. */
  tag?: string;
  /** Podpis z nazwą bramki nad symbolem (I / LUB / NIE albo AND / OR / NOT). */
  showLabel?: boolean;
  /** Dla portów: rodzaj maszyny ze świata (do ikony). */
  machine?: MachineKind;
  /** Dla portów doku i skanera: plakietka trybu (taka jak na powierzchni). */
  machineMode?: ModeInfo | null;
  /** Dla portów: unikalny przedrostek identyfikatorów SVG ikony. */
  uid?: string;
  /** Rzeczywisty rozmiar (bramki i porty wielopinowe rosną z liczbą pinów). */
  size?: Size;
  /** Sygnały na kolejnych wejściach i wyjściach (dla elementów z wieloma pinami). */
  inValues?: boolean[];
  outValues?: boolean[];
  /** Dla portów wielopinowych: podpisy kolejnych pinów (np. "tu", "niebieski"). */
  pinNames?: string[] | null;
  /** Dla opóźniacza: o ile kroków opóźnia. */
  delay?: number;
}

/**
 * Rysunek elementu we własnym układzie współrzędnych: lewy górny róg to (0, 0),
 * piny wejściowe leżą na x = 0, wyjściowe na x = 80 (por. `geometry.ts`).
 * Stan "włączony" jest oznaczony nie tylko kolorem, ale też kształtem i cyfrą 1/0.
 */
export const ComponentSymbol = memo(function ComponentSymbol({
  kind,
  on = false,
  tag,
  showLabel = true,
  machine,
  machineMode,
  uid = 'sym',
  size,
  inValues = [],
  outValues = [],
  pinNames,
  delay,
}: SymbolProps) {
  return (
    <SymbolBody
      {...{ kind, on, tag, showLabel, machine, machineMode, uid, size, inValues, outValues, pinNames, delay }}
    />
  );
}, sameProps);

function SymbolBody({
  kind,
  on = false,
  tag,
  showLabel = true,
  machine,
  machineMode,
  uid = 'sym',
  size,
  inValues = [],
  outValues = [],
  pinNames,
  delay,
}: SymbolProps) {
  const { t } = useTranslation();
  const state = on ? 'on' : 'off';
  const outStub = `stub${on ? ' on' : ''}`;
  const label =
    isGate(kind) && showLabel ? (
      <text className="gate-label" x="40" y="-6" textAnchor="middle">
        {t(`gate.${kind}`)}
      </text>
    ) : null;

  const short = kind === 'SWITCH' || kind === 'PUSH' || kind === 'TIMER' || kind === 'DELAY';
  const tagY = short ? 56 : (size?.h ?? 60) + 16;
  const tagX = kind === 'SWITCH' || kind === 'PUSH' || kind === 'LAMP' || kind === 'TIMER' ? 30 : 40;
  const tagElement = tag ? (
    <text className="tag" x={tagX} y={tagY} textAnchor="middle">
      {tag}
    </text>
  ) : null;

  switch (kind) {
    case 'SWITCH':
      return (
        <g className={`sym switch ${state}`}>
          <line className={outStub} x1="60" y1="20" x2="72" y2="20" />
          <rect className="track" x="0" y="0" width="60" height="40" />
          <circle className="knob" cx={on ? 40 : 20} cy="20" r="15" />
          <text className="digit" x={on ? 18 : 42} y="26" textAnchor="middle">
            {on ? '1' : '0'}
          </text>
          {tagElement}
        </g>
      );

    case 'PUSH':
      // Przycisk: czerwony guzik; wciśnięty siedzi niżej i świeci, dopóki trwa wciśnięcie.
      return (
        <g className={`sym push ${state}`}>
          <line className={outStub} x1="60" y1="20" x2="72" y2="20" />
          <rect className="timer-body" x="0" y="0" width="60" height="40" />
          <circle className="push-socket" cx="21" cy="21" r="13" />
          <circle className="push-cap" cx="21" cy={on ? 22 : 18} r="10" />
          <text className="digit" x="47" y="27" textAnchor="middle">
            {on ? '1' : '0'}
          </text>
          {tagElement}
        </g>
      );

    case 'TIMER':
      // Timer: zegar z falą prostokątną; stan pokazuje cyfra i podświetlony fragment fali.
      return (
        <g className={`sym timer ${state}`}>
          <line className={outStub} x1="60" y1="20" x2="72" y2="20" />
          <rect className="timer-body" x="0" y="0" width="60" height="40" />
          <path className="wave" d="M6 28 H14 V12 H24 V28 H34 V12 H40" />
          <text className="digit" x="50" y="27" textAnchor="middle">
            {on ? '1' : '0'}
          </text>
          {tagElement}
        </g>
      );

    case 'DELAY':
      // Timer (opóźniacz): klepsydra i liczba kroków; cyfra 1/0 pokazuje stan wyjścia.
      return (
        <g className={`sym delay ${state}`}>
          <line className={`stub${inValues[0] ? ' on' : ''}`} x1="3" y1="20" x2="10" y2="20" />
          <line className={outStub} x1="70" y1="20" x2="77" y2="20" />
          <rect className="timer-body" x="10" y="0" width="60" height="40" />
          <path className="hourglass" d="M17 8 H31 L24 20 L31 32 H17 L24 20 Z" />
          <text className="delay-steps" x="42" y="26" textAnchor="middle">
            {delay ?? ''}
          </text>
          <text className="digit" x="60" y="27" textAnchor="middle">
            {on ? '1' : '0'}
          </text>
          {tagElement}
        </g>
      );

    case 'LAMP':
      return (
        <g className={`sym lamp ${state}`}>
          <line className="stub" x1="3" y1="30" x2="10" y2="30" />
          {on && <circle className="glow" cx="30" cy="30" r="29" />}
          {on && RAYS.map((r, i) => <line key={i} className="ray" {...r} />)}
          <circle className="bulb" cx="30" cy="30" r="21" />
          <text className="digit" x="30" y="36" textAnchor="middle">
            {on ? '1' : '0'}
          </text>
          {tagElement}
        </g>
      );

    case 'AND':
    case 'NAND':
    case 'OR':
    case 'NOR':
    case 'XOR':
    case 'XNOR': {
      const andShape = kind === 'AND' || kind === 'NAND';
      const xorShape = kind === 'XOR' || kind === 'XNOR';
      // Kółko na wyjściu oznacza zanegowanie (NIE-I, NIE-LUB, NIE-XOR).
      const negated = kind === 'NAND' || kind === 'NOR' || kind === 'XNOR';
      const stubEnd = andShape ? 12 : 22;
      const h = size?.h ?? 60;
      const n = Math.max(2, inValues.length);
      const mid = h / 2;
      return (
        <g className={`sym gate ${state}`}>
          {Array.from({ length: n }, (_, i) => {
            const y = (h * (i + 1)) / (n + 1);
            // Wejście świeci, gdy dochodzi do niego 1 (jak pin).
            return <line key={i} className={`stub${inValues[i] ? ' on' : ''}`} x1="4" y1={y} x2={stubEnd} y2={y} />;
          })}
          {/* Krótkie nóżki: pin wejścia na x = 4, wyjścia na x = 74 (PIN_INSET w geometry.ts). */}
          <line className={outStub} x1={negated ? 73 : 64} y1={mid} x2="74" y2={mid} />
          {xorShape && <path className="arc" d={xorArc(h)} />}
          <path className="body" d={andShape ? andBody(h) : orBody(h)} />
          {negated && <circle className="bubble" cx="69" cy={mid} r="4.5" />}
          {label}
          {tagElement}
        </g>
      );
    }

    case 'SENSOR':
    case 'ACTUATOR': {
      // Port maszyny: czujnik ma wyjścia po prawej, maszyna wykonawcza wejścia po lewej.
      const { w, h } = size ?? COMPONENT_SIZE[kind];
      const sensor = kind === 'SENSOR';
      const values = sensor ? outValues : inValues;
      // Nazwa w dwóch wierszach (rodzaj i numer), żeby zmieściła się w kolumnie obok podpisów pinów.
      const words = (tag ?? '').split(' ');
      const number = words.length > 1 ? words.pop() : undefined;
      const kindName = words.join(' ');
      // Środek korpusu (korpus zaczyna się 10 jednostek od strony pinów).
      const bodyMid = sensor ? (w - 10) / 2 : 10 + (w - 10) / 2;
      if (values.length > 1) {
        const column = sensor ? 30 : w - 30;
        // Wiele pinów: ikona i nazwa u góry, przy każdym pinie podpis i cyfra 1/0.
        const yAt = (i: number) => (h * (i + 1)) / (values.length + 1);
        return (
          <g className={`sym port multi ${sensor ? 'sensor' : 'actuator'} ${state}`}>
            {values.map((v, i) =>
              sensor ? (
                <line key={i} className={`stub${v ? ' on' : ''}`} x1={w - 10} y1={yAt(i)} x2={w} y2={yAt(i)} />
              ) : (
                <line key={i} className={`stub${v ? ' on' : ''}`} x1="0" y1={yAt(i)} x2="10" y2={yAt(i)} />
              ),
            )}
            <rect className="port-body" x={sensor ? 0 : 8} y="0" width={w - 10} height={h} />
            {/* Ikona i nazwa po stronie bez pinów, żeby nie nachodziły na podpisy pinów. */}
            {machine && (
              <g transform={`translate(${column - 17} 10) scale(0.6)`}>
                <MachineArt kind={machine} active={on} uid={uid} compact />
                {machineMode && <ModeMark info={machineMode} />}
              </g>
            )}
            <text className="port-name" x={column} y="60" textAnchor="middle">
              <tspan x={column}>{kindName}</tspan>
              {number && (
                <tspan x={column} dy="15">
                  {number}
                </tspan>
              )}
            </text>
            {values.map((v, i) => (
              <g key={`p${i}`} className={`port-pin${v ? ' on' : ''}`}>
                <text
                  className="port-pin-name"
                  x={sensor ? w - 34 : 22}
                  y={yAt(i) + 4}
                  textAnchor={sensor ? 'end' : 'start'}
                >
                  {pinNames?.[i] ?? i + 1}
                </text>
                <text className="port-pin-digit" x={sensor ? w - 22 : 46} y={yAt(i) + 5} textAnchor="middle">
                  {v ? '1' : '0'}
                </text>
              </g>
            ))}
          </g>
        );
      }
      return (
        <g className={`sym port ${sensor ? 'sensor' : 'actuator'} ${state}`}>
          {sensor ? (
            <line className={outStub} x1={w - 10} y1={h / 2} x2={w} y2={h / 2} />
          ) : (
            <line className="stub" x1="0" y1={h / 2} x2="10" y2={h / 2} />
          )}
          <rect className="port-body" x={sensor ? 0 : 8} y="0" width={w - 10} height={h} />
          {/* Ikona maszyny na środku, nazwa pod nią, cyfra 1/0 przy pinie. */}
          {machine && (
            <g transform={`translate(${bodyMid - 22} 8) scale(0.8)`}>
              <MachineArt kind={machine} active={on} uid={uid} compact />
              {machineMode && <ModeMark info={machineMode} />}
            </g>
          )}
          <text className="port-name" x={bodyMid} y={h - 14} textAnchor="middle">
            {tag}
          </text>
          <text className="digit port-digit" x={sensor ? w - 24 : 24} y={h / 2 + 6} textAnchor="middle">
            {on ? '1' : '0'}
          </text>
        </g>
      );
    }

    case 'NOT':
      return (
        <g className={`sym gate ${state}`}>
          <line className="stub" x1="4" y1="30" x2="12" y2="30" />
          <line className={outStub} x1="66" y1="30" x2="74" y2="30" />
          <path className="body" d="M10 8 L10 52 L56 30 Z" />
          <circle className="bubble" cx="61" cy="30" r="5" />
          {label}
          {tagElement}
        </g>
      );
  }
}

/** Mała ikona do przybornika i do "ducha" widocznego podczas przeciągania. */
export function SymbolPreview({ kind, showLabel = false }: { kind: ComponentKind; showLabel?: boolean }) {
  return (
    <svg className="preview" viewBox="-6 -18 92 94" aria-hidden="true" focusable="false">
      <ComponentSymbol kind={kind} showLabel={showLabel} />
    </svg>
  );
}

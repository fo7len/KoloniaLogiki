import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';

/** Po jakim czasie przytrzymany przycisk zaczyna powtarzać i jak często powtarza (ms). */
const HOLD_MS = 400;
const REPEAT_MS = 110;

/**
 * Licznik z przyciskami − i + (duże pola do klikania, obsługa klawiatury). Przytrzymanie − albo +
 * powtarza zmianę coraz szybciej (co 1, potem co 5, potem co 10), a dotknięcie liczby pozwala ją
 * wpisać (Enter albo wyjście z pola zatwierdza; wartość przycinana do zakresu).
 */
export function Stepper({
  label,
  value,
  onChange,
  min = 1,
  max = 20,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const timer = useRef<number | null>(null);
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  /** Zmiana o krok zależny od tego, jak długo przycisk jest przytrzymany (`n`: numer powtórzenia). */
  const bump = (dir: 1 | -1, n: number) => {
    const next = clamp(valueRef.current + dir * (n < 8 ? 1 : n < 20 ? 5 : 10));
    // Na końcu zakresu przytrzymanie przestaje powtarzać.
    if (next === valueRef.current) {
      stop();
      return;
    }
    valueRef.current = next;
    onChangeRef.current(next);
  };
  const press = (dir: 1 | -1) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    // Tylko lewy przycisk myszy (albo palec).
    if (e.button > 0) return;
    stop();
    bump(dir, 0);
    let n = 1;
    const loop = (delay: number) => {
      timer.current = window.setTimeout(() => {
        bump(dir, n++);
        loop(REPEAT_MS);
      }, delay);
    };
    loop(HOLD_MS);
  };
  const commit = () => {
    const v = parseInt(text, 10);
    if (!Number.isNaN(v) && clamp(v) !== value) onChange(clamp(v));
    setEditing(false);
  };

  const button = (dir: 1 | -1) => (
    <button
      type="button"
      className="pill"
      aria-label={t(dir < 0 ? 'inspector.less' : 'inspector.more')}
      disabled={dir < 0 ? value <= min : value >= max}
      onPointerDown={press(dir)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      // Klawiatura (Enter, spacja): kliknięcie bez wskaźnika zmienia o jeden.
      onClick={(e) => {
        if (e.detail === 0) bump(dir, 0);
      }}
    >
      {dir < 0 ? '−' : '+'}
    </button>
  );

  return (
    <div className="stepper" role="group" aria-label={label}>
      <span className="stepper-label">{label}</span>
      {button(-1)}
      {editing ? (
        <input
          className="stepper-input"
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={text}
          aria-label={label}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="stepper-value"
          aria-label={`${label}: ${value}. ${t('inspector.typeValue')}`}
          onClick={() => {
            setText(String(value));
            setEditing(true);
          }}
        >
          {value}
        </button>
      )}
      {button(1)}
    </div>
  );
}

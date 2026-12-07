// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { i18nReady } from '../i18n';
import { Stepper } from './Stepper';

function Harness({ max = 300 }: { max?: number }) {
  const [v, setV] = useState(1);
  return <Stepper label="Czekaj" value={v} max={max} onChange={setV} />;
}

describe('Stepper', () => {
  beforeAll(async () => {
    await i18nReady;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('przytrzymanie + powtarza zmianę coraz szybciej', () => {
    vi.useFakeTimers();
    render(<Harness />);
    const plus = screen.getByRole('button', { name: /więcej|more/i });
    fireEvent.pointerDown(plus, { button: 0 });
    act(() => {
      vi.advanceTimersByTime(400 + 110 * 25);
    });
    fireEvent.pointerUp(plus);
    const value = Number(screen.getByRole('button', { name: /Czekaj: / }).textContent);
    // 1 + 1 (naciśnięcie) + 7 po 1 + 12 po 5 + kilka po 10: dużo więcej niż 26 pojedynczych kroków.
    expect(value).toBeGreaterThan(60);
  });

  it('dotknięcie liczby pozwala ją wpisać; wartość przycinana do zakresu', () => {
    render(<Harness max={300} />);
    fireEvent.click(screen.getByRole('button', { name: /Czekaj: / }));
    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('button', { name: /Czekaj: / }).textContent).toBe('300');
  });
});

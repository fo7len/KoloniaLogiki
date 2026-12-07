import { useEffect, useRef } from 'react';

/**
 * Wspólne zachowanie okien (np. Ustawienia): po otwarciu fokus idzie na przycisk
 * zamknięcia, Escape zamyka, Tab krąży tylko po elementach okna, a po zamknięciu fokus
 * wraca tam, skąd okno otwarto.
 */
export function useDialog(open: boolean, close: () => void) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeNow = useRef(close);
  closeNow.current = close;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeNow.current();
        return;
      }
      // Pułapka fokusu: Tab krąży tylko po elementach okna.
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>('input, button');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [open]);

  return { dialogRef, closeRef };
}

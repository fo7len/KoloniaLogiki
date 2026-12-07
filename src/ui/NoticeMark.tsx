import { useTranslation } from 'react-i18next';
import { useSandbox } from '../store/sandboxStore';
import type { Layer, NoticeKey } from '../store/sandboxStore';

/** Ikona komunikatu: użytkownik widzi znak w miejscu problemu zamiast zdania. */
export const NOTICE_ICON: Record<NoticeKey, string> = {
  rock: '⛔',
  rockBlocked: '⛔',
  occupied: '✋',
  outside: '✋',
  machine: '✋',
  logicBelow: '✋',
  wireCut: '✂',
  noRoom: '↔',
  levelLocked: '🔒',
  levelLimit: '🔒',
};

/**
 * Znak komunikatu na planszy: podświetlone pole i duża ikona na jego środku, gasną same.
 * `cell` to rozmiar pola tej warstwy w jednostkach jej SVG; `scale` przelicza położenie
 * z komunikatu (podziemie: jednostki planszy, powierzchnia: numer pola).
 */
export function NoticeMark({ layer, cell, scale }: { layer: Layer; cell: number; scale: number }) {
  const { t } = useTranslation();
  const notice = useSandbox((s) => s.notice);
  if (!notice?.where || notice.where.layer !== layer) return null;
  const x = notice.where.x * scale;
  const y = notice.where.y * scale;
  const r = cell * 0.3;
  return (
    <g
      key={notice.at}
      className="notice-mark"
      transform={`translate(${x} ${y})`}
      pointerEvents="none"
    >
      <title>{t(`notice.${notice.key}`)}</title>
      <rect className="notice-cell" x={2} y={2} width={cell - 4} height={cell - 4} />
      <g className="notice-badge" transform={`translate(${cell / 2} ${cell / 2})`}>
        <circle r={r} />
        <text y={r * 0.36} textAnchor="middle" fontSize={r * 1.05}>
          {NOTICE_ICON[notice.key]}
        </text>
      </g>
    </g>
  );
}

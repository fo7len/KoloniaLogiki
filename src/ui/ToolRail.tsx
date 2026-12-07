import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { findComponent } from '../engine';
import { isDirectional } from '../world';
import { useSandbox } from '../store/sandboxStore';
import type { BoardTool, Layer, WorldTool } from '../store/sandboxStore';
import { BoardToolIcon, WorldToolIcon } from './Toolbox';

/** Tylko narzędzia (elementy budowy, jak ściana i skała, są w przyborniku w sekcji „Budowa”). */
const SURFACE_TOOLS: WorldTool[] = ['select', 'ERASE'];
const UNDERGROUND_TOOLS: BoardTool[] = ['select', 'UNROCK', 'KNIFE'];
/** Skrót klawiszowy narzędzia (pokazany w dymku). */
const SHORTCUT: Partial<Record<WorldTool | BoardTool, string>> = { select: 'V', ERASE: 'E', UNROCK: 'E', KNIFE: 'K' };
const withKey = (name: string, tool: WorldTool | BoardTool) => (SHORTCUT[tool] ? `${name} (${SHORTCUT[tool]})` : name);

const actions = () => useSandbox.getState();

function RailButton({
  label,
  title = label,
  icon,
  pressed,
  disabled,
  onClick,
}: {
  /** Krótki podpis pod ikoną. */
  label: string;
  /** Pełna nazwa (dymek i czytnik ekranu). */
  title?: string;
  icon: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`rail-btn${pressed ? ' chosen' : ''}`}
      aria-pressed={pressed}
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="rail-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="rail-label" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

/**
 * Pasek narzędzi: jedno miejsce na wszystko, co nie jest częścią do postawienia.
 * U góry narzędzia bieżącej warstwy (zaznacz, ściana, skała...), pod kreską czynności
 * (obróć, usuń, cofnij, ponów, wyczyść).
 */
export function ToolRail({ layer }: { layer: Layer }) {
  const { t } = useTranslation();
  const worldTool = useSandbox((s) => s.worldTool);
  const boardTool = useSandbox((s) => s.boardTool);
  const placing = useSandbox((s) => s.placing);
  const canUndo = useSandbox((s) => s.past.length > 0);
  const canRedo = useSandbox((s) => s.future.length > 0);
  const isEmpty = useSandbox(
    (s) =>
      s.circuit.components.length === 0 &&
      s.world.machines.length === 0 &&
      s.world.crates.length === 0 &&
      s.world.walls.length === 0 &&
      s.world.rock.length === 0,
  );
  // Portu maszyny nie usuwa się osobno: znika razem z maszyną.
  const canDelete = useSandbox((s) => {
    if (s.multi.length > 1) return true;
    if (s.selection === null) return false;
    if (s.selection.type !== 'component') return true;
    return !findComponent(s.circuit, s.selection.id)?.machineId;
  });
  const canRotate = useSandbox((s) => {
    const sel = s.selection;
    if (sel?.type !== 'machine') return false;
    const machine = s.world.machines.find((m) => m.id === sel.id);
    return !!machine && isDirectional(machine.kind);
  });

  const surface = layer === 'surface';
  // W poziomie kampanii świat stoi gotowy: na powierzchni tylko zaznaczanie, bez obracania.
  const inLevel = useSandbox((s) => s.level !== null);
  const surfaceTools = inLevel ? SURFACE_TOOLS.filter((tool) => tool === 'select') : SURFACE_TOOLS;

  return (
    <nav className="tool-rail" aria-label={t('rail.label')}>
      <div className="rail-group" role="group" aria-label={t('rail.tools')}>
        {surface
          ? surfaceTools.map((tool) => (
              <RailButton
                key={tool}
                label={t(`world.tools.${tool}.name`)}
                title={`${withKey(t(`world.tools.${tool}.name`), tool)}: ${t(`world.tools.${tool}.desc`)}`}
                icon={<WorldToolIcon tool={tool} />}
                pressed={worldTool === tool}
                onClick={() => actions().setWorldTool(tool)}
              />
            ))
          : UNDERGROUND_TOOLS.map((tool) => (
              <RailButton
                key={tool}
                label={t(`underground.tools.${tool}.name`)}
                title={`${withKey(t(`underground.tools.${tool}.name`), tool)}: ${t(`underground.tools.${tool}.desc`)}`}
                icon={<BoardToolIcon tool={tool} />}
                pressed={boardTool === tool && !(tool === 'select' && placing)}
                onClick={() => actions().setBoardTool(tool)}
              />
            ))}
      </div>
      <div className="rail-group" role="group" aria-label={t('rail.actions')}>
        {surface && !inLevel && (
          <RailButton label={t('rail.rotate')} title={`${t('sandbox.rotate')} (R)`} icon="↻" disabled={!canRotate} onClick={() => actions().rotateSelected()} />
        )}
        <RailButton label={t('rail.delete')} title={`${t('sandbox.delete')} (Delete)`} icon="✕" disabled={!canDelete} onClick={() => actions().removeSelected()} />
        <RailButton label={t('rail.undo')} title={`${t('sandbox.undo')} (Ctrl+Z)`} icon="↶" disabled={!canUndo} onClick={() => actions().undo()} />
        <RailButton label={t('rail.redo')} title={`${t('sandbox.redo')} (Ctrl+Y)`} icon="↷" disabled={!canRedo} onClick={() => actions().redo()} />
        <RailButton label={t('rail.clear')} title={t('sandbox.clear')} icon="🗑" disabled={isEmpty} onClick={() => actions().clear()} />
      </div>
    </nav>
  );
}

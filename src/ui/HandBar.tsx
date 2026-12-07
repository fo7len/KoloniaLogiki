import { useTranslation } from 'react-i18next';
import { useSandbox } from '../store/sandboxStore';
import { BoardToolIcon, WorldToolIcon } from './Toolbox';
import { SymbolPreview } from './symbols';

/**
 * Pasek „w ręce”: co jest teraz wybrane (część do postawienia albo narzędzie) i duży ✕,
 * który wraca do zaznaczania. Na telefonie zastępuje klawisz Esc.
 */
export function HandBar() {
  const { t } = useTranslation();
  const placing = useSandbox((s) => s.placing);
  const worldTool = useSandbox((s) => s.worldTool);
  const boardTool = useSandbox((s) => s.boardTool);

  let icon = null;
  let name = '';
  if (placing) {
    icon = <SymbolPreview kind={placing.kind} />;
    name = t(`components.${placing.kind}.name`);
  } else if (worldTool !== 'select') {
    icon = <WorldToolIcon tool={worldTool} />;
    name =
      worldTool === 'CRATE' || worldTool === 'WALL' || worldTool === 'ERASE'
        ? t(`world.tools.${worldTool}.name`)
        : t(`machines.${worldTool}.name`);
  } else if (boardTool !== 'select') {
    icon = <BoardToolIcon tool={boardTool} />;
    name = t(`underground.tools.${boardTool}.name`);
  } else {
    return null;
  }

  const drop = () => {
    const s = useSandbox.getState();
    s.setPlacing(null);
    s.setWorldTool('select');
    s.setBoardTool('select');
  };

  return (
    <div className="hand-bar" role="status">
      <span className="hand-icon-box" aria-hidden="true">
        {icon}
      </span>
      <span className="hand-name">{name}</span>
      <button type="button" className="hand-drop" onClick={drop} aria-label={t('hand.drop')} title={`${t('hand.drop')} (Esc)`}>
        ✕
      </button>
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';
import { openSandbox } from '../store/persist';

const STARS: readonly (readonly [number, number, number])[] = [
  [30, 40, 1.6],
  [90, 120, 1.2],
  [60, 230, 1.4],
  [350, 50, 1.8],
  [320, 140, 1.2],
  [370, 240, 1.5],
  [150, 25, 1.1],
  [260, 20, 1.4],
  [30, 160, 1],
  [380, 170, 1.1],
  [120, 270, 1.2],
  [300, 275, 1.3],
];

/** Ilustracja: rdzawa planeta z kopułą bazy i pierwszymi zapalonymi światłami. Rysowana kodem. */
function PlanetArt() {
  return (
    <svg className="planet-art" viewBox="0 0 400 300" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="mars-grad" cx="35%" cy="30%" r="85%">
          <stop offset="0" stopColor="#f39a6b" />
          <stop offset="0.55" stopColor="#c8502d" />
          <stop offset="1" stopColor="#6e2717" />
        </radialGradient>
      </defs>
      {STARS.map(([x, y, r], i) => (
        <circle key={i} className="star" cx={x} cy={y} r={r} />
      ))}
      <circle cx="200" cy="165" r="105" fill="url(#mars-grad)" />
      <ellipse cx="150" cy="130" rx="20" ry="10" fill="#7d2e1c" opacity="0.45" />
      <ellipse cx="250" cy="215" rx="26" ry="12" fill="#7d2e1c" opacity="0.4" />
      <ellipse cx="170" cy="225" rx="12" ry="6" fill="#7d2e1c" opacity="0.4" />
      <path d="M200 118 a24 24 0 0 1 48 0 Z" fill="#d7f3f5" opacity="0.92" />
      <rect x="196" y="118" width="56" height="7" fill="#aab6d8" />
      <circle className="light" cx="214" cy="112" r="2.8" />
      <circle className="light" cx="226" cy="108" r="2.8" />
      <circle className="light" cx="236" cy="113" r="2.8" />
      <circle className="light" cx="156" cy="182" r="3.2" />
      <circle className="light" cx="238" cy="190" r="3.2" />
    </svg>
  );
}

export function MainMenu() {
  const { t } = useTranslation();
  const go = useApp((s) => s.go);

  return (
    <main className="menu">
      <PlanetArt />
      <h1>{t('app.title')}</h1>
      <p className="tagline">{t('menu.tagline')}</p>

      <div className="menu-buttons">
        <button type="button" className="menu-btn primary" onClick={() => go('campaign')}>
          <span className="menu-btn-text">
            <strong>{t('menu.campaign')}</strong>
            <small>{t('menu.campaignDesc')}</small>
          </span>
        </button>

        <button
          type="button"
          className="menu-btn primary"
          onClick={() => {
            openSandbox();
            go('sandbox');
          }}
        >
          <span className="menu-btn-text">
            <strong>{t('menu.sandbox')}</strong>
            <small>{t('menu.sandboxDesc')}</small>
          </span>
        </button>
      </div>
    </main>
  );
}

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { saveSettings } from './settings';
import { useApp } from './store/appStore';
import { CampaignMenu } from './ui/CampaignMenu';
import { MainMenu } from './ui/MainMenu';
import { Sandbox } from './ui/Sandbox';
import { SettingsDialog } from './ui/SettingsDialog';

export default function App() {
  const { t, i18n } = useTranslation();
  const screen = useApp((s) => s.screen);
  const language = useApp((s) => s.language);
  const viewMode = useApp((s) => s.viewMode);

  useEffect(() => {
    void i18n.changeLanguage(language);
    document.documentElement.lang = language;
  }, [language, i18n]);

  useEffect(() => {
    document.title = t('app.title');
  }, [t, language]);

  useEffect(() => {
    saveSettings({ language, viewMode });
  }, [language, viewMode]);

  return (
    <>
      {screen === 'menu' ? <MainMenu /> : screen === 'campaign' ? <CampaignMenu /> : <Sandbox />}
      <SettingsDialog />
    </>
  );
}

import React, { useEffect, useId, useState } from 'react';
import { ExternalLink, Monitor, Palette } from 'lucide-react';
import { loadThemePreference, setThemePreference } from '../theme/theme';
import { tvTextSizes } from '../lib/settings';

const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' };
const sizeLabels = { small: 'Small', medium: 'Medium', large: 'Large' };

function Segmented({ label, value, options, labels, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option} type="button" className="segment" aria-pressed={value === option} onClick={() => onChange(option)}>{labels[option]}</button>
      ))}
    </div>
  );
}

export function SettingsScreen({ settings, onChange, error }) {
  const startId = useId();
  const [theme, setTheme] = useState('system');
  useEffect(() => {
    let active = true;
    loadThemePreference().then((saved) => { if (active) setTheme(saved); });
    return () => { active = false; };
  }, []);
  const playerUrl = `${window.location.origin}${window.location.pathname}?view=player`;

  return (
    <section className="settings-screen" aria-labelledby="settings-title">
      <header className="topbar settings-topbar">
        <h1 id="settings-title" className="settings-title">Settings</h1>
        <a className="btn btn-secondary" href={playerUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open player view</a>
      </header>
      <div className="settings-body">
        <p className="settings-lead">How Tableforge looks on this device, and how the table display behaves.</p>
        {error && <p className="settings-error" role="alert">{error}</p>}
        <div className="settings-grid">
          <section className="settings-card" aria-labelledby="settings-appearance">
            <h2 id="settings-appearance" className="settings-card-title"><Palette size={16} aria-hidden="true" />Appearance</h2>
            <div className="settings-card-body">
              <div className="settings-row">
                <div>
                  Theme
                  <p className="settings-help">System follows this device's light or dark setting. The choice applies to this device only.</p>
                </div>
                <Segmented label="Theme" value={theme} options={['system', 'light', 'dark']} labels={themeLabels}
                  onChange={(next) => { setTheme(next); setThemePreference(next); }} />
              </div>
            </div>
          </section>
          <section className="settings-card" aria-labelledby="settings-player">
            <h2 id="settings-player" className="settings-card-title"><Monitor size={16} aria-hidden="true" />Player view</h2>
            <div className="settings-card-body">
              <div className="settings-row">
                <div>
                  TV text size
                  <p className="settings-help">Token name pills and the board title on the table display.</p>
                </div>
                <Segmented label="TV text size" value={settings.tvTextSize} options={tvTextSizes} labels={sizeLabels}
                  onChange={(tvTextSize) => onChange({ tvTextSize })} />
              </div>
              <label className="settings-row" htmlFor={startId}>
                <span>
                  Start in full screen
                  <small className="settings-help">Board only, edge to edge. The player window goes full screen on its first click or key press, because browsers only allow that after one.</small>
                </span>
                <input id={startId} className="toggle" type="checkbox" role="switch" checked={settings.startFullScreen}
                  onChange={(event) => onChange({ startFullScreen: event.target.checked })} />
              </label>
              <div>
                <span className="settings-label">Player view address</span>
                <p className="settings-address" aria-label="Player view address">{playerUrl}</p>
                <p className="settings-help">Open on the table TV. Add &amp;player=Name for per-player vision.</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}

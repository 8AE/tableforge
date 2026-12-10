import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Monitor, Palette } from 'lucide-react';
import { loadThemePreference, setThemePreference } from '../theme/theme';
import { copyText } from '../lib/copyText';
import { tvTextSizes } from '../lib/settings';

const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' };
const sizeLabels = { small: 'Small', medium: 'Medium', large: 'Large' };

function Segmented({ label, value, options, labels, onChange, busy }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option} type="button" className="segment" aria-pressed={value === option} aria-disabled={busy || undefined}
          onClick={() => { if (!busy) onChange(option); }}>{labels[option]}</button>
      ))}
    </div>
  );
}

export function SettingsScreen({ settings, onChange, error }) {
  const startId = useId();
  const startHelpId = useId();
  const addressId = useId();
  const addressHelpId = useId();
  const headingRef = useRef(null);
  const addressRef = useRef(null);
  const copyTimer = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [theme, setTheme] = useState(null);
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeError, setThemeError] = useState('');
  useEffect(() => {
    headingRef.current.focus();
    return () => window.clearTimeout(copyTimer.current);
  }, []);
  useEffect(() => {
    let active = true;
    loadThemePreference().then((saved) => { if (active) setTheme(saved); });
    return () => { active = false; };
  }, []);
  const playerUrl = `${window.location.origin}${window.location.pathname}?view=player`;

  async function copyAddress(event) {
    const button = event.currentTarget;
    const input = addressRef.current;
    const result = await copyText(playerUrl, { input });
    if (!button.isConnected) return;
    window.clearTimeout(copyTimer.current);
    setCopyStatus(result === 'copied' ? 'Copied' : 'Press Ctrl+C or ⌘C to copy');
    if (result === 'copied') {
      if (document.activeElement === input) button.focus();
      copyTimer.current = window.setTimeout(() => setCopyStatus(''), 2000);
    }
  }

  async function changeTheme(next) {
    setThemeSaving(true);
    setThemeError('');
    try {
      await setThemePreference(next);
      setTheme(next);
    } catch {
      setThemeError('The theme could not be saved. Try again.');
    } finally {
      setThemeSaving(false);
    }
  }

  return (
    <section className="settings-screen" aria-labelledby="settings-title">
      <header className="topbar settings-topbar">
        <h1 id="settings-title" className="settings-title" tabIndex={-1} ref={headingRef}>Settings</h1>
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
                  busy={theme === null || themeSaving} onChange={changeTheme} />
              </div>
              {themeError && <p className="settings-error" role="alert">{themeError}</p>}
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
                  <span id={`${startId}-label`}>Start in full screen</span>
                  <small className="settings-help" id={startHelpId}>Board only, edge to edge. The player window goes full screen on its first click or key press, because browsers only allow that after one.</small>
                </span>
                <input id={startId} className="toggle" type="checkbox" role="switch" checked={settings.startFullScreen}
                  aria-labelledby={`${startId}-label`} aria-describedby={startHelpId}
                  onChange={(event) => onChange({ startFullScreen: event.target.checked })} />
              </label>
              <div>
                <label className="settings-label" htmlFor={addressId}>Player view address</label>
                <div className="field settings-address">
                  <input id={addressId} type="text" readOnly value={playerUrl} ref={addressRef} aria-describedby={addressHelpId}
                    onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.currentTarget.select()} />
                  <button type="button" className="btn btn-icon btn-sm" aria-label="Copy player view address" onClick={copyAddress}>
                    {copyStatus === 'Copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  </button>
                </div>
                <p className="settings-help" id={addressHelpId}>Open on the table TV. Add &amp;player=Name for per-player vision.</p>
                <p className="settings-help settings-copy-status" aria-live="polite">{copyStatus}</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}

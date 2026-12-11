import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Info, Monitor, Palette, RefreshCw, Settings } from 'lucide-react';
import { useSystemReducedMotion } from '../hooks/useSpellMotion.js';
import { loadThemePreference, setThemePreference } from '../theme/theme';
import { copyText } from '../lib/copyText';
import { spellMotionChoices, tvTextSizes } from '../lib/settings';
import { Dialog, DialogHeader } from './Dialog';

const appVersion = __APP_VERSION__;
const gitCommit = __GIT_COMMIT__;

const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' };
const sizeLabels = { small: 'Small', medium: 'Medium', large: 'Large' };

function Segmented({ label, value, options, labels, onChange, busy, describedBy }) {
  return (
    <div className="segmented" role="group" aria-label={label} aria-describedby={describedBy}>
      {options.map((option) => (
        <button key={option} type="button" className="segment" aria-pressed={value === option} aria-disabled={busy || undefined}
          onClick={() => { if (!busy) onChange(option); }}>{labels[option]}</button>
      ))}
    </div>
  );
}

export function SettingsDialog({ settings, onChange, error, onClose, returnFocusTo, updates }) {
  const startId = useId();
  const startHelpId = useId();
  const addressId = useId();
  const addressHelpId = useId();
  const spellMotionHelpId = useId();
  const reducedMotion = useSystemReducedMotion();
  const showMotionHint = settings.spellMotion === 'full' && reducedMotion;
  const isChecking = updates?.state?.status === 'checking';
  const addressRef = useRef(null);
  const copyTimer = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [theme, setTheme] = useState(null);
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeError, setThemeError] = useState('');
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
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
    <Dialog className="settings-dialog" labelledBy="settings-title" onClose={onClose} returnFocusTo={returnFocusTo} dismissOnScrim>
      <DialogHeader title="Settings" titleId="settings-title" icon={<Settings size={20} />}
        caption="How Tableforge looks on this device, and how the table display behaves."
        closeLabel="Close settings" onClose={onClose} />
      {error && <p className="settings-error" role="alert">{error}</p>}
      <div className="settings-body">
        <section className="settings-group" aria-labelledby="settings-appearance">
          <div className="settings-group-head">
            <h3 id="settings-appearance" className="settings-group-title"><Palette size={16} aria-hidden="true" />Appearance</h3>
          </div>
          <div className="settings-group-body">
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
        <section className="settings-group" aria-labelledby="settings-player">
          <div className="settings-group-head">
            <h3 id="settings-player" className="settings-group-title"><Monitor size={16} aria-hidden="true" />Player view</h3>
            <a className="btn btn-secondary btn-sm" href={playerUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> Open player view</a>
          </div>
          <div className="settings-group-body">
            <div className="settings-row">
              <div>
                TV text size
                <p className="settings-help">Token name pills and the board title on the table display.</p>
              </div>
              <Segmented label="TV text size" value={settings.tvTextSize} options={tvTextSizes} labels={sizeLabels}
                onChange={(tvTextSize) => onChange({ tvTextSize })} />
            </div>
            <div>
              <div className="settings-row">
                <span>Spell animations</span>
                <Segmented describedBy={showMotionHint ? spellMotionHelpId : undefined} label="Spell animations"
                  value={settings.spellMotion} options={spellMotionChoices}
                  labels={{ auto: 'Auto', full: 'Full', 'low-power': 'Low power', reduced: 'Reduced' }}
                  onChange={(spellMotion) => onChange({ spellMotion })} />
              </div>
              {showMotionHint && <p className="settings-help" id={spellMotionHelpId}>Your system prefers reduced motion</p>}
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
        <section className="settings-group" aria-labelledby="settings-about">
          <div className="settings-group-head">
            <h3 id="settings-about" className="settings-group-title"><Info size={16} aria-hidden="true" />About</h3>
          </div>
          <div className="settings-group-body">
            <div className="settings-row settings-about-row">
              <div>Tableforge<p className="settings-help">Version {appVersion} · {gitCommit}</p></div>
              {updates?.supported && (
                <button type="button" className="btn btn-secondary btn-sm" aria-busy={isChecking || undefined}
                  onClick={() => { if (!isChecking) updates.check(); }}>
                  <RefreshCw size={14} aria-hidden="true" /> Check for updates
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </Dialog>
  );
}

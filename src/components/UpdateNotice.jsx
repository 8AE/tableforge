import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { formatBytes } from '../hooks/useDesktopUpdates';
import { getUpdateDismissDelay } from '../lib/updateDismissal';

export function useAutoDismiss(active, dismiss) {
  const [hovered, setHovered] = useState(false);
  const [focusedControl, setFocusedControl] = useState(null);
  const resumed = useRef(false);

  useEffect(() => {
    const paused = hovered || (focusedControl !== null && focusedControl === document.activeElement);
    if (!active) resumed.current = false;
    else if (paused) resumed.current = true;
    const delay = getUpdateDismissDelay(active, paused, resumed.current);
    if (delay === null) return undefined;
    const timer = window.setTimeout(dismiss, delay);
    return () => window.clearTimeout(timer);
  }, [active, hovered, focusedControl, dismiss]);

  return {
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
    onFocus: (event) => setFocusedControl(event.target),
    onBlur: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusedControl(null);
    },
  };
}

export function UpdateNotice({ updates }) {
  const { supported, state, install } = updates;
  const status = state?.status;
  const visible = status && status !== 'idle' && (supported || status === 'error');
  return (
    <div className="update-region" role="status" aria-live="polite" aria-atomic="false"
      onMouseDown={(event) => {
        if (document.activeElement?.closest('[aria-modal="true"]')) event.preventDefault();
      }}>
      {visible && !state.dismissed && <UpdateToast updates={updates} />}
      {visible && status === 'ready' && state.dismissed && (
        <button type="button" className="update-chip btn btn-secondary btn-sm" onClick={install} title="Restart Tableforge to finish installing the update">
          <RefreshCw size={14} /> Restart to install {state.version}
        </button>
      )}
    </div>
  );
}

function UpdateToast({ updates }) {
  const { state, install, dismiss, check, openReleasePage } = updates;
  const { status, version, currentVersion, percent, transferred, total, bytesPerSecond, message, mode } = state;
  const target = version ? `Tableforge ${version}` : 'The update';

  const interaction = useAutoDismiss(status === 'up-to-date', dismiss);

  let icon = <Loader2 size={18} className="update-spin" />;
  let title = '';
  let body = null;
  let actions = null;
  let tone = '';

  const closeButton = (
    <button type="button" className="btn btn-icon btn-sm update-close" onClick={dismiss} aria-label="Dismiss update message" title="Dismiss">
      <X size={16} />
    </button>
  );

  if (status === 'checking') {
    title = 'Checking for updates…';
    body = <p>You are on version {currentVersion}.</p>;
  } else if (status === 'up-to-date') {
    icon = <CheckCircle2 size={18} />;
    tone = ' update-ok';
    title = 'Tableforge is up to date';
    body = <p>You are on the newest version, {currentVersion}.</p>;
  } else if (status === 'available' && mode === 'manual') {
    icon = <Download size={18} />;
    title = `${target} is available`;
    body = (
      <>
        <p>You are on {currentVersion}.</p>
        <p className="update-note">{message || 'This build cannot update itself.'} Download the new version from the release page.</p>
      </>
    );
    actions = (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={openReleasePage}><ExternalLink size={14} /> Open release page</button>
        <button type="button" className="btn btn-sm" onClick={dismiss}>Later</button>
      </>
    );
  } else if (status === 'available') {
    icon = <Download size={18} />;
    title = `Update available: ${target}`;
    body = <p>You are on {currentVersion}. Starting the download…</p>;
  } else if (status === 'downloading') {
    icon = <Download size={18} />;
    title = `Downloading ${target}`;
    const rounded = Math.round(percent);
    body = (
      <>
        <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rounded} aria-label="Update download progress">
          <span style={{ width: `${percent}%` }} />
        </div>
        <p className="update-meta">
          {rounded}%{total > 0 ? ` · ${formatBytes(transferred)} of ${formatBytes(total)}` : ''}{bytesPerSecond > 0 ? ` · ${formatBytes(bytesPerSecond)}/s` : ''}
        </p>
        <p className="update-note">Keep playing. Nothing restarts until you say so.</p>
      </>
    );
  } else if (status === 'ready') {
    icon = <CheckCircle2 size={18} />;
    tone = ' update-ok';
    title = `${target} is ready to install`;
    body = <p>Tableforge will restart to finish. Your campaigns are kept. The update also installs the next time you quit.</p>;
    actions = (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={install}><RefreshCw size={14} /> Restart to install</button>
        <button type="button" className="btn btn-sm" onClick={dismiss}>Later</button>
      </>
    );
  } else if (status === 'installing') {
    title = `Installing ${target}…`;
    body = <p>Tableforge is closing and will reopen on the new version.</p>;
  } else if (status === 'error' && mode === 'disabled') {
    icon = <TriangleAlert size={18} />;
    tone = ' update-warn';
    title = 'Updates are turned off';
    body = <p>{message || 'Updates are disabled in this build.'}</p>;
  } else if (status === 'error' && version) {
    icon = <TriangleAlert size={18} />;
    tone = ' update-warn';
    title = 'Update needs a manual install';
    body = <p>{message}</p>;
    actions = (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={openReleasePage}><ExternalLink size={14} /> Open release page</button>
        <button type="button" className="btn btn-sm" onClick={dismiss}>Dismiss</button>
      </>
    );
  } else if (status === 'error') {
    icon = <TriangleAlert size={18} />;
    tone = ' update-bad';
    title = 'Update check failed';
    body = <p>{message || "Couldn't check for updates. Tableforge could not reach GitHub. Check your internet connection."}</p>;
    actions = <button type="button" className="btn btn-secondary btn-sm" onClick={check}><RefreshCw size={14} aria-hidden="true" /> Try again</button>;
  } else {
    return null;
  }

  return (
    <aside className={`update-notice${tone}`} aria-label="Tableforge update" {...interaction}>
      <span className="update-icon" aria-hidden="true">{icon}</span>
      <div className="update-content">
        <strong className="update-title">{title}</strong>
        {body}
        {actions && <div className="update-actions">{actions}</div>}
      </div>
      {status !== 'installing' && status !== 'downloading' && closeButton}
    </aside>
  );
}

import React from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { formatBytes } from '../hooks/useDesktopUpdates';

// Non-blocking update card for the desktop app. It never covers the board
// controls, never takes focus, and nothing restarts until the user clicks.
export function UpdateNotice({ updates }) {
  const { supported, state, install, dismiss, openReleasePage } = updates;
  if (!state) return null;
  // When updates are off (development build, TABLEFORGE_DISABLE_UPDATES) nothing
  // shows, except the answer to a check the user asked for from the Help menu.
  if (!supported && state.status !== 'error') return null;

  const { status, version, currentVersion, percent, transferred, total, bytesPerSecond, message, mode } = state;
  const target = version ? `Tableforge ${version}` : 'The update';

  if (status === 'idle') return null;

  if (status === 'ready' && state.dismissed) {
    return (
      <button type="button" className="update-chip btn btn-secondary btn-sm" onClick={install} title="Restart Tableforge to finish installing the update">
        <RefreshCw size={14} /> Restart to install {version}
      </button>
    );
  }
  if (state.dismissed) return null;

  let icon = <Loader2 size={18} className="update-spin" />;
  let title = '';
  let body = null;
  let actions = null;
  let tone = 'info';
  let statusTag;

  const closeButton = (
    <button type="button" className="btn btn-icon btn-sm" onClick={dismiss} aria-label="Dismiss update message" title="Dismiss">
      <X size={16} />
    </button>
  );

  if (status === 'checking') {
    title = 'Checking for updates…';
    body = <p>You are on version {currentVersion}.</p>;
  } else if (status === 'up-to-date') {
    icon = <CheckCircle2 size={18} />;
    tone = 'ok';
    title = 'Tableforge is up to date';
    statusTag = 'tag-ok';
    body = <p>You are on the newest version, {currentVersion}.</p>;
  } else if (status === 'available' && mode === 'manual') {
    icon = <Download size={18} />;
    title = `${target} is available`;
    statusTag = 'tag-warn';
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
    tone = 'ok';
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
    tone = 'warn';
    title = 'Updates are turned off';
    body = <p>{message || 'Updates are disabled in this build.'}</p>;
  } else if (status === 'error') {
    icon = <TriangleAlert size={18} />;
    tone = 'warn';
    title = version ? 'Update needs a manual install' : 'Update check failed';
    statusTag = version ? 'tag-warn' : 'tag-bad';
    body = <p>{message}</p>;
    actions = (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={openReleasePage}><ExternalLink size={14} /> Open release page</button>
        <button type="button" className="btn btn-sm" onClick={dismiss}>Dismiss</button>
      </>
    );
  } else {
    return null;
  }

  const canClose = status !== 'installing';
  return (
    <aside className={`update-notice update-${tone}`} aria-label="Tableforge update">
      <span className="update-icon">{icon}</span>
      <div className="update-content">
        <strong className={statusTag ? `tag ${statusTag}` : undefined} role="status" aria-live="polite">{title}</strong>
        {body}
        {actions && <div className="update-actions">{actions}</div>}
      </div>
      {canClose && status !== 'downloading' && closeButton}
    </aside>
  );
}

import React, { useRef, useState } from 'react';
import { Check, EllipsisVertical, Image, Pencil, Trash2, Tv, Upload } from 'lucide-react';
import { normalizeTvStage } from '../lib/board.js';
import { prepareUploadedImage } from '../lib/canvasImage.js';
import { requestImportJson } from '../lib/importErrors.js';
import { dismissHandout, pushHandout } from '../lib/projectSync.js';
import { ActionMenu } from './ActionMenu.jsx';
import { Dialog, DialogHeader } from './Dialog.jsx';
import { NoticeContent } from './EndedSpellNotices.jsx';

const unsupported = "That file type isn't supported. Use PNG, JPEG or WebP.";
const formats = ['image/png', 'image/jpeg', 'image/webp'];

// Keep the last deleted file available for undo even after the library closes.
export function Handouts({ open, ...props }) {
  const [deleted, setDeleted] = useState(null);
  const [restoring, setRestoring] = useState(false);
  const restore = async () => {
    setRestoring(true);
    try {
      await props.upload(deleted.file, 'handout', deleted.name);
      setDeleted(null);
    } catch {
      setDeleted({ ...deleted, failed: true });
    } finally {
      setRestoring(false);
    }
  };
  const toast = deleted && <div className="update-region" aria-live="polite">
    {deleted && <div className="spell-notice-region"><div className="spell-notice-card">
      <NoticeContent icon={Trash2} title={deleted.failed ? 'Could not restore handout' : 'Handout deleted'}
        action={deleted.failed ? 'Retry' : 'Undo'} onRemove={!restoring && restore}
        onDismiss={!restoring && (() => setDeleted(null))} />
    </div></div>}
  </div>;
  return open ? <HandoutDialog {...props} onDeleted={setDeleted} restoring={restoring}>{toast}</HandoutDialog> : toast;
}

function HandoutDialog({ projectId, images, stage, setState, upload, setAssets, onDeleted, onClose, restoring, children }) {
  const [selected, setSelected] = useState(stage.handout.assetId);
  const [caption, setCaption] = useState(stage.handout.caption);
  const [confirm, setConfirm] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const input = useRef(null);
  const busy = pending || restoring;
  const active = stage.mode === 'handout';
  const chosen = images.find(({ id }) => id === selected);
  const endpoint = (asset) => `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(asset.id)}`;

  const add = async (file) => {
    if (!file || busy) return;
    if (!formats.includes(file.type) || !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      setError({ message: unsupported });
      return;
    }
    setPending(true);
    setError(null);
    try {
      const image = await prepareUploadedImage(file, 2560, { keepOriginal: true });
      const asset = await upload(image, 'handout');
      setSelected(asset.id);
    } catch (failure) {
      setError(failure.code === 'ASSET_UNSUPPORTED_FORMAT' ? { message: unsupported }
        : { message: `Couldn't upload ${file.name}. Try again.`, file });
    } finally {
      setPending(false);
    }
  };

  const rename = async (asset, name) => {
    if (!name.trim() || busy) return;
    setPending(true);
    setError(null);
    try {
      const result = await requestImportJson(endpoint(asset), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      });
      setAssets(result.assets);
      setEditing(null);
    } catch (failure) {
      setError({ message: failure.message });
    } finally {
      setPending(false);
    }
  };

  const remove = async (asset, confirmed = false) => {
    if (busy) return;
    const shown = stage[stage.mode]?.assetId === asset.id;
    if (shown && !confirmed) {
      setConfirm(asset);
      return;
    }
    setPending(true);
    setError(null);
    try {
      let file;
      if (!shown) {
        const response = await fetch(asset.path);
        if (!response.ok) throw new Error('Could not save a copy for undo. Try again.');
        file = new File([await response.blob()], asset.originalName, { type: asset.mimeType });
      }
      const { assets } = await requestImportJson(endpoint(asset), { method: 'DELETE' });
      setAssets(assets);
      if (selected === asset.id) setSelected(null);
      setState((current) => {
        const { splash, handout } = current.tvStage;
        if (splash.assetId !== asset.id && handout.assetId !== asset.id) return current;
        return { ...current, tvStage: normalizeTvStage(current.tvStage, assets) };
      }, { skipHistory: true });
      if (file) onDeleted({ file, name: asset.name });
    } catch (failure) {
      setError({ message: failure.message });
    } finally {
      setConfirm(null);
      setPending(false);
    }
  };

  if (confirm) {
    const cancel = () => setConfirm(null);
    return <Dialog key="confirm" className="handout-dialog" labelledBy="delete-handout" busy={busy} onClose={cancel}>
      <DialogHeader title="Delete this handout?" titleId="delete-handout" closeLabel="Cancel deletion" closeDisabled={busy} onClose={cancel} />
      <div className="dialog-body">It is on the TV now. The TV will return to the board.</div>
      <footer className="dialog-footer">
        <button className="btn btn-secondary" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
        <button className="btn btn-danger-solid" disabled={busy} onClick={() => remove(confirm, true)}>Delete</button>
      </footer>
    </Dialog>;
  }

  return <Dialog className="handout-dialog" labelledBy="handouts-title" busy={busy} onClose={onClose} dismissOnScrim>
    <DialogHeader title="Handouts" titleId="handouts-title" icon={<Image size={20} />}
      closeLabel="Close handouts" closeDisabled={busy} onClose={onClose} />
    <div className="dialog-body">
      <div className="handout-uploads">
        <button className="btn btn-secondary" disabled={busy} onClick={() => input.current.click()}><Upload size={16} />Upload</button>
        <input type="file" ref={input} hidden accept={formats.join(',')} onChange={({ target }) => {
          add(target.files[0]);
          target.value = '';
        }} />
        <span>{images.length} {images.length === 1 ? 'image' : 'images'}</span>
      </div>
      {error && <div className="handout-error" role="alert">{error.message}
        {error.file && <button className="btn btn-secondary btn-sm" onClick={() => add(error.file)}>Retry</button>}
      </div>}
      {images.length ? <div className="handout-grid" role="radiogroup" aria-label="Handouts" inert={busy}>
        {images.map((asset, index) => <HandoutTile key={asset.id} asset={asset} checked={chosen === asset}
          tabStop={chosen ? chosen === asset : index === 0} select={() => setSelected(asset.id)}
          editing={editing === asset.id} edit={(start) => setEditing(start ? asset.id : null)}
          rename={(name) => rename(asset, name)} remove={() => remove(asset)} />)}
      </div> : <div className="handout-empty">
        <button className="handout-thumb" disabled={busy} aria-label="Upload a handout" onClick={() => input.current.click()}><Upload size={22} /></button>
        <p>No handouts yet. PNG, JPEG or WebP, up to 2560 px on the long edge.</p>
      </div>}
      <label className="handout-caption-field">
        <span>Caption<small aria-hidden="true">{caption.length} / 200</small></span>
        <input className="field" placeholder="Optional caption" maxLength={200} value={caption}
          onChange={({ target }) => setCaption(target.value)} />
      </label>
    </div>
    <footer className="dialog-footer">
      {active && <button className="btn handout-dismiss" disabled={busy} onClick={() => {
        dismissHandout(setState);
        onClose();
      }}>Dismiss handout</button>}
      <button className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={!chosen || busy} onClick={() => {
        pushHandout(setState, chosen.id, caption);
        onClose();
      }}><Tv size={16} />{active ? 'Update TV' : 'Show on TV'}</button>
    </footer>
    {children}
  </Dialog>;
}

function HandoutTile({ asset, checked, tabStop, select, editing, edit, rename, remove }) {
  const move = (event) => {
    const grid = event.currentTarget.closest('[role=radiogroup]');
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!step) return;
    event.preventDefault();
    const radios = [...grid.querySelectorAll('[role=radio]')];
    const next = radios[(radios.indexOf(event.currentTarget) + step + radios.length) % radios.length];
    next.focus();
    next.click();
  };
  return <div className="handout-tile">
    <div className="handout-picture">
      <button className="handout-thumb" role="radio" aria-label={asset.name} aria-checked={checked}
        tabIndex={tabStop ? 0 : -1} onClick={select} onKeyDown={move}>
        <img src={asset.thumbnail || asset.path} alt="" loading="lazy" onError={({ currentTarget }) => {
          if (currentTarget.getAttribute('src') !== asset.path) currentTarget.src = asset.path;
        }} />
        {checked && <span><Check size={15} /></span>}
      </button>
      <ActionMenu label={`Actions for ${asset.name}`} className="handout-more"
        items={[[ 'Rename', () => edit(true), Pencil ], [ 'Delete', remove, Trash2 ]]}>
        <EllipsisVertical size={16} />
      </ActionMenu>
    </div>
    {editing ? <input className="field" aria-label="Handout name" autoFocus maxLength={120} defaultValue={asset.name}
      onFocus={({ target }) => target.select()} onKeyDown={(event) => {
        if (event.key === 'Enter') rename(event.target.value);
        if (event.key === 'Escape') { event.preventDefault(); edit(false); }
      }} /> : <span title={asset.name}>{asset.name}</span>}
  </div>;
}

import React, { useLayoutEffect, useRef, useState } from 'react';
import { EyeOff, Swords, Upload } from 'lucide-react';
import { useImportAttempt } from '../hooks/useImportAttempt.js';
import { uid } from '../lib/board.js';
import { importedHp, matchInitiative, MAX_SAVE_BYTES, parseInitiative } from '../lib/fiveEToolsInitiative.js';
import { initiativeTemplates } from '../lib/fiveEToolsMonsters.js';
import { useFileDrop } from '../lib/useFileDrop.js';
import { conditionIcons } from './conditionIcons.js';
import { Dialog, DialogHeader } from './Dialog.jsx';
import { NoticeContent } from './EndedSpellNotices.jsx';
import { ImportFeedback } from './ImportFeedback.jsx';
import { TokenAvatar } from './TokenAvatar.jsx';
import { useAutoDismiss } from './UpdateNotice.jsx';

export function InitiativeNotice({ summary, onDismiss }) {
  const interaction = useAutoDismiss(true, onDismiss);
  return <div className="spell-notice-card toast warn" {...interaction}>
    <NoticeContent title={summary} icon={Swords} onDismiss={onDismiss} />
  </div>;
}

function Segments({ labels, value, onChange, disabled }) {
  return <div className="segmented">
    {labels.map((label) => <button className="segment" key={label} disabled={disabled}
      aria-pressed={value === label} onClick={() => onChange(label)}>{label}</button>)}
  </div>;
}

function autoChoices(tracker, tokens) {
  return matchInitiative(tracker.rows, tokens).map((id) => id ? 'token:' + id : 'spawn');
}

function Preview({ tracker, tokens, choices, onChange, disabled }) {
  const matched = new Map(tokens.map((token) => ['token:' + token.id, token]));
  const select = (index, value) => {
    // A manual selection takes precedence over an earlier match.
    onChange(choices.map((choice, i) => {
      if (i === index) return value;
      return value.startsWith('token:') && choice === value ? 'spawn' : choice;
    }));
  };
  return <>
    <div className="initiative-table">
      <table aria-label="Initiative preview">
        <thead><tr><th>Name</th><th>Init</th><th>HP</th><th>Conditions</th><th>Match</th></tr></thead>
        <tbody>{tracker.rows.map((row, i) => {
          const token = matched.get(choices[i]);
          const hp = importedHp(row, token);
          const conditions = [...row.conditions];
          if (row.invisible) conditions.push('invisible');
          if (row.exhausted) conditions.push('exhaustion');
          return <tr key={i}>
            <td><div className="initiative-name">
              <TokenAvatar {...token} label={row.name} color={token?.color || '#df5d52'} size={24} badge={false} />
              <span title={row.name}>{row.name}</span>
              {row.hidden && <EyeOff size={14} aria-label="Hidden from players" />}
            </div></td>
            <td>{row.initiative ?? '-'}</td>
            <td>{hp ? `${hp.cur}/${hp.max}` : '-'}</td>
            <td title={conditions.join(', ')}>{conditions.map((id) => {
              const Icon = conditionIcons[id];
              return <Icon key={id} size={14} aria-label={id} />;
            })}</td>
            <td><select disabled={disabled} aria-label={`Match for ${row.name}`}
              value={choices[i]} onChange={({ target }) => select(i, target.value)}>
              <optgroup label="Unmatched">
                <option value="spawn">Unmatched · Spawn token</option>
                <option value="only">Unmatched · Tracker only</option>
              </optgroup>
              {tokens.map(({ id, label }) => <option key={id} value={'token:' + id}>Matched: {label}</option>)}
            </select></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!!tracker.skipped.length && <p className="dialog-note">Skipped conditions: {tracker.skipped.join(', ')}.</p>}
  </>;
}

export function InitiativeImportDialog({ board, baseUrl, onClose, onImport }) {
  const [source, setSource] = useState('Upload file');
  const [json, setJson] = useState('');
  const [trackers, setTrackers] = useState([]);
  const [selected, setSelected] = useState(0);
  const [choices, setChoices] = useState(null);
  const [mode, setMode] = useState('Replace');
  const file = useRef(null);
  const cancel = useRef(null);
  const attempts = useImportAttempt();
  const busy = attempts.feedback?.status === 'pending';
  const tracker = trackers[selected];
  const danger = choices && mode === 'Replace' && board.combat.active;
  const content = useRef(null);
  const step = choices ? 'preview' : tracker ? 'picker' : 'source';
  const previousStep = useRef(step);
  useLayoutEffect(() => {
    // Leave initial focus to Dialog. Keep it inside when a step removes its trigger.
    if (previousStep.current === step) return;
    previousStep.current = step;
    content.current.querySelector('input:checked, select, button')?.focus();
  }, [step]);

  const read = async (upload) => {
    const attempt = attempts.begin('Reading tracker');
    try {
      if (upload?.size > MAX_SAVE_BYTES) throw new Error('Choose a save under 5 MB.');
      const result = parseInitiative(upload ? await upload.text() : json);
      if (!attempts.isCurrent(attempt)) return;
      setTrackers(result);
      setSelected(0);
      if (result.length === 1) setChoices(autoChoices(result[0], board.tokens));
      attempts.clear();
    } catch (error) { attempts.fail(attempt, error); }
  };
  const drop = useFileDrop((files) => files[0] && read(files[0]), busy);
  const back = () => {
    attempts.clear();
    if (!choices || trackers.length === 1) setTrackers([]);
    setChoices(null);
  };
  const submit = async () => {
    if (!tracker) return read();
    if (!choices) return setChoices(autoChoices(tracker, board.tokens));
    cancel.current.focus();
    const attempt = attempts.begin('Importing combatants');
    const templates = await initiativeTemplates(tracker.rows.map((row, i) => choices[i] === 'spawn' ? row : null),
      baseUrl, attempt.controller.signal);
    if (!attempts.isCurrent(attempt)) return;
    const plan = choices.map((value, i) => {
      if (value.startsWith('token:')) return { tokenId: value.slice(6) };
      if (value === 'only') return { id: uid('combatant'), trackerOnly: true };
      return { id: uid('token'), template: templates[i] };
    });
    try { onImport(tracker, plan, mode.toLowerCase()); }
    catch (error) { attempts.fail(attempt, error); }
  };
  const count = tracker?.rows.length;
  return <Dialog labelledBy="initiative-title" className="initiative-dialog" onClose={onClose}>
    <DialogHeader title="Import from 5e.tools" titleId="initiative-title" closeLabel="Close import" onClose={onClose} />
    <div className="dialog-body" ref={content}>
      {!tracker ? <>
        <Segments labels={['Upload file', 'Paste JSON']} value={source} disabled={busy}
          onChange={(value) => { attempts.clear(); setSource(value); }} />
        {source === 'Upload file' ? <>
          <input ref={file} type="file" hidden onChange={({ target }) => {
            if (target.files[0]) read(target.files[0]);
            target.value = '';
          }} />
          <button className="btn initiative-drop" {...drop} disabled={busy} onClick={() => file.current.click()}>
            <Upload size={18} />Drop a DM Screen save here or choose a file
          </button>
          <p className="dialog-note">In the 5e.tools DM Screen menu, choose Save State to File.</p>
        </> : <textarea rows={8} aria-label="Paste JSON" value={json}
          onChange={({ target }) => { attempts.clear(); setJson(target.value); }} />}
      </> : !choices ? <>
        <strong>Choose an Initiative Tracker</strong>
        {trackers.map(({ rows }, i) => <label key={i} className="initiative-picker">
          <input type="radio" name="tracker" checked={selected === i} onChange={() => setSelected(i)} />
          {rows.length} creature{rows.length === 1 ? '' : 's'}: {rows.slice(0, 3).map((row) => row.name).join(', ')}{rows.length > 3 && ', …'}
        </label>)}
      </> : <>
        <strong>Preview · Round {tracker.round}</strong>
        <Preview tracker={tracker} tokens={board.tokens} choices={choices} onChange={setChoices} disabled={busy} />
        <Segments labels={['Replace', 'Merge']} value={mode} onChange={setMode} disabled={busy} />
        {danger && <p className="dialog-note">Replace the current turn order? Board tokens stay in place.</p>}
        {!count && <p>This tracker has no combatants.</p>}
      </>}
      <ImportFeedback feedback={attempts.feedback} />
    </div>
    <footer className="dialog-footer">
      {tracker && <button className="btn" disabled={busy} onClick={back}>Back</button>}
      <button className="btn btn-secondary" ref={cancel} onClick={onClose}>Cancel</button>
      {(tracker || source === 'Paste JSON') && <button className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
        disabled={busy || (choices ? !count : !tracker && !json.trim())} onClick={submit}>
        {!choices ? 'Preview' : danger ? 'Replace combat' : `Import ${count} combatant${count === 1 ? '' : 's'}`}
      </button>}
    </footer>
  </Dialog>;
}

import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Copy, Image, Images, Pencil, Plus, RotateCw, Search, Trash2, X } from 'lucide-react';
import { areTokenAndBoardCompatible, incompatibleTokenGridMessage, isHexBoard } from '../lib/board';

import { fetchFiveEToolsMonsterFromUrl, searchFiveEToolsMonsters, searchOpen5eMonsters, monsterResultToLibraryToken } from '../lib/fiveEToolsMonsters';
import { ImportError } from '../lib/importErrors';
import { useImportAttempt } from '../hooks/useImportAttempt';
import { ImportFeedback } from './ImportFeedback';
import { describeSenses } from '../lib/lighting5e';
import { SenseFields } from './LightingControls';
import { layerLabel, TokenAvatar } from './TokenAvatar';

const typeColors = {
  aberration: '#8b5cf6',
  beast: '#36d399',
  celestial: '#f2c94c',
  construct: '#94a3b8',
  dragon: '#df5d52',
  elemental: '#38bdf8',
  fey: '#ec4899',
  fiend: '#ef4444',
  giant: '#f97316',
  humanoid: '#3ea7ff',
  monstrosity: '#a855f7',
  ooze: '#84cc16',
  plant: '#22c55e',
  undead: '#64748b',
};

function monsterTypeColor(type) {
  return typeColors[String(type || '').toLowerCase()] || '#df5d52';
}

function metaLine(meta, short = false) {
  if (!meta) return '';
  return [
    meta.cr !== undefined && meta.cr !== '' ? `CR ${meta.cr}` : '',
    meta.type,
    meta.sizeName,
    ...(short ? [] : [meta.ac ? `AC ${meta.ac}` : '', meta.hp ? `HP ${meta.hp}` : '', meta.source]),
  ].filter(Boolean).join(' · ');
}

function tokenKindText(token) {
  if (token.tokenKind === 'hex50') return '50 ft hex';
  if (token.tokenKind === 'vehicle') return `Vehicle · ${token.vehicle?.width || 1} x ${token.vehicle?.height || 1} cells`;
  return `${token.size} x ${token.size} cells`;
}

function LayerTag({ layer }) {
  return <span className={`tag tag-${layer === 'dm' ? 'dm' : 'player'}`}>{layerLabel(layer)}</span>;
}

function DialogHeader({ title, caption, children, closeLabel, onClose }) {
  return (
    <header className="tokenlib-header">
      <div className="tokenlib-title">
        <h2>{title}</h2>
        <p>{caption}</p>
      </div>
      {children}
      <button type="button" className="btn btn-icon" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={18} /></button>
    </header>
  );
}

function ImagePickerRow({ token, imageAssets, isUploadingAsset, onUploadImage, onApplyImage }) {
  const isVehicle = token.tokenKind === 'vehicle';
  return (
    <div className="tokenlib-image">
      <span className="tokenlib-label">{isVehicle ? 'Vehicle background' : 'Token image'}</span>
      {token.image && (
        <div className="selected-asset-row">
          <img decoding="async" src={token.image} alt="" />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onApplyImage('')}>Clear token image</button>
        </div>
      )}
      <div className="tokenlib-image-actions">
        <label className="inspector-file-button btn btn-secondary btn-sm">
          <Image size={15} />
          {isUploadingAsset ? 'Uploading image...' : isVehicle ? 'Vehicle background' : token.tokenKind === 'hex50' ? '50 ft token image' : 'Token image'}
          <input type="file" accept="image/*" onChange={(event) => onUploadImage(event, (asset) => onApplyImage(asset.path, asset.thumbnail))} />
        </label>
        {imageAssets.length > 0 && (
          <details className="asset-picker">
            <summary className="btn btn-secondary btn-sm"><Images size={15} /> Pick from project assets</summary>
            <div className="asset-picker-grid">
              {imageAssets.map((asset) => (
                <button type="button" key={asset.id} title={`Use ${asset.name}`} onClick={() => onApplyImage(asset.path, asset.thumbnail)}>
                  <img decoding="async" loading="lazy" src={asset.thumbnail || asset.path} onError={(event) => { if (event.currentTarget.getAttribute('src') !== asset.path) event.currentTarget.src = asset.path; }} alt="" />
                  <span>{asset.name}</span>
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function ColorAndSize({ color, size, sizeDisabled, onColor, onSize }) {
  const safeColor = typeof color === 'string' && /^#[\da-f]{6}$/i.test(color) ? color : '#000000';
  return (
    <div className="split">
      <label>
        Color
        <span className="field inspector-color">
          <input type="color" value={safeColor} onChange={(event) => onColor(event.target.value)} />
          <span aria-hidden="true">{safeColor.toUpperCase()}</span>
        </span>
      </label>
      <label>
        Size
        <span className="field">
          <input type="number" min="1" max="6" value={size} onChange={(event) => onSize(Number(event.target.value))} disabled={sizeDisabled} />
          <span className="field-unit" aria-hidden="true">cells</span>
        </span>
      </label>
    </div>
  );
}

function VehicleEditor({ vehicle = {}, onChange, rotateTitle }) {
  return (
    <div className="vehicle-editor">
      <div className="split">
        <label>
          Grid width
          <input type="number" min="1" max="30" value={vehicle.width || 1} onChange={(event) => onChange({ ...vehicle, width: Number(event.target.value) || 1 })} />
        </label>
        <label>
          Grid height
          <input type="number" min="1" max="30" value={vehicle.height || 1} onChange={(event) => onChange({ ...vehicle, height: Number(event.target.value) || 1 })} />
        </label>
      </div>
      <button type="button" className="btn btn-secondary btn-sm" title={rotateTitle} onClick={() => onChange({ ...vehicle, rotation: (((vehicle.rotation || 0) + 90) % 360) })}>
        <RotateCw size={15} /> Rotate {vehicle.rotation || 0} degrees
      </button>
    </div>
  );
}

function TokenEditPanel({ token, imageAssets, isUploadingAsset, onUploadImage, onUpdate, onDelete, onDone, panelRef }) {
  return (
    <aside ref={panelRef} className="tokenlib-panel" aria-label={`Edit ${token.label || 'token'}`}>
      <div className="tokenlib-panel-scroll">
        <p className="tokenlib-eyebrow">Edit token</p>
        <div className="tokenlib-who">
          <TokenAvatar label={token.label} color={token.color} image={token.image} thumbnail={token.thumbnail} layer={token.layer} size={64} />
          <div>
            <strong>{token.label || 'Unnamed token'}</strong>
            <small>{metaLine(token.meta, true) || tokenKindText(token)}</small>
          </div>
        </div>
        <label>
          Name
          <input value={token.label} onChange={(event) => onUpdate({ label: event.target.value })} />
        </label>
        <ColorAndSize color={token.color} size={token.tokenKind === 'hex50' ? 1 : token.size}
          sizeDisabled={token.tokenKind === 'hex50' || token.tokenKind === 'vehicle'}
          onColor={(color) => onUpdate({ color })} onSize={(size) => onUpdate({ size })} />
        {token.tokenKind === 'hex50' && <p className="empty-note">50 ft hex token · import onto 50 ft hex boards only</p>}
        {token.tokenKind === 'vehicle' && (
          <VehicleEditor vehicle={token.vehicle} rotateTitle="Rotate this vehicle token 90 degrees" onChange={(vehicle) => onUpdate({ vehicle })} />
        )}
        <label>
          Layer
          <select value={token.layer} onChange={(event) => onUpdate({ layer: event.target.value })}>
            <option value="player">Player</option>
            <option value="dm">DM</option>
          </select>
        </label>
        <ImagePickerRow
          token={token}
          imageAssets={imageAssets}
          isUploadingAsset={isUploadingAsset}
          onUploadImage={onUploadImage}
          onApplyImage={(path, thumbnail = '') => onUpdate(token.tokenKind === 'vehicle'
            ? { image: path, thumbnail, vehicle: { ...(token.vehicle || {}), backgroundImage: path } }
            : { image: path, thumbnail })}
        />
        <SenseFields token={token} onUpdate={onUpdate} />
        <p className="tokenlib-note">Library token settings apply to future imports.</p>
      </div>
      <footer className="tokenlib-footer tokenlib-panel-footer">
        <button type="button" className="btn btn-danger" title="Remove this token from the library" onClick={onDelete}><Trash2 size={16} /> Delete</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>Done</button>
      </footer>
    </aside>
  );
}

const tabs = [['saved', 'Saved Tokens'], ['search', 'Find Monsters']];

// Keep in step with the overlay breakpoint in tokenLibrary.css.
const PANEL_OVERLAY_QUERY = '(max-width: 960px)';

function useMediaQuery(query) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function TokenLibraryModal({
  mode = 'manage',
  board,
  tokenLibrary,
  selectedToken,
  onSaveSelectedToken,
  fiveEToolsBaseUrl,
  onChangeFiveEToolsBaseUrl,
  imageAssets,
  isUploadingAsset,
  onUploadImage,
  onImportToken,
  onUpdateToken,
  onDeleteToken,
  onAddLibraryToken,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState(mode === 'create' ? 'search' : 'saved');
  const [librarySearch, setLibrarySearch] = useState('');
  // Inputs take focus when the dialog opens or the search method changes, but not when the tab changes,
  // so arrow-key tab switching keeps focus on the tab.
  const [focusInput, setFocusInput] = useState(true);
  const [editingTokenId, setEditingTokenId] = useState(null);
  const [source, setSource] = useState('5etools');
  const [importMethod, setImportMethod] = useState('search');
  const [creatureUrl, setCreatureUrl] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const searchAttempts = useImportAttempt();
  const saveAttempts = useImportAttempt();
  const [savingKey, setSavingKey] = useState(null);
  const [previewErrors, setPreviewErrors] = useState(() => new Set());
  const [isSearching, setIsSearching] = useState(false);
  const [savedKeys, setSavedKeys] = useState(() => new Set());
  const tabIds = useId();
  const tabRefs = useRef({});
  const isManaging = mode === 'manage';
  const editingToken = isManaging ? tokenLibrary.find((token) => token.id === editingTokenId) || null : null;
  // At the overlay width the edit panel covers the table, so it takes focus,
  // the table goes inert, and closing returns focus to that row's Edit button.
  const panelCoversTable = useMediaQuery(PANEL_OVERLAY_QUERY) && Boolean(editingToken);
  const panelRef = useRef(null);
  const returnFocusTo = useRef(null);
  const closeEditor = () => {
    returnFocusTo.current = editingTokenId;
    setEditingTokenId(null);
  };
  useEffect(() => {
    if (panelCoversTable) panelRef.current?.querySelector('input, select, button')?.focus();
  }, [panelCoversTable, editingTokenId]);
  useEffect(() => {
    if (editingToken || !returnFocusTo.current) return;
    const id = returnFocusTo.current;
    returnFocusTo.current = null;
    document.querySelector(`.tokenlib-table tr[data-token-id="${CSS.escape(id)}"] .tokenlib-edit`)?.focus();
  }, [editingToken]);
  const isPlacing = mode === 'pick' || mode === 'create';
  const isDirectUrl = source === '5etools' && importMethod === 'url';
  const findSavedResult = (result) => tokenLibrary.find((token) => token.meta?.importKey === result.key || (token.label === result.name && token.meta?.source === result.source && token.meta?.origin === result.origin));

  useEffect(() => {
    if (!editingToken) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      returnFocusTo.current = editingToken.id;
      setEditingTokenId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editingToken]);

  const searchText = librarySearch.trim().toLowerCase();
  const filteredTokens = tokenLibrary.filter((token) => {
    if (!searchText) return true;
    return [token.label, token.meta?.type, token.meta?.source, token.meta?.cr ? `cr ${token.meta.cr}` : '', tokenKindText(token)]
      .filter(Boolean)
      .some((text) => String(text).toLowerCase().includes(searchText));
  });

  const clearSearch = () => {
    searchAttempts.clear();
    saveAttempts.clear();
    setIsSearching(false);
    setResults([]);
    setPreviewErrors(new Set());
  };

  const runSearch = async () => {
    if (isSearching || savingKey) return;
    saveAttempts.clear();
    const attempt = searchAttempts.begin(isDirectUrl ? 'Load 5etools creature' : source === 'open5e' ? 'Search Open 5e' : 'Search 5etools bestiary');
    const trimmed = query.trim().toLowerCase();
    setResults([]);
    setPreviewErrors(new Set());
    if (!isDirectUrl && !trimmed) { searchAttempts.fail(attempt, new ImportError('SEARCH_REQUIRED', 'Enter a monster or NPC name before searching.')); return; }
    setIsSearching(true);
    const notices = [];
    try {
      const options = { signal: attempt.controller.signal, onNotice: (message) => notices.push(message) };
      const matches = isDirectUrl
        ? [await fetchFiveEToolsMonsterFromUrl(creatureUrl, options)]
        : source === 'open5e'
          ? await searchOpen5eMonsters(trimmed, options)
          : await searchFiveEToolsMonsters(trimmed, fiveEToolsBaseUrl, options);
      if (!searchAttempts.isCurrent(attempt)) return;
      setResults(matches);
      const message = isDirectUrl ? `Loaded ${matches[0].name} (${matches[0].source}).` : matches.length ? `Found ${matches.length} monster${matches.length === 1 ? '' : 's'} (up to 30 shown).` : 'No matching monsters found. Try another name.';
      searchAttempts.finish(attempt, [message, ...notices].join(' '), notices.length ? 'warning' : 'success');
    } catch (error) { searchAttempts.fail(attempt, error); }
    finally { if (searchAttempts.isCurrent(attempt)) setIsSearching(false); }
  };

  const saveResult = async (result) => {
    if (savingKey) return;
    const existing = findSavedResult(result);
    if (existing) {
      if (isPlacing) onImportToken(existing);
      return;
    }
    const attempt = saveAttempts.begin(`Save ${result.name}`);
    setSavingKey(result.key);
    try {
      const saved = await onAddLibraryToken(monsterResultToLibraryToken(result, monsterTypeColor(result.type)), { signal: attempt.controller.signal });
      if (!saveAttempts.isCurrent(attempt)) return;
      setSavedKeys((keys) => new Set([...keys, result.key]));
      saveAttempts.finish(attempt, `${result.name} saved to this campaign${result.image ? ' with a local copy of its artwork' : ' (this entry has no token artwork)'}.`);
      if (isPlacing) onImportToken(saved.token);
    } catch (error) { saveAttempts.fail(attempt, error); }
    finally { if (saveAttempts.isCurrent(attempt)) setSavingKey(null); }
  };

  const showTab = (id) => {
    setActiveTab(id);
    setFocusInput(false);
    setEditingTokenId(null);
  };
  const selectTab = (id) => {
    showTab(id);
    tabRefs.current[id]?.focus();
  };
  const onTabKeyDown = (event, index) => {
    const last = tabs.length - 1;
    const targets = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + last) % tabs.length, Home: 0, End: last };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    selectTab(tabs[targets[event.key]][0]);
  };

  const title = mode === 'create' ? 'Import a Monster or NPC' : mode === 'pick' ? 'Place a Library Token' : 'Token Library';
  const caption = mode === 'create'
    ? 'Imported creatures are saved to your library and placed on the selected cell.'
    : mode === 'pick'
      ? 'Pick a saved token or import a creature to place on the selected cell.'
      : `${tokenLibrary.length} saved token${tokenLibrary.length === 1 ? '' : 's'} in this project`;

  return (
    <div className="tokenlib-scrim">
      <div className="tokenlib" role="dialog" aria-modal="true" aria-label="Token library">
        <DialogHeader title={title} caption={caption} closeLabel="Close token library" onClose={onClose}>
          <div className="tokenlib-tabs" role="tablist" aria-label="Token library sections">
            {tabs.map(([id, label], index) => (
              <button
                key={id}
                ref={(element) => { tabRefs.current[id] = element; }}
                id={`${tabIds}-tab-${id}`}
                type="button"
                className="tab"
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`${tabIds}-panel`}
                tabIndex={activeTab === id ? 0 : -1}
                disabled={Boolean(savingKey)}
                onClick={() => showTab(id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {label}{id === 'saved' && <span className="tokenlib-count">{tokenLibrary.length}</span>}
              </button>
            ))}
          </div>
        </DialogHeader>

        <div className="tokenlib-body" id={`${tabIds}-panel`} role="tabpanel" aria-labelledby={`${tabIds}-tab-${activeTab}`}>
          {activeTab === 'saved' && (
            <>
              <section className="tokenlib-main" inert={panelCoversTable || undefined}>
                <div className="tokenlib-toolbar">
                  <label className="field tokenlib-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      autoFocus={focusInput}
                      aria-label="Search saved tokens"
                      placeholder="Search saved tokens by name, type, CR, or source..."
                      value={librarySearch}
                      onChange={(event) => setLibrarySearch(event.target.value)}
                    />
                  </label>
                  {isManaging && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      title={selectedToken ? 'Save the selected board token into this library' : 'Select a token on the board first'}
                      onClick={onSaveSelectedToken}
                      disabled={!selectedToken}
                    >
                      <Copy size={16} /> Save selected board token
                    </button>
                  )}
                </div>
                <div className="tokenlib-table-wrap">
                  {filteredTokens.length > 0 ? (
                    <table className="tokenlib-table">
                      <thead>
                        <tr>
                          <th>Token</th>
                          <th className="tokenlib-size">Size</th>
                          <th className="tokenlib-vision">Vision</th>
                          <th className="tokenlib-layer">Layer</th>
                          <th className="tokenlib-actions-head">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTokens.map((token) => {
                          const compatible = areTokenAndBoardCompatible(token, board);
                          const isEditing = editingToken?.id === token.id;
                          const vision = describeSenses(token);
                          return (
                            <tr key={token.id} data-token-id={token.id} className={isEditing ? 'is-selected' : undefined}
                              onClick={isManaging ? (event) => { if (!event.target.closest('button, a, input, label')) setEditingTokenId(token.id); } : undefined}>
                              <td>
                                <div className="tokenlib-token">
                                  <TokenAvatar label={token.label} color={token.color} image={token.image} thumbnail={token.thumbnail} badge={false} size={32} />
                                  <div>
                                    <strong>{token.label}</strong>
                                    {token.meta && <small>{metaLine(token.meta)}</small>}
                                  </div>
                                </div>
                              </td>
                              <td className="tokenlib-soft tokenlib-size">{tokenKindText(token)}</td>
                              <td className="tokenlib-soft tokenlib-vision" title={vision}>{vision}</td>
                              <td className="tokenlib-layer"><LayerTag layer={token.layer} /></td>
                              <td>
                                <div className="tokenlib-actions">
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    title={compatible ? (isPlacing ? 'Place this token on the selected cell' : 'Add this token to the active board') : incompatibleTokenGridMessage(token, board)}
                                    disabled={!compatible}
                                    onClick={() => onImportToken(token)}
                                  >
                                    <Plus size={15} /> {isPlacing ? 'Place' : 'Import'}
                                  </button>
                                  {isManaging && (
                                    <>
                                      <button type="button" className="btn btn-sm tokenlib-edit" title="Edit this library token" aria-pressed={isEditing} onClick={() => setEditingTokenId(token.id)}>
                                        <Pencil size={15} /> Edit
                                      </button>
                                      <button type="button" className="btn btn-icon btn-sm tokenlib-remove" aria-label="Remove from library" title="Remove this token from the library" onClick={() => onDeleteToken(token.id)}>
                                        <Trash2 size={15} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <div className="tokenlib-empty">
                      <strong>{tokenLibrary.length ? 'No tokens match your search' : 'No saved tokens yet'}</strong>
                      <span>
                        {tokenLibrary.length
                          ? 'Try a different name, creature type, or source.'
                          : 'Save a selected board token or find monsters from 5e.tools and Open 5e.'}
                      </span>
                    </div>
                  )}
                </div>
              </section>
              {isManaging && (editingToken ? (
                <TokenEditPanel
                  token={editingToken}
                  imageAssets={imageAssets}
                  isUploadingAsset={isUploadingAsset}
                  onUploadImage={onUploadImage}
                  onUpdate={(patch) => onUpdateToken(editingToken.id, patch)}
                  onDelete={() => { onDeleteToken(editingToken.id); setEditingTokenId(null); }}
                  onDone={closeEditor}
                  panelRef={panelRef}
                />
              ) : (
                <aside className="tokenlib-panel tokenlib-panel-empty" aria-label="Edit token">
                  <p className="tokenlib-eyebrow">Edit token</p>
                  <p className="tokenlib-note">Select a token to edit it.</p>
                </aside>
              ))}
            </>
          )}

          {activeTab === 'search' && (
            <section className="tokenlib-main">
              <div className="tokenlib-search-controls">
                <div className="tokenlib-segments">
                  <div className="segmented" role="group" aria-label="Monster source">
                    <button type="button" className="segment" aria-pressed={source === '5etools'} disabled={Boolean(savingKey)} onClick={() => { setSource('5etools'); setFocusInput(true); clearSearch(); }}>5e.tools</button>
                    <button type="button" className="segment" aria-pressed={source === 'open5e'} disabled={Boolean(savingKey)} onClick={() => { setSource('open5e'); setFocusInput(true); clearSearch(); }}>Open 5e</button>
                  </div>
                  {source === '5etools' && (
                    <div className="segmented" role="group" aria-label="5etools import method">
                      <button type="button" className="segment" aria-pressed={importMethod === 'search'} disabled={Boolean(savingKey)} onClick={() => { setImportMethod('search'); setFocusInput(true); clearSearch(); }}>Search by name</button>
                      <button type="button" className="segment" aria-pressed={importMethod === 'url'} disabled={Boolean(savingKey)} onClick={() => { setImportMethod('url'); setFocusInput(true); clearSearch(); }}>Paste creature URL</button>
                    </div>
                  )}
                </div>
                {source === '5etools' && !isDirectUrl && (
                  <label className="tokenlib-base-url">
                    5e.tools base URL
                    <input value={fiveEToolsBaseUrl || 'https://5e.tools/'} disabled={Boolean(savingKey)} onChange={(event) => { onChangeFiveEToolsBaseUrl(event.target.value); clearSearch(); }} />
                  </label>
                )}
                {source === 'open5e' && <p className="tokenlib-note">Searches the public Open 5e API (api.open5e.com) — SRD and open-license monsters.</p>}
                <div className="tokenlib-toolbar">
                  {isDirectUrl ? (
                    <label className="tokenlib-url">
                      Full creature URL
                      <input
                        autoFocus={focusInput}
                        type="url"
                        placeholder="https://5e.tools/bestiary.html#goblin_mm"
                        value={creatureUrl}
                        disabled={Boolean(savingKey)}
                        onChange={(event) => { setCreatureUrl(event.target.value); clearSearch(); }}
                        onKeyDown={(event) => { if (event.key === 'Enter') runSearch(); }}
                      />
                    </label>
                  ) : (
                    <label className="field tokenlib-search">
                      <Search size={16} aria-hidden="true" />
                      <input
                        autoFocus={focusInput}
                        aria-label="Monster or NPC name"
                        placeholder="Goblin, dragon, bandit..."
                        value={query}
                        disabled={Boolean(savingKey)} onChange={(event) => { setQuery(event.target.value); clearSearch(); }}
                        onKeyDown={(event) => { if (event.key === 'Enter') runSearch(); }}
                      />
                    </label>
                  )}
                  <button type="button" className="btn btn-secondary" aria-busy={isSearching} onClick={runSearch} disabled={isSearching || Boolean(savingKey)}>
                    {isDirectUrl ? isSearching ? 'Loading...' : 'Load creature' : isSearching ? 'Searching...' : 'Search'}
                  </button>
                </div>
                {isDirectUrl && <p className="tokenlib-note">Open a monster or NPC in 5eTools and paste its full address, including the part after #. Public sites and locally hosted installations are supported.</p>}
                <ImportFeedback feedback={searchAttempts.feedback} />
                <ImportFeedback feedback={saveAttempts.feedback} />
              </div>
              <div className="tokenlib-table-wrap">
                {results.length > 0 && (
                  <table className="tokenlib-table">
                    <thead>
                      <tr>
                        <th>Monster</th>
                        <th>CR</th>
                        <th>AC</th>
                        <th>HP</th>
                        <th>Source</th>
                        <th className="tokenlib-actions-head">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((result) => {
                        const existing = findSavedResult(result);
                        const alreadySaved = savedKeys.has(result.key) || Boolean(existing);
                        const compatible = !isPlacing || areTokenAndBoardCompatible(existing || { tokenKind: 'creature' }, board);
                        const showArt = result.image && !previewErrors.has(result.key);
                        return (
                          <tr key={result.key}>
                            <td>
                              <div className="tokenlib-token">
                                <TokenAvatar label={result.name} color={monsterTypeColor(result.type)} badge={false} size={32}
                                  image={showArt ? `/api/5etools/image?url=${encodeURIComponent(result.image)}` : undefined}
                                  onImageError={() => setPreviewErrors((keys) => new Set([...keys, result.key]))} />
                                <div>
                                  <strong>{result.name}</strong>
                                  {previewErrors.has(result.key) && <small>Artwork preview unavailable. Save will retry the download and report the cause.</small>}
                                  <small>{[result.sizeName, result.type].filter(Boolean).join(' ')}{result.visionFeet ? ` · darkvision ${result.visionFeet} ft` : ''}</small>
                                </div>
                              </div>
                            </td>
                            <td className="tokenlib-soft">{result.cr || '?'}</td>
                            <td className="tokenlib-soft">{result.ac || '?'}</td>
                            <td className="tokenlib-soft">{result.hp || '?'}</td>
                            <td className="tokenlib-soft">{result.source}</td>
                            <td>
                              <div className="tokenlib-actions">
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm" aria-busy={savingKey === result.key}
                                  title={!compatible ? incompatibleTokenGridMessage(existing || { tokenKind: 'creature' }, board) : isPlacing ? alreadySaved ? 'Place the saved library token on the selected cell' : 'Save this creature to the library and place it on the selected cell' : alreadySaved ? 'Already saved to the library' : 'Save this monster into the project token library'}
                                  disabled={!compatible || (!isPlacing && alreadySaved) || Boolean(savingKey)}
                                  onClick={() => saveResult(result)}
                                >
                                  <Plus size={15} /> {savingKey === result.key ? 'Saving...' : isPlacing ? alreadySaved ? 'Place' : 'Save & place' : alreadySaved ? 'Saved' : 'Save'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {!results.length && !isSearching && !searchAttempts.feedback && (
                  <div className="tokenlib-empty">
                    <strong>{isDirectUrl ? 'Import a creature from its URL' : 'Search for monsters and NPCs'}</strong>
                    <span>{isDirectUrl ? 'Load the exact creature and source book from the link, then save it to your library.' : 'Results show CR, AC, HP, and source so you can pick the right stat block before saving it.'}</span>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export function TokenCreateModal({ board, initialDraft, imageAssets, isUploadingAsset, onUploadImage, onCancel, onCreate, onImportFromFiveETools }) {
  const hexBoard = isHexBoard(board);
  const [draft, setDraft] = useState(() => {
    const base = initialDraft || {};
    return {
      label: base.label || (hexBoard ? 'Ship' : 'Bandit'),
      color: base.color || '#df5d52',
      size: Number(base.size) || 1,
      tokenKind: hexBoard ? 'hex50' : base.tokenKind === 'vehicle' ? 'vehicle' : 'creature',
      image: base.image || '',
      thumbnail: base.thumbnail || '',
      vehicle: {
        width: Number(base.vehicle?.width) || 4,
        height: Number(base.vehicle?.height) || 3,
        backgroundImage: base.vehicle?.backgroundImage || base.image || '',
        rotation: Number(base.vehicle?.rotation) || 0,
      },
    };
  });

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  const isVehicle = draft.tokenKind === 'vehicle';
  return (
    <div className="tokenlib-scrim">
      <div className="tokenlib tokenlib-create" role="dialog" aria-modal="true" aria-label="New token">
        <DialogHeader title="New Token" caption="Configure the token, then place it on the selected cell." closeLabel="Cancel" onClose={onCancel} />
        <div className="tokenlib-create-body">
          {!hexBoard && (
            <div className="tokenlib-create-import">
              <button type="button" className="btn btn-secondary" onClick={() => onImportFromFiveETools(draft)}><Search size={16} /> Import from 5eTools</button>
              <p className="tokenlib-note">Import a monster or NPC with its artwork and quick stats. It is automatically saved to your library.</p>
            </div>
          )}
          <label>
            Type
            <select value={draft.tokenKind} onChange={(event) => setDraft({ ...draft, tokenKind: event.target.value })}>
              {!hexBoard && <option value="creature">Standard token</option>}
              {!hexBoard && <option value="vehicle">Vehicle token</option>}
              {hexBoard && <option value="hex50">50 ft hex token</option>}
            </select>
          </label>
          <label>
            Label
            <input
              autoFocus
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              onKeyDown={(event) => { if (event.key === 'Enter') onCreate(draft); }}
            />
          </label>
          <ColorAndSize color={draft.color} size={draft.tokenKind === 'hex50' ? 1 : draft.size}
            sizeDisabled={isVehicle || draft.tokenKind === 'hex50'}
            onColor={(color) => setDraft({ ...draft, color })} onSize={(size) => setDraft({ ...draft, size: size || 1 })} />
          {isVehicle && (
            <VehicleEditor vehicle={draft.vehicle} rotateTitle="Rotate the new vehicle token 90 degrees" onChange={(vehicle) => setDraft({ ...draft, vehicle })} />
          )}
          <ImagePickerRow
            token={draft}
            imageAssets={imageAssets}
            isUploadingAsset={isUploadingAsset}
            onUploadImage={onUploadImage}
            onApplyImage={(path, thumbnail = '') => setDraft({ ...draft, image: path, thumbnail, vehicle: { ...draft.vehicle, backgroundImage: path } })}
          />
        </div>
        <footer className="tokenlib-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => onCreate(draft)}><Plus size={16} /> Place token</button>
        </footer>
      </div>
    </div>
  );
}

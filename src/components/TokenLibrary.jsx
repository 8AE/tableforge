import React, { useEffect, useState } from 'react';
import { Copy, Image, Pencil, Plus, RotateCw, Search, Trash2, X } from 'lucide-react';
import { areTokenAndBoardCompatible, incompatibleTokenGridMessage, isHexBoard, normalizeLibraryToken } from '../lib/board';

import { fetchFiveEToolsMonsterFromUrl, searchFiveEToolsMonsters, searchOpen5eMonsters, monsterResultToLibraryToken } from '../lib/fiveEToolsMonsters';
import { ImportError } from '../lib/importErrors';
import { useImportAttempt } from '../hooks/useImportAttempt';
import { ImportFeedback } from './ImportFeedback';
import { describeSenses } from '../lib/lighting5e';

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

function metaLine(meta) {
  if (!meta) return '';
  return [
    meta.cr !== undefined && meta.cr !== '' ? `CR ${meta.cr}` : '',
    meta.type,
    meta.sizeName,
    meta.ac ? `AC ${meta.ac}` : '',
    meta.hp ? `HP ${meta.hp}` : '',
    meta.source,
  ].filter(Boolean).join(' · ');
}

function tokenKindText(token) {
  if (token.tokenKind === 'hex50') return '50 ft hex';
  if (token.tokenKind === 'vehicle') return `Vehicle · ${token.vehicle?.width || 1} x ${token.vehicle?.height || 1} cells`;
  return `${token.size} x ${token.size} cells`;
}

function tokenVisionText(token) {
  return describeSenses(token);
}

function TokenPreview({ token }) {
  return (
    <span className={`library-token-preview ${token.image ? 'has-image' : ''}`} style={{ backgroundColor: token.image ? 'transparent' : token.color }}>
      {token.image ? <img src={token.image} alt="" /> : token.label.slice(0, 2)}
    </span>
  );
}

function ImagePickerRow({ token, imageAssets, isUploadingAsset, onUploadImage, onApplyImage }) {
  const isVehicle = token.tokenKind === 'vehicle';
  return (
    <>
      {token.image && (
        <div className="selected-asset-row">
          <img src={token.image} alt="" />
          <button className="command" onClick={() => onApplyImage('')}>Clear token image</button>
        </div>
      )}
      <label className="file-button">
        <Image size={16} />
        {isUploadingAsset ? 'Uploading image...' : isVehicle ? 'Vehicle background' : token.tokenKind === 'hex50' ? '50 ft token image' : 'Token image'}
        <input type="file" accept="image/*" onChange={(event) => onUploadImage(event, (asset) => onApplyImage(asset.path))} />
      </label>
      {imageAssets.length > 0 && (
        <details className="asset-picker">
          <summary>Pick image from project assets</summary>
          <div className="asset-picker-grid">
            {imageAssets.map((asset) => (
              <button key={asset.id} title={`Use ${asset.name}`} onClick={() => onApplyImage(asset.path)}>
                <img src={asset.path} alt="" />
                <span>{asset.name}</span>
              </button>
            ))}
          </div>
        </details>
      )}
    </>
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
  const editingToken = tokenLibrary.find((token) => token.id === editingTokenId) || null;
  const isPlacing = mode === 'pick' || mode === 'create';
  const isDirectUrl = source === '5etools' && importMethod === 'url';
  const findSavedResult = (result) => tokenLibrary.find((token) => token.meta?.importKey === result.key || (token.label === result.name && token.meta?.source === result.source && token.meta?.origin === result.origin));

  useEffect(() => {
    if (!editingTokenId) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setEditingTokenId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editingTokenId]);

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

  return (
    <div className="library-overlay" role="dialog" aria-modal="true" aria-label="Token library">
      <div className="library-modal token-library-modal">
        <header className="library-modal-header">
          <div>
            <strong>{mode === 'create' ? 'Import a Monster or NPC' : mode === 'pick' ? 'Place a Library Token' : 'Token Library'}</strong>
            <span>{mode === 'create' ? 'Imported creatures are saved to your library and placed on the selected cell.' : mode === 'pick' ? 'Pick a saved token or import a creature to place on the selected cell.' : `${tokenLibrary.length} saved token${tokenLibrary.length === 1 ? '' : 's'} in this project`}</span>
          </div>
          <nav className="library-tabs" aria-label="Token library sections">
            <button type="button" className={activeTab === 'saved' ? 'active' : ''} disabled={Boolean(savingKey)} onClick={() => setActiveTab('saved')}>
              Saved Tokens ({tokenLibrary.length})
            </button>
            <button type="button" className={activeTab === 'search' ? 'active' : ''} disabled={Boolean(savingKey)} onClick={() => setActiveTab('search')}>
              Find Monsters
            </button>
          </nav>
          <button title="Close token library" onClick={onClose}><X size={18} /></button>
        </header>

        {activeTab === 'saved' && (
          <>
            <div className="token-library-toolbar">
              <label className="token-search">
                <Search size={15} />
                <input
                  autoFocus
                  placeholder="Search saved tokens by name, type, CR, or source..."
                  value={librarySearch}
                  onChange={(event) => setLibrarySearch(event.target.value)}
                />
              </label>
              {mode === 'manage' && (
                <button
                  className="command accent save-selected-button"
                  title={selectedToken ? 'Save the selected board token into this library' : 'Select a token on the board first'}
                  onClick={onSaveSelectedToken}
                  disabled={!selectedToken}
                >
                  <Copy size={16} /> Save selected board token
                </button>
              )}
            </div>
            <div className="token-table-wrap">
              {filteredTokens.length > 0 ? (
                <table className="token-table">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th>Size</th>
                      <th>Vision</th>
                      <th>Layer</th>
                      <th className="token-table-actions-head">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTokens.map((token) => {
                      const compatible = areTokenAndBoardCompatible(token, board);
                      return (
                        <tr key={token.id}>
                          <td>
                            <div className="token-cell">
                              <TokenPreview token={token} />
                              <div>
                                <strong>{token.label}</strong>
                                {token.meta && <span>{metaLine(token.meta)}</span>}
                              </div>
                            </div>
                          </td>
                          <td>{tokenKindText(token)}</td>
                          <td>{tokenVisionText(token)}</td>
                          <td>{token.layer === 'dm' ? 'DM' : 'Player'}</td>
                          <td>
                            <div className="token-table-actions">
                              <button
                                className="command accent"
                                title={compatible ? (isPlacing ? 'Place this token on the selected cell' : 'Add this token to the active board') : incompatibleTokenGridMessage(token, board)}
                                disabled={!compatible}
                                onClick={() => onImportToken(token)}
                              >
                                <Plus size={15} /> {isPlacing ? 'Place' : 'Import'}
                              </button>
                              {mode === 'manage' && (
                                <>
                                  <button className="command" title="Edit this library token" onClick={() => setEditingTokenId(token.id)}>
                                    <Pencil size={15} /> Edit
                                  </button>
                                  <button className="command danger icon-only" title="Remove this token from the library" onClick={() => onDeleteToken(token.id)}>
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
                <div className="library-empty">
                  <strong>{tokenLibrary.length ? 'No tokens match your search' : 'No saved tokens yet'}</strong>
                  <span>
                    {tokenLibrary.length
                      ? 'Try a different name, creature type, or source.'
                      : 'Save a selected board token or find monsters from 5e.tools and Open 5e.'}
                  </span>
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'search' && (
          <div className="monster-search">
            <div className="monster-search-controls">
              <div className="source-toggle" role="group" aria-label="Monster source">
                <button type="button" className={source === '5etools' ? 'active' : ''} disabled={Boolean(savingKey)} onClick={() => { setSource('5etools'); clearSearch(); }}>5e.tools</button>
                <button type="button" className={source === 'open5e' ? 'active' : ''} disabled={Boolean(savingKey)} onClick={() => { setSource('open5e'); clearSearch(); }}>Open 5e</button>
              </div>
              {source === '5etools' ? (
                <>
                  <div className="source-toggle" role="group" aria-label="5etools import method">
                    <button type="button" className={importMethod === 'search' ? 'active' : ''} aria-pressed={importMethod === 'search'} disabled={Boolean(savingKey)} onClick={() => { setImportMethod('search'); clearSearch(); }}>Search by name</button>
                    <button type="button" className={importMethod === 'url' ? 'active' : ''} aria-pressed={importMethod === 'url'} disabled={Boolean(savingKey)} onClick={() => { setImportMethod('url'); clearSearch(); }}>Paste creature URL</button>
                  </div>
                  {!isDirectUrl && (
                    <label className="base-url-field">
                      5e.tools base URL
                      <input value={fiveEToolsBaseUrl || 'https://5e.tools/'} disabled={Boolean(savingKey)} onChange={(event) => { onChangeFiveEToolsBaseUrl(event.target.value); clearSearch(); }} />
                    </label>
                  )}
                </>
              ) : (
                <p className="empty-note">Searches the public Open 5e API (api.open5e.com) — SRD and open-license monsters.</p>
              )}
              <div className="monster-search-row">
                {isDirectUrl ? (
                  <label className="creature-url-field">
                    Full creature URL
                    <input
                      autoFocus
                      type="url"
                      placeholder="https://5e.tools/bestiary.html#goblin_mm"
                      value={creatureUrl}
                      disabled={Boolean(savingKey)}
                      onChange={(event) => { setCreatureUrl(event.target.value); clearSearch(); }}
                      onKeyDown={(event) => { if (event.key === 'Enter') runSearch(); }}
                    />
                  </label>
                ) : (
                  <label className="token-search">
                    <Search size={15} />
                    <input
                      autoFocus
                      aria-label="Monster or NPC name"
                      placeholder="Goblin, dragon, bandit..."
                      value={query}
                      disabled={Boolean(savingKey)} onChange={(event) => { setQuery(event.target.value); clearSearch(); }}
                      onKeyDown={(event) => { if (event.key === 'Enter') runSearch(); }}
                    />
                  </label>
                )}
                <button className="command" onClick={runSearch} disabled={isSearching || Boolean(savingKey)}>
                  {isDirectUrl ? isSearching ? 'Loading...' : 'Load creature' : isSearching ? 'Searching...' : 'Search'}
                </button>
              </div>
              {isDirectUrl && <p className="empty-note">Open a monster or NPC in 5eTools and paste its full address, including the part after #. Public sites and locally hosted installations are supported.</p>}
              <ImportFeedback feedback={searchAttempts.feedback} />
              <ImportFeedback feedback={saveAttempts.feedback} />
            </div>
            <div className="token-table-wrap">
              {results.length > 0 && (
                <table className="token-table">
                  <thead>
                    <tr>
                      <th>Monster</th>
                      <th>CR</th>
                      <th>AC</th>
                      <th>HP</th>
                      <th>Source</th>
                      <th className="token-table-actions-head">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((result) => {
                      const existing = findSavedResult(result);
                      const alreadySaved = savedKeys.has(result.key) || Boolean(existing);
                      const compatible = !isPlacing || areTokenAndBoardCompatible(existing || { tokenKind: 'creature' }, board);
                      return (
                        <tr key={result.key}>
                          <td>
                            <div className="token-cell">
                              <span className={`library-token-preview ${result.image && !previewErrors.has(result.key) ? 'has-image' : ''}`} style={{ backgroundColor: result.image ? 'transparent' : monsterTypeColor(result.type) }}>
                                {result.image && !previewErrors.has(result.key) ? <img src={`/api/5etools/image?url=${encodeURIComponent(result.image)}`} alt="" loading="lazy" onError={() => setPreviewErrors((keys) => new Set([...keys, result.key]))} /> : result.name.slice(0, 2)}
                              </span>
                              <div>
                                <strong>{result.name}</strong>
                                {previewErrors.has(result.key) && <small>Artwork preview unavailable. Save will retry the download and report the cause.</small>}
                                <span>{[result.sizeName, result.type].filter(Boolean).join(' ')}{result.visionFeet ? ` · darkvision ${result.visionFeet} ft` : ''}</span>
                              </div>
                            </div>
                          </td>
                          <td>{result.cr || '?'}</td>
                          <td>{result.ac || '?'}</td>
                          <td>{result.hp || '?'}</td>
                          <td>{result.source}</td>
                          <td>
                            <div className="token-table-actions">
                              <button
                                className={alreadySaved ? 'command' : 'command accent'}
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
                <div className="library-empty">
                  <strong>{isDirectUrl ? 'Import a creature from its URL' : 'Search for monsters and NPCs'}</strong>
                  <span>{isDirectUrl ? 'Load the exact creature and source book from the link, then save it to your library.' : 'Results show CR, AC, HP, and source so you can pick the right stat block before saving it.'}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {editingToken && (
        <TokenEditModal
          token={editingToken}
          imageAssets={imageAssets}
          isUploadingAsset={isUploadingAsset}
          onUploadImage={onUploadImage}
          onUpdate={(patch) => onUpdateToken(editingToken.id, patch)}
          onDelete={() => { onDeleteToken(editingToken.id); setEditingTokenId(null); }}
          onClose={() => setEditingTokenId(null)}
        />
      )}
    </div>
  );
}

function TokenEditModal({ token, imageAssets, isUploadingAsset, onUploadImage, onUpdate, onDelete, onClose }) {
  return (
    <div className="library-overlay token-edit-overlay" role="dialog" aria-modal="true" aria-label={`Edit ${token.label}`}>
      <div className="popup-modal">
        <header className="library-modal-header">
          <div>
            <strong>Edit Token</strong>
            {token.meta ? <span>{metaLine(token.meta)}</span> : <span>Library token settings apply to future imports.</span>}
          </div>
          <button title="Close editor" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="popup-modal-body">
          <label>
            Name
            <input value={token.label} onChange={(event) => onUpdate({ label: event.target.value })} />
          </label>
          <div className="split">
            <label>
              Color
              <input type="color" value={token.color} onChange={(event) => onUpdate({ color: event.target.value })} />
            </label>
            <label>
              Size
              <input
                type="number"
                min="1"
                max="6"
                value={token.tokenKind === 'hex50' ? 1 : token.size}
                onChange={(event) => onUpdate({ size: Number(event.target.value) })}
                disabled={token.tokenKind === 'hex50' || token.tokenKind === 'vehicle'}
              />
            </label>
          </div>
          {token.tokenKind === 'hex50' && <p className="empty-note">50 ft hex token · import onto 50 ft hex boards only</p>}
          {token.tokenKind === 'vehicle' && (
            <div className="vehicle-editor">
              <div className="split">
                <label>
                  Grid width
                  <input type="number" min="1" max="30" value={token.vehicle?.width || 1} onChange={(event) => onUpdate({ vehicle: { ...(token.vehicle || {}), width: Number(event.target.value) } })} />
                </label>
                <label>
                  Grid height
                  <input type="number" min="1" max="30" value={token.vehicle?.height || 1} onChange={(event) => onUpdate({ vehicle: { ...(token.vehicle || {}), height: Number(event.target.value) } })} />
                </label>
              </div>
              <button className="command" title="Rotate this vehicle token 90 degrees" onClick={() => onUpdate({ vehicle: { ...(token.vehicle || {}), rotation: (((token.vehicle?.rotation || 0) + 90) % 360) } })}>
                <RotateCw size={16} /> Rotate {token.vehicle?.rotation || 0} degrees
              </button>
            </div>
          )}
          <ImagePickerRow
            token={token}
            imageAssets={imageAssets}
            isUploadingAsset={isUploadingAsset}
            onUploadImage={onUploadImage}
            onApplyImage={(path) => onUpdate(token.tokenKind === 'vehicle'
              ? { image: path, vehicle: { ...(token.vehicle || {}), backgroundImage: path } }
              : { image: path })}
          />
          <div className="split">
            <label>
              Layer
              <select value={token.layer} onChange={(event) => onUpdate({ layer: event.target.value })}>
                <option value="player">Player</option>
                <option value="dm">DM</option>
              </select>
            </label>
            <label title="Sees dim light as bright and darkness as dim (in grey) within this range">
              Darkvision (ft)
              <input
                type="number"
                min="0"
                step="5"
                value={token.darkvisionFeet || 0}
                onChange={(event) => {
                  const feet = Math.max(0, Number(event.target.value) || 0);
                  onUpdate({ darkvisionFeet: feet, visionFeet: feet, lightingRules: '5e' });
                }}
              />
            </label>
          </div>
          <div className="split">
            <label title="Perceives without sight within this range">
              Blindsight (ft)
              <input type="number" min="0" step="5" value={token.blindsightFeet || 0} onChange={(event) => onUpdate({ blindsightFeet: Math.max(0, Number(event.target.value) || 0), lightingRules: '5e' })} />
            </label>
            <label title="Sees in normal and magical darkness within this range">
              Truesight (ft)
              <input type="number" min="0" step="5" value={token.truesightFeet || 0} onChange={(event) => onUpdate({ truesightFeet: Math.max(0, Number(event.target.value) || 0), lightingRules: '5e' })} />
            </label>
          </div>
          <div className="split">
            <label className="check-row" title="Sees normally in normal and magical darkness to 120 ft">
              <input type="checkbox" checked={Boolean(token.devilsSight)} onChange={(event) => onUpdate({ devilsSight: event.target.checked, lightingRules: '5e' })} />
              Devil's Sight
            </label>
            <label className="check-row" title="Players see what this token sees when it's on the player layer">
              <input type="checkbox" checked={token.visionEnabled !== false} onChange={(event) => onUpdate({ visionEnabled: event.target.checked })} />
              Party vision
            </label>
          </div>
        </div>
        <div className="popup-modal-actions">
          <button className="command danger" title="Remove this token from the library" onClick={onDelete}><Trash2 size={16} /> Delete</button>
          <button className="command accent" onClick={onClose}>Done</button>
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
    <div className="library-overlay" role="dialog" aria-modal="true" aria-label="New token">
      <div className="popup-modal">
        <header className="library-modal-header">
          <div>
            <strong>New Token</strong>
            <span>Configure the token, then place it on the selected cell.</span>
          </div>
          <button title="Cancel" onClick={onCancel}><X size={18} /></button>
        </header>
        <div className="popup-modal-body">
          {!hexBoard && (
            <div className="new-token-import">
              <button type="button" className="command accent" onClick={() => onImportFromFiveETools(draft)}><Search size={16} /> Import from 5eTools</button>
              <p className="empty-note">Import a monster or NPC with its artwork and quick stats. It is automatically saved to your library.</p>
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
          <div className="split">
            <label>
              Color
              <input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} />
            </label>
            <label>
              Size
              <input
                type="number"
                min="1"
                max="6"
                value={draft.tokenKind === 'hex50' ? 1 : draft.size}
                onChange={(event) => setDraft({ ...draft, size: Number(event.target.value) || 1 })}
                disabled={isVehicle || draft.tokenKind === 'hex50'}
              />
            </label>
          </div>
          {isVehicle && (
            <div className="vehicle-editor">
              <div className="split">
                <label>
                  Grid width
                  <input type="number" min="1" max="30" value={draft.vehicle.width} onChange={(event) => setDraft({ ...draft, vehicle: { ...draft.vehicle, width: Number(event.target.value) || 1 } })} />
                </label>
                <label>
                  Grid height
                  <input type="number" min="1" max="30" value={draft.vehicle.height} onChange={(event) => setDraft({ ...draft, vehicle: { ...draft.vehicle, height: Number(event.target.value) || 1 } })} />
                </label>
              </div>
              <button className="command" title="Rotate the new vehicle token 90 degrees" onClick={() => setDraft({ ...draft, vehicle: { ...draft.vehicle, rotation: ((draft.vehicle.rotation + 90) % 360) } })}>
                <RotateCw size={16} /> Rotate {draft.vehicle.rotation} degrees
              </button>
            </div>
          )}
          <ImagePickerRow
            token={draft}
            imageAssets={imageAssets}
            isUploadingAsset={isUploadingAsset}
            onUploadImage={onUploadImage}
            onApplyImage={(path) => setDraft({ ...draft, image: path, vehicle: { ...draft.vehicle, backgroundImage: path } })}
          />
        </div>
        <div className="popup-modal-actions">
          <button className="command" onClick={onCancel}>Cancel</button>
          <button className="command accent" onClick={() => onCreate(draft)}><Plus size={16} /> Place token</button>
        </div>
      </div>
    </div>
  );
}

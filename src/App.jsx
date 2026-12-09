import React, { useEffect, useState } from 'react';
import { BookOpen, Github, X } from 'lucide-react';
import { InkarnateImporter } from './components/InkarnateImporter';
import { DungeonScrawlImporter } from './components/DungeonScrawlImporter';
import { DungeonMasterPortal } from './components/DungeonMasterPortal';
import { FiveEToolsMapImporter } from './components/FiveEToolsMapImporter';
import { PlayerViewer } from './components/PlayerViewer';
import { LogoMark } from './components/LogoMark';
import { UpdateNotice } from './components/UpdateNotice';
import { useDesktopUpdates } from './hooks/useDesktopUpdates';
import { useSyncedBoard } from './hooks/useSyncedBoard';

const appVersion = __APP_VERSION__;
const gitCommit = __GIT_COMMIT__;

export function App() {
  const [mode] = useState(() => new URLSearchParams(window.location.search).get('view') === 'player' ? 'player' : 'dm');
  const {
    state,
    playerState,
    playerLocations,
    reportPlayerBoard,
    updatePlayerLocations,
    projects,
    selectedProjectId,
    playerProjectId,
    isLoading,
    error,
    setState,
    createProject,
    openProject,
    leaveProject,
    renameProject,
    deleteProject,
    deleteBoard,
    importProject,
    importFiveEToolsMaps,
    importBestiaryToken,
    importDungeonScrawl,
    importInkarnate,
    publishProjectToPlayers,
    updateProjectState,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useSyncedBoard(mode);
  const desktopUpdates = useDesktopUpdates();

  useEffect(() => {
    const url = new URL(window.location.href);
    if (mode === 'player') url.searchParams.set('view', 'player');
    else url.searchParams.delete('view');
    window.history.replaceState({}, '', url);
  }, [mode]);

  return (
    <main className={`app app-${mode}`}>
      {mode === 'dm' && !state ? (
        <ProjectLauncher
          projects={projects}
          isLoading={isLoading}
          error={error}
          onCreateProject={createProject}
          onOpenProject={openProject}
          onRenameProject={renameProject}
          onDeleteProject={deleteProject}
          onImportProject={importProject}
          importDungeonScrawl={importDungeonScrawl}
          importInkarnate={importInkarnate}
          desktopUpdates={desktopUpdates}
        />
      ) : mode === 'dm' ? (
        <DungeonMasterPortal
          key={selectedProjectId}
          state={state}
          playerLocations={playerLocations}
          updatePlayerLocations={updatePlayerLocations}
          projects={projects}
          openProjectId={selectedProjectId}
          setState={setState}
          createProject={createProject}
          openProject={openProject}
          leaveProject={leaveProject}
          publishProjectToPlayers={publishProjectToPlayers}
          deleteBoard={deleteBoard}
          importFiveEToolsMaps={importFiveEToolsMaps}
          importBestiaryToken={importBestiaryToken}
          undo={undo}
          redo={redo}
          canUndo={canUndo}
          canRedo={canRedo}
          importDungeonScrawl={importDungeonScrawl}
          importInkarnate={importInkarnate}
        />
      ) : (
        <PlayerViewer reportPlayerBoard={reportPlayerBoard} state={playerState} projectId={playerProjectId} updateProjectState={updateProjectState} />
      )}
      {mode === 'dm' && <UpdateNotice updates={desktopUpdates} />}
    </main>
  );
}

function ProjectLauncher({ projects, isLoading, error, onCreateProject, onOpenProject, onRenameProject, onDeleteProject, onImportProject, importDungeonScrawl, importInkarnate, desktopUpdates }) {
  const [name, setName] = useState('New Campaign');
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [importFile, setImportFile] = useState(null);
  const [importConflict, setImportConflict] = useState(null);
  const [importMessage, setImportMessage] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isBookImportOpen, setIsBookImportOpen] = useState(false);
  const [mapImportKind, setMapImportKind] = useState(false);
  const MapImporter = mapImportKind === 'inkarnate' ? InkarnateImporter : DungeonScrawlImporter;
  const [bookCampaignName, setBookCampaignName] = useState('');
  const [fiveEToolsBaseUrl, setFiveEToolsBaseUrl] = useState('https://5e.tools/');

  const importSelectedFile = async (file, overwrite = false) => {
    if (!file) return;
    setIsImporting(true);
    setImportMessage('');
    const result = await onImportProject(file, { overwrite });
    setIsImporting(false);
    if (result.ok) {
      setImportFile(null);
      setImportConflict(null);
      setImportMessage('Campaign imported.');
      return;
    }
    if (result.conflict) {
      setImportFile(file);
      setImportConflict(result.conflict);
      return;
    }
    setImportMessage(result.error || 'Unable to import campaign.');
  };

  const handleImportChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) importSelectedFile(file, false);
  };

  const createCampaignFromBook = (maps, { book, ...options }) => {
    const campaignName = bookCampaignName.trim() || book?.name || 'New Campaign';
    return onCreateProject(campaignName, { maps, ...options });
  };

  return (
    <section className="project-launcher">
      <div className="project-launcher-content">
        <LogoMark size={44} className="project-brand-mark" />
        <div className="project-card">
          <div className="project-card-header">
            <div className="project-card-heading">
              <strong>Open a project</strong>
              <span>Projects are saved on this host machine and shared with connected players.</span>
            </div>
            <div className="project-import-actions">
              <button className="btn btn-secondary btn-sm" onClick={() => setMapImportKind('dungeon-scrawl')}>Import Dungeon Scrawl (.ds)</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setMapImportKind('inkarnate')}>Import Inkarnate (.ink)</button>
              <label className="project-import-button btn btn-secondary btn-sm">
                Import Campaign
                <input type="file" accept=".zip,application/zip" onChange={handleImportChange} disabled={isImporting} />
              </label>
            </div>
          </div>
          {isLoading && <p>Loading projects...</p>}
          {error && <p className="form-error">{error}</p>}
          {importMessage && <p className={importMessage.includes('imported') ? 'form-success' : 'form-error'}>{importMessage}</p>}
          <div className="project-list">
            {projects.map((project) => (
              <div className="project-row" key={project.id}>
                {editingId === project.id ? (
                  <input
                    value={editingName}
                    autoFocus
                    onChange={(event) => setEditingName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { onRenameProject(project.id, editingName); setEditingId(null); }
                      if (event.key === 'Escape') setEditingId(null);
                    }}
                  />
                ) : (
                  <button className="project-open-button btn btn-secondary" title={project.name} onClick={() => onOpenProject(project.id)}>{project.name}</button>
                )}
                {editingId === project.id ? (
                  <button className="btn btn-secondary" onClick={() => { onRenameProject(project.id, editingName); setEditingId(null); }}>Save</button>
                ) : (
                  <button className="btn btn-secondary" onClick={() => { setEditingId(project.id); setEditingName(project.name); }}>Rename</button>
                )}
                <a className="btn btn-secondary" href={`/api/projects/${encodeURIComponent(project.id)}/export`} download={`${project.name}.zip`}>Export</a>
                <button className="btn btn-danger" onClick={() => setDeleteTarget(project)}>Delete</button>
              </div>
            ))}
          </div>
          <div className="project-create">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') onCreateProject(name || 'New Campaign'); }}
            />
            <button className="btn btn-primary" onClick={() => onCreateProject(name || 'New Campaign')}>Create project</button>
            <button className="btn btn-secondary" onClick={() => setIsBookImportOpen(true)}>
              <BookOpen size={16} /> Create from 5e.tools campaign
            </button>
          </div>
        </div>

      </div>
      <a
        className="project-github-link"
        href="https://github.com/8AE/tableforge"
        target="_blank"
        rel="noreferrer"
        aria-label="Open Tableforge on GitHub"
        title="Open Tableforge on GitHub"
      >
        <Github size={20} />
      </a>
      <footer className="project-build-info">
        v{appVersion} · {gitCommit}
        {desktopUpdates?.supported && (
          <button type="button" className="update-check-link" onClick={desktopUpdates.check}>
            Check for updates
          </button>
        )}
      </footer>
      {deleteTarget && (
        <div className="project-conflict-overlay" role="dialog" aria-modal="true" aria-label="Delete campaign">
          <div className="project-conflict-modal">
            <strong>Delete Campaign</strong>
            <p>
              Delete “{deleteTarget.name}”? This permanently removes the campaign and all of its boards, tokens, maps, and uploaded assets.
            </p>
            <div className="project-conflict-actions">
              <button className="btn btn-danger" onClick={() => { onDeleteProject(deleteTarget.id); setDeleteTarget(null); }}>Delete Campaign</button>
              <button className="btn btn-secondary" onClick={() => setDeleteTarget(null)} autoFocus>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {importConflict && (
        <div className="project-conflict-overlay" role="dialog" aria-modal="true" aria-label="Project import conflict">
          <div className="project-conflict-modal">
            <strong>Project Already Exists!</strong>
            <p>
              A project named {importConflict.name} ({importConflict.id}) already exists. Importing this file will overwrite all existing data,
              including tokens, maps, and local audio for this campaign.
            </p>
            <div className="project-conflict-actions">
              <button className="btn btn-danger" aria-busy={isImporting} disabled={isImporting} onClick={() => importSelectedFile(importFile, true)}>Overwrite and Replace</button>
              <button className="btn btn-secondary" onClick={() => { setImportConflict(null); setImportFile(null); }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {mapImportKind && (
        <MapImporter
          createCampaign
          onImport={(map, options) => (mapImportKind === 'inkarnate' ? importInkarnate : importDungeonScrawl)(map, { ...options, createCampaign: true })}
          onClose={() => setMapImportKind(false)}
        />
      )}
      {isBookImportOpen && (
        <div className="library-overlay" role="dialog" aria-modal="true" aria-label="Create campaign from 5e.tools">
          <div className="library-modal map-import-modal campaign-book-create-modal">
            <header className="library-modal-header">
              <div>
                <strong>Create Campaign from 5e.tools</strong>
                <span>Select a campaign book, then remove any DM or player maps you do not want.</span>
              </div>
              <button className="btn btn-icon" title="Close campaign import" onClick={() => setIsBookImportOpen(false)}><X size={18} /></button>
            </header>
            <label className="campaign-import-name">
              Campaign name
              <input value={bookCampaignName} onChange={(event) => setBookCampaignName(event.target.value)} placeholder="Defaults to the selected book title" />
            </label>
            <FiveEToolsMapImporter
              baseUrl={fiveEToolsBaseUrl}
              onBaseUrlChange={setFiveEToolsBaseUrl}
              onImportMaps={createCampaignFromBook}
              allowSingleMap={false}
              bulkActionLabel="Create campaign with selected maps"
            />
          </div>
        </div>
      )}
    </section>
  );
}

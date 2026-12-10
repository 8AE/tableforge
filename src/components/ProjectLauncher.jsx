import React, { useEffect, useRef, useState } from 'react';
import { Archive, BookOpen, ChevronRight, Download, Ellipsis, FileUp, Folder, Github, Pencil, Plus, Trash2 } from 'lucide-react';
import { InkarnateImporter } from './InkarnateImporter';
import { DungeonScrawlImporter } from './DungeonScrawlImporter';
import { FiveEToolsMapImporter } from './FiveEToolsMapImporter';
import { LogoMark } from './LogoMark';
import { DialogHeader } from './Dialog';

const appVersion = __APP_VERSION__;
const gitCommit = __GIT_COMMIT__;

const boardCountText = (project) => {
  const count = project.state?.boards?.length ?? 0;
  return `${count} ${count === 1 ? 'board' : 'boards'}`;
};

// Rename, Export and Delete for one project row.
function ProjectMenu({ project, onRename, onDelete }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const close = (focusTrigger) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    rootRef.current?.querySelector('[role="menuitem"]')?.focus();
    const onPointerDown = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onMenuKeyDown = (event) => {
    const items = [...event.currentTarget.querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement);
    const targets = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length, Home: 0, End: items.length - 1 };
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      close(event.key === 'Escape');
    } else if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      items[targets[event.key]]?.focus();
    }
  };

  const run = (action) => () => { close(false); action(); };
  return (
    <div className="launcher-menu" ref={rootRef}>
      <button ref={triggerRef} type="button" className="btn btn-icon btn-sm launcher-menu-trigger" aria-label={`Actions for ${project.name}`}
        title="Project actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ellipsis size={16} />
      </button>
      {open && (
        <div className="launcher-menu-list" role="menu" aria-label={`Actions for ${project.name}`} onKeyDown={onMenuKeyDown}>
          <button type="button" role="menuitem" tabIndex={-1} onClick={run(onRename)}><Pencil size={16} aria-hidden="true" />Rename</button>
          <a role="menuitem" tabIndex={-1} href={`/api/projects/${encodeURIComponent(project.id)}/export`} download={`${project.name}.zip`} onClick={() => close(false)}>
            <Download size={16} aria-hidden="true" />Export<small>.zip</small>
          </a>
          <hr />
          <button type="button" role="menuitem" tabIndex={-1} className="launcher-menu-danger" onClick={run(onDelete)}><Trash2 size={16} aria-hidden="true" />Delete</button>
        </div>
      )}
    </div>
  );
}

function ConfirmDialog({ label, title, children, actions }) {
  return (
    <div className="dialog-scrim">
      <div className="dialog" role="dialog" aria-modal="true" aria-label={label}>
        <header className="dialog-header"><div className="dialog-title"><h2>{title}</h2></div></header>
        <div className="dialog-body">{children}</div>
        <footer className="dialog-footer">{actions}</footer>
      </div>
    </div>
  );
}

export function ProjectLauncher({ projects, isLoading, error, onCreateProject, onOpenProject, onRenameProject, onDeleteProject, onImportProject, importDungeonScrawl, importInkarnate, desktopUpdates }) {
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

  const saveRename = (project) => {
    onRenameProject(project.id, editingName);
    setEditingId(null);
  };

  return (
    <section className="project-launcher">
      <a className="btn btn-sm launcher-github" href="https://github.com/8AE/tableforge" target="_blank" rel="noreferrer"
        aria-label="Open Tableforge on GitHub" title="Open Tableforge on GitHub">
        <Github size={16} aria-hidden="true" />GitHub
      </a>
      <div className="launcher-content">
        <LogoMark size={44} className="project-brand-mark" />
        <header className="launcher-heading">
          <h1>Open a project</h1>
          <p>Projects are saved on this host machine and shared with connected players.</p>
        </header>
        <div className="launcher-card">
          <div className="launcher-imports">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMapImportKind('dungeon-scrawl')}><FileUp size={15} aria-hidden="true" />Import Dungeon Scrawl (.ds)</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMapImportKind('inkarnate')}><FileUp size={15} aria-hidden="true" />Import Inkarnate (.ink)</button>
            <label className="btn btn-sm launcher-file-button" aria-disabled={isImporting || undefined}>
              <Archive size={15} aria-hidden="true" />Import Campaign (.zip)
              <input type="file" accept=".zip,application/zip" onChange={handleImportChange} disabled={isImporting} />
            </label>
          </div>
          {isLoading && <p className="launcher-message" role="status">Loading projects...</p>}
          {error && <p className="launcher-message form-error">{error}</p>}
          {importMessage && <p className={`launcher-message ${importMessage.includes('imported') ? 'form-success' : 'form-error'}`} role="status">{importMessage}</p>}
          {!isLoading && !error && projects.length === 0 ? (
            <div className="launcher-empty">
              <strong>No projects yet</strong>
              <span>Create a project below, or import a map or campaign above.</span>
            </div>
          ) : (
            <ul className="launcher-list" aria-label="Projects">
              {projects.map((project) => (
                <li className="launcher-row" key={project.id}>
                  {editingId === project.id ? (
                    <div className="launcher-rename">
                      <Folder size={18} aria-hidden="true" className="launcher-row-icon" />
                      <input
                        aria-label={`Rename ${project.name}`}
                        value={editingName}
                        autoFocus
                        onChange={(event) => setEditingName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') saveRename(project);
                          if (event.key === 'Escape') setEditingId(null);
                        }}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => saveRename(project)}>Save</button>
                    </div>
                  ) : (
                    <>
                      <button type="button" className="launcher-open" title={`Open ${project.name}`} onClick={() => onOpenProject(project.id)}>
                        <Folder size={18} aria-hidden="true" className="launcher-row-icon" />
                        <span className="launcher-row-name">{project.name}</span>
                      </button>
                      <span className="launcher-row-meta">{boardCountText(project)}</span>
                      <ProjectMenu project={project}
                        onRename={() => { setEditingId(project.id); setEditingName(project.name); }}
                        onDelete={() => setDeleteTarget(project)} />
                      <ChevronRight size={16} aria-hidden="true" className="launcher-row-chevron" />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="launcher-create">
            <label>
              New project
              <input
                value={name}
                placeholder="New Campaign"
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') onCreateProject(name || 'New Campaign'); }}
              />
            </label>
            <button type="button" className="btn btn-primary" onClick={() => onCreateProject(name || 'New Campaign')}><Plus size={16} aria-hidden="true" />Create project</button>
            <button type="button" className="btn btn-secondary" onClick={() => setIsBookImportOpen(true)}>
              <BookOpen size={16} aria-hidden="true" />Create from 5e.tools campaign
            </button>
          </div>
        </div>
      </div>
      <footer className="project-build-info">
        <span>v{appVersion} · {gitCommit}</span>
        {desktopUpdates?.supported && (
          <>
            <span aria-hidden="true">·</span>
            <button type="button" className="update-check-link" onClick={desktopUpdates.check}>
              Check for updates
            </button>
          </>
        )}
      </footer>
      {deleteTarget && (
        <ConfirmDialog label="Delete campaign" title="Delete Campaign" actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)} autoFocus>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={() => { onDeleteProject(deleteTarget.id); setDeleteTarget(null); }}>Delete Campaign</button>
        </>}>
          <p>Delete “{deleteTarget.name}”? This permanently removes the campaign and all of its boards, tokens, maps, and uploaded assets.</p>
        </ConfirmDialog>
      )}
      {importConflict && (
        <ConfirmDialog label="Project import conflict" title="Project Already Exists!" actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => { setImportConflict(null); setImportFile(null); }}>Cancel</button>
          <button type="button" className="btn btn-danger" aria-busy={isImporting} disabled={isImporting} onClick={() => importSelectedFile(importFile, true)}>Overwrite and Replace</button>
        </>}>
          <p>
            A project named {importConflict.name} ({importConflict.id}) already exists. Importing this file will overwrite all existing data,
            including tokens, maps, and local audio for this campaign.
          </p>
        </ConfirmDialog>
      )}
      {mapImportKind && (
        <MapImporter
          createCampaign
          onImport={(map, options) => (mapImportKind === 'inkarnate' ? importInkarnate : importDungeonScrawl)(map, { ...options, createCampaign: true })}
          onClose={() => setMapImportKind(false)}
        />
      )}
      {isBookImportOpen && (
        <div className="dialog-scrim">
          <div className="dialog fiveetools-dialog" role="dialog" aria-modal="true" aria-label="Create campaign from 5e.tools">
            <DialogHeader title="Create Campaign from 5e.tools" caption="Select a campaign book, then remove any DM or player maps you do not want."
              closeLabel="Close campaign import" onClose={() => setIsBookImportOpen(false)} />
            <div className="dialog-body">
              <label>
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
        </div>
      )}
    </section>
  );
}

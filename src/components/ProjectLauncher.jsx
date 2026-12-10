import React, { useEffect, useRef, useState } from 'react';
import { Archive, BookOpen, ChevronRight, Download, Ellipsis, FileUp, Folder, Github, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { InkarnateImporter } from './InkarnateImporter';
import { DungeonScrawlImporter } from './DungeonScrawlImporter';
import { FiveEToolsMapImporter } from './FiveEToolsMapImporter';
import { LogoMark } from './LogoMark';
import { Dialog, DialogHeader } from './Dialog';

const appVersion = __APP_VERSION__;
const gitCommit = __GIT_COMMIT__;

const boardCountText = (project) => {
  const count = project.state?.boards?.length ?? 0;
  return `${count} ${count === 1 ? 'board' : 'boards'}`;
};

// Rename, Export and Delete for one project row.
function ProjectMenu({ project, onRename, onDelete, focusTrigger = false }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const close = (focusTrigger) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  };

  // After a rename ends, focus comes back to this row's trigger, again after
  // the saved list re-renders (moving a row in the DOM drops its focus).
  useEffect(() => {
    if (focusTrigger) triggerRef.current?.focus();
  }, [focusTrigger, project]);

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

  const run = (action, focusTriggerFirst = false) => () => { close(focusTriggerFirst); action(); };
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
          <button type="button" role="menuitem" tabIndex={-1} className="launcher-menu-danger" onClick={run(onDelete, true)}><Trash2 size={16} aria-hidden="true" />Delete</button>
        </div>
      )}
    </div>
  );
}

function ConfirmDialog({ label, title, children, actions, busy, onClose }) {
  return (
    <Dialog label={label} busy={busy} onClose={onClose}>
      <header className="dialog-header"><div className="dialog-title"><h2>{title}</h2></div></header>
      <div className="dialog-body">{children}</div>
      <footer className="dialog-footer">{actions}</footer>
    </Dialog>
  );
}

export function ProjectLauncher({ projects, isLoading, error, onCreateProject, onOpenProject, onRenameProject, onDeleteProject, onImportProject, importDungeonScrawl, importInkarnate, desktopUpdates }) {
  const [name, setName] = useState('');
  const isChecking = desktopUpdates?.state?.status === 'checking';
  const isEmpty = !isLoading && !error && projects.length === 0;
  const [editingId, setEditingId] = useState(null);
  const [focusMenuId, setFocusMenuId] = useState(null);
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

  const endRename = (project) => {
    setEditingId(null);
    setFocusMenuId(project.id);
  };

  // A blank name keeps the old one.
  const saveRename = (project) => {
    const nextName = editingName.trim();
    if (nextName && nextName !== project.name) onRenameProject(project.id, nextName);
    endRename(project);
  };

  // An empty field creates "New Campaign"; the usual naming adds a number when that name is taken.
  const createNamedProject = () => onCreateProject(name.trim() || 'New Campaign');

  return (
    <section className="project-launcher" onPointerDownCapture={() => setFocusMenuId(null)} onKeyDownCapture={() => setFocusMenuId(null)}>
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
          {isEmpty ? (
            <div className="launcher-empty">
              <span className="launcher-empty-icon" aria-hidden="true"><Folder size={20} /></span>
              <strong>No projects yet</strong>
              <p>Create a project below, or import a map or campaign above.</p>
              <button type="button" className="btn btn-primary" onClick={createNamedProject}><Plus size={16} aria-hidden="true" />New campaign</button>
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
                          // preventDefault: focus moves to the menu button, which must not take this Enter as a click.
                          if (event.key === 'Enter') { event.preventDefault(); saveRename(project); }
                          if (event.key === 'Escape') { event.preventDefault(); endRename(project); }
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
                        onDelete={() => setDeleteTarget(project)}
                        focusTrigger={focusMenuId === project.id} />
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
                onKeyDown={(event) => { if (event.key === 'Enter') createNamedProject(); }}
              />
            </label>
            {/* On the empty view the empty state's New campaign is the one black primary. */}
            <button type="button" className={isEmpty ? 'btn btn-secondary' : 'btn btn-primary'} onClick={createNamedProject}><Plus size={16} aria-hidden="true" />Create project</button>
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
            <span className="update-check-slot" aria-live="polite">
              <button type="button" className="update-check-link" aria-disabled={isChecking || undefined}
                onClick={() => { if (!isChecking) desktopUpdates.check(); }}>
                {isChecking ? <><Loader2 size={12} className="update-spin" aria-hidden="true" />Checking…</> : 'Check for updates'}
              </button>
              <span className="update-check-sizer" aria-hidden="true">Check for updates</span>
            </span>
          </>
        )}
      </footer>
      {deleteTarget && (
        <ConfirmDialog label="Delete campaign" title="Delete Campaign" onClose={() => setDeleteTarget(null)} actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)} autoFocus>Cancel</button>
          <button type="button" className="btn btn-danger-solid" onClick={() => { onDeleteProject(deleteTarget.id); setDeleteTarget(null); }}>Delete Campaign</button>
        </>}>
          <p>Delete “{deleteTarget.name}”? This permanently removes the campaign and all of its boards, tokens, maps, and uploaded assets.</p>
        </ConfirmDialog>
      )}
      {importConflict && (
        <ConfirmDialog label="Project import conflict" title="Project Already Exists!" busy={isImporting} onClose={() => { setImportConflict(null); setImportFile(null); }} actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => { setImportConflict(null); setImportFile(null); }} disabled={isImporting} autoFocus>Cancel</button>
          <button type="button" className="btn btn-danger-solid" aria-busy={isImporting} disabled={isImporting} onClick={() => importSelectedFile(importFile, true)}>Overwrite and Replace</button>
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
        <Dialog className="fiveetools-dialog" label="Create campaign from 5e.tools" onClose={() => setIsBookImportOpen(false)}>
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
        </Dialog>
      )}
    </section>
  );
}

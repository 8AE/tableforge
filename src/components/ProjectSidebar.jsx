import React, { useEffect, useRef } from 'react';
import { Ellipsis, Home, Keyboard, Library, PanelLeftClose, PanelLeftOpen, Plus, Settings, Users, WandSparkles } from 'lucide-react';
import { LogoMark } from './LogoMark';
import { startPlayerDrag } from './Topbar';

function SidebarMenu({ label, icon, children, className }) {
  return (
    <details className={className}>
      <summary title={label} aria-label={label} onClick={(event) => {
        event.preventDefault();
        const menu = event.currentTarget.parentElement;
        if (menu.open) {
          menu.open = false;
          return;
        }
        for (const other of menu.closest('.project-sidebar').querySelectorAll('details[open]')) other.open = false;
        menu.open = true;
        menu.querySelector('.project-sidebar-menu button:not(:disabled)')?.focus();
      }}>{icon}</summary>
      <div className="project-sidebar-menu" onClick={(event) => {
        if (event.target.closest('button')) {
          const menu = event.currentTarget.parentElement;
          menu.open = false;
          menu.querySelector('summary').focus();
        }
      }}>
        {children}
      </div>
    </details>
  );
}

export function ProjectSidebar({
  name, boards, boardId, startingBoardId, confirmedBoardId, collapsed, onToggle, onHome, onLibrary, spellLibraryOpen, onSpellLibrary, onShortcuts, onOpenSettings,
  addOptions, onSelect, onSettings, onDuplicate, onDelete, onPublish, canPublish,
}) {
  const sidebarRef = useRef(null);
  useEffect(() => {
    const closeOutside = (event) => {
      for (const menu of sidebarRef.current?.querySelectorAll('details[open]') ?? []) {
        if (!menu.contains(event.target)) menu.open = false;
      }
    };
    document.addEventListener('click', closeOutside);
    return () => document.removeEventListener('click', closeOutside);
  }, []);

  return (
    <aside ref={sidebarRef} className={`project-sidebar ${collapsed ? 'project-sidebar-collapsed' : ''}`} aria-label="Project navigation">
      <div className="project-sidebar-brand">
        <div><LogoMark size={22} /><strong>TableForge</strong></div>
        <button type="button" className="btn btn-icon" aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!collapsed} onClick={onToggle}>
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
      <nav aria-label="Project actions">
        <button type="button" className="project-nav-row" onClick={onHome}><Home size={16} /><span>Project home</span></button>
        <SidebarMenu className="add-board-menu" label="Add new board" icon={<><Plus size={16} /><span>Add new board</span></>}>
          {addOptions.map(([label, run]) => <button type="button" key={label} onClick={run}>{label}</button>)}
        </SidebarMenu>
        <button type="button" className="project-nav-row" onClick={onLibrary}><Library size={16} /><span>Token library</span></button>
        <button type="button" className="project-nav-row" aria-haspopup="dialog" aria-expanded={spellLibraryOpen} onClick={onSpellLibrary}><WandSparkles size={16} /><span>Spell library</span></button>
        <button type="button" className="project-nav-row" onClick={onShortcuts}><Keyboard size={16} /><span>Keyboard shortcuts</span></button>
      </nav>
      <div className="project-sidebar-section"><span title={name}>{name}</span><span>{boards.length} {boards.length === 1 ? 'board' : 'boards'}</span></div>
      <nav className="project-board-list" aria-label="Boards" hidden={collapsed}>
        {boards.map((board) => {
          const confirmed = confirmedBoardId === board.id;
          const starting = startingBoardId === board.id;
          const marker = confirmed ? 'Players here' : starting ? 'Players will start here' : undefined;
          const current = boardId === board.id;
          return (
            <div key={board.id} className={`project-board-row${confirmed ? ' players-here' : starting ? ' players-start-here' : ''}`}
              onDragOver={(event) => {
                if (canPublish && !confirmed && event.dataTransfer.types.includes('application/x-tableforge-players')) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }
              }}
              onDrop={(event) => {
                if (canPublish && !confirmed && event.dataTransfer.getData('application/x-tableforge-players')) {
                  event.preventDefault();
                  onPublish(board.id);
                }
              }}
            >
              <button type="button" className="project-board-select" aria-current={current ? 'true' : undefined}
                aria-label={board.name} aria-description={marker}
                title={marker ? `${board.name} · ${marker}` : board.name} onClick={() => onSelect(board.id)}>
                <span className="board-player-pin" draggable={confirmed && canPublish} onDragStart={confirmed ? startPlayerDrag : undefined}>
                  {marker && <Users size={16} aria-hidden="true" />}
                </span>
                <span className="project-board-name">{board.name}</span>
              </button>
              <SidebarMenu className="board-row-menu" label={`Actions for ${board.name}`} icon={<Ellipsis size={16} />}>
                <button type="button" onClick={() => onPublish(board.id)} disabled={!canPublish || confirmed || starting}>
                  {confirmed ? 'Players here' : starting ? 'Players will start here' : 'Bring players here'}
                </button>
                <button type="button" onClick={() => onSettings(board.id)}>Board settings</button>
                <button type="button" onClick={() => onDuplicate(board.id)}>Duplicate board</button>
                <button type="button" className="sidebar-menu-danger" onClick={() => onDelete(board)} disabled={boards.length <= 1}>Delete board</button>
              </SidebarMenu>
            </div>
          );
        })}
      </nav>
      <nav className="project-sidebar-footer" aria-label="App settings">
          <button type="button" className="project-nav-row" aria-label="Settings" title="Settings" aria-haspopup="dialog" onClick={onOpenSettings}><Settings size={16} /><span>Settings</span></button>
      </nav>
    </aside>
  );
}

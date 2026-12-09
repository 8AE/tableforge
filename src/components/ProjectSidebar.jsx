import React from 'react';
import { Ellipsis, Home, Keyboard, Library, PanelLeftClose, PanelLeftOpen, Plus, Users } from 'lucide-react';
import { LogoMark } from './LogoMark';
import { startPlayerDrag } from './Topbar';

function SidebarMenu({ label, icon, children, className }) {
  return (
    <details className={className}>
      <summary title={label} aria-label={label}>{icon}</summary>
      <div className="project-sidebar-menu" onClick={(event) => {
        if (event.target.closest('button')) event.currentTarget.parentElement.open = false;
      }}>
        {children}
      </div>
    </details>
  );
}

export function ProjectSidebar({
  name, boards, boardId, playerBoardId, confirmedBoardId, collapsed, onToggle, onHome, onLibrary, onShortcuts,
  addOptions, onSelect, onSettings, onDuplicate, onDelete, onPublish, canPublish, retryBoardId,
}) {
  return (
    <aside className={`project-sidebar ${collapsed ? 'project-sidebar-collapsed' : ''}`} aria-label="Project navigation">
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
        <button type="button" className="project-nav-row" onClick={onShortcuts}><Keyboard size={16} /><span>Keyboard shortcuts</span></button>
      </nav>
      <div className="project-sidebar-section"><span title={name}>{name}</span><span>{boards.length} {boards.length === 1 ? 'board' : 'boards'}</span></div>
      <nav className="project-board-list" aria-label="Boards" hidden={collapsed}>
        {boards.map((board) => {
          const playersHere = playerBoardId === board.id;
          const confirmed = confirmedBoardId === board.id;
          const current = boardId === board.id;
          return (
            <div key={board.id} className={`project-board-row${playersHere ? ' players-here' : ''}`}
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
                aria-label={board.name} aria-description={playersHere ? 'Players are here' : undefined}
                title={playersHere ? `${board.name} · Players are here` : board.name} onClick={() => onSelect(board.id)}>
                <span className="board-player-pin" draggable={playersHere && canPublish} onDragStart={playersHere ? startPlayerDrag : undefined}>
                  {playersHere && <Users size={16} aria-hidden="true" />}
                </span>
                <span className="project-board-name">{board.name}</span>
              </button>
              <SidebarMenu className="board-row-menu" label={`Actions for ${board.name}`} icon={<Ellipsis size={16} />}>
                <button type="button" onClick={() => onPublish(board.id)} disabled={!canPublish || (confirmed && retryBoardId !== board.id)}>
                  {retryBoardId === board.id ? 'Try again' : 'Publish this board to players'}
                </button>
                <button type="button" onClick={() => onSettings(board.id)}>Board settings</button>
                <button type="button" onClick={() => onDuplicate(board.id)}>Duplicate board</button>
                <button type="button" className="sidebar-menu-danger" onClick={() => onDelete(board)} disabled={boards.length <= 1}>Delete board</button>
              </SidebarMenu>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

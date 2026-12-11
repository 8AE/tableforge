import React, { useEffect, useState } from 'react';
import { DungeonMasterPortal } from './components/DungeonMasterPortal';
import { PlayerViewer } from './components/PlayerViewer';
import { ProjectLauncher } from './components/ProjectLauncher';
import { UpdateNotice } from './components/UpdateNotice';
import { useDesktopUpdates } from './hooks/useDesktopUpdates';
import { useSyncedBoard } from './hooks/useSyncedBoard';


export function App() {
  const [spellNoticeHost, setSpellNoticeHost] = useState(null);
  const [mode] = useState(() => new URLSearchParams(window.location.search).get('view') === 'player' ? 'player' : 'dm');
  const {
    state,
    playerState,
    reportPlayerBoard,
    locations,
    updateLocations,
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
          projects={projects}
          locations={locations}
          updateLocations={updateLocations}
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
          desktopUpdates={desktopUpdates}
          spellNoticeHost={spellNoticeHost}
        />
      ) : (
        <PlayerViewer reportPlayerBoard={reportPlayerBoard} state={playerState} projectId={playerProjectId} updateProjectState={updateProjectState} />
      )}
      {mode === 'dm' && <div className="toast-stack">
        <div ref={setSpellNoticeHost} />
        <UpdateNotice updates={desktopUpdates} />
      </div>}
    </main>
  );
}

import { migrateState } from './board.js';

export function isProjectPayload(payload) {
  return Array.isArray(payload?.projects);
}

function isNewer(a, b) {
  return new Date(a?.updatedAt || 0).getTime() > new Date(b?.updatedAt || 0).getTime();
}

export function pollRequestEtag(validator, pendingProjectId) {
  // A pending save can mask server data. Recheck when that save settles.
  return validator && validator.pendingProjectId === pendingProjectId ? validator.etag : null;
}

export function mergeProjects(current, incoming, pendingProjectId) {
  const byId = new Map(current.map((project) => [project.id, project]));
  const next = incoming.map((project) => {
    const local = byId.get(project.id);
    if (local && ((local.updatedAt && local.updatedAt === project.updatedAt)
      || (pendingProjectId === project.id && isNewer(local, project)))) return local;
    if (local && pendingProjectId === project.id) {
      // An upload can bump the stamp while a local edit is still waiting to be
      // sent. Keep the unsaved state and take the server's asset list and stamp.
      return {
        ...local,
        updatedAt: project.updatedAt || local.updatedAt,
        assets: Array.isArray(project.assets) ? project.assets : local.assets,
      };
    }
    return { ...project, state: migrateState(project.state) };
  });
  return next.length === current.length && next.every((project, index) => project === current[index])
    ? current
    : next;
}

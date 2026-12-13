import { normalizeBoard } from '../src/lib/board.js';
import { playerCanSeeDoor } from '../src/lib/lighting5e.js';
import { getTvSpellVisibility } from '../src/lib/spellOccluders.js';

// The caller has located the stored door. Compute sight on a normalized copy
// so checking a click never rewrites legacy board fields.
export function doorVisibleToPlayer(board, doorId, player) {
  if (!board.lighting?.enabled) return true;
  const normalized = normalizeBoard(board);
  const tile = normalized.tileSize || 42;
  const { scene } = getTvSpellVisibility(normalized, tile, typeof player === 'string' ? player : '');
  const door = normalized.doors.find((item) => item.id === doorId);
  return Boolean(door && playerCanSeeDoor(door, scene, tile));
}

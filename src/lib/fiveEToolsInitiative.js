import { isHexBoard, tokenFootprint } from './board.js';
import { CONDITION_IDS, entryId, normalizeCombat, parseHpValue } from './combat.js';
import { normalizeHp } from './combatState.js';

export const MAX_SAVE_BYTES = 5 * 1024 * 1024;
const noTracker = 'No Initiative Tracker found in this file.';
const list = (value) => Array.isArray(value) ? value : [];
const text = (value) => typeof value === 'string' ? value.trim() : '';
const key = (value) => text(value).toLowerCase();
const positive = (value) => Math.max(1, integer(value) ?? 1);

function integer(value) {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  return Number.isSafeInteger(value) ? value : null;
}

function readRow(row, inverted) {
  const baseName = text(row.n) || text(row.n?.n);
  const name = text(row.n_m) || text(row.n?.m) || text(row.n_d) || text(row.n?.d) || baseName;
  if (!name) return null;
  if (name.length > 512) throw new Error('Use combatant names of 512 characters or fewer.');
  const conditions = new Set();
  const skipped = new Set();
  for (const item of list(row.c)) {
    const label = text(item?.n) || text(item?.name);
    const id = key(label);
    if (CONDITION_IDS.includes(id) || id === 'invisible' || id === 'exhausted') conditions.add(id);
    else if (label) skipped.add(label);
  }
  return {
    name, baseName: baseName || name, source: text(row.s), ordinal: positive(row.o),
    initiative: integer(row.i), active: row.a === true, hidden: row.v === false,
    current: integer(row.h), max: parseHpValue(integer(row.g)), inverted,
    invisible: conditions.has('invisible'), exhausted: conditions.has('exhausted'),
    conditions: CONDITION_IDS.filter((id) => conditions.has(id)), skipped: [...skipped],
  };
}

function readTracker(state) {
  if (state.r.length > 500) throw new Error('Choose a tracker with 500 combatants or fewer.');
  const rows = state.r.map((row) => readRow(row || {}, state.wId === true)).filter(Boolean);
  const nameless = state.r.length - rows.length;
  const alpha = state.s === 'ALPHA';
  const direction = (state.d || (alpha ? 'ASC' : 'DESC')) === 'ASC' ? 1 : -1;
  rows.sort((a, b) => {
    if (!alpha && a.initiative !== b.initiative) {
      if (a.initiative == null) return 1;
      if (b.initiative == null) return -1;
      return direction * (a.initiative - b.initiative);
    }
    const byName = key(a.name).localeCompare(key(b.name));
    return (alpha ? direction : 1) * byName || a.ordinal - b.ordinal;
  });
  return { round: positive(state.n), rows, nameless, skipped: [...new Set(rows.flatMap((row) => row.skipped))] };
}

export function parseInitiative(input) {
  if (input.length > MAX_SAVE_BYTES || new TextEncoder().encode(input).length > MAX_SAVE_BYTES) {
    throw new Error('Choose a save under 5 MB.');
  }
  let root;
  try { root = JSON.parse(input); }
  catch { throw new Error('Invalid JSON. Check the file or paste the full save.'); }
  if (Array.isArray(root?.r)) return [readTracker(root)];
  // Read only known fields. Slot ids are untrusted and never copied onto an object.
  const saves = root?.sls;
  const slots = Object.entries(saves && typeof saves === 'object' ? saves : {}).filter(([id]) => !['__proto__', 'constructor', 'prototype'].includes(id));
  slots.sort(([a], [b]) => Number(b === root.sla) - Number(a === root.sla));
  const trackers = [];
  for (const slot of [root, ...slots.map(([, value]) => value)]) {
    for (const panel of [...list(slot?.ps), ...list(slot?.ex)]) {
      // A tabbed container can repeat the active tab's type and state.
      const tabs = list(panel?.a);
      for (const tab of tabs.length ? tabs : [panel]) {
        if (tab?.t !== 5 || !Array.isArray(tab.s?.r)) continue;
        if (trackers.length >= 500) throw new Error('Choose a save with 500 trackers or fewer.');
        trackers.push(readTracker(tab.s));
      }
    }
  }
  if (!trackers.length) throw new Error(noTracker);
  return trackers;
}

function splitName(label) {
  const full = key(label);
  const suffix = full.match(/(?:\((\d+)\)|(\d+))$/);
  return { full, base: suffix ? full.slice(0, suffix.index).trim() : full,
    number: suffix ? Number(suffix[1] || suffix[2]) : null };
}

export function matchInitiative(rows, tokens) {
  const candidates = tokens.map(({ label, id }) => ({ ...splitName(label), id }));
  const groups = new Map();
  for (const candidate of candidates) {
    if (!groups.has(candidate.base)) groups.set(candidate.base, []);
    groups.get(candidate.base).push(candidate);
  }
  const used = new Set();
  const matches = rows.map(() => null);
  const names = rows.map((row) => splitName(row.name));
  // Reserve exact labels before allowing a base-name match to claim them.
  for (const pass of ['exact', 'ordinal', 'base']) {
    rows.forEach((row, index) => {
      if (matches[index]) return;
      const { full, base, number } = names[index];
      const group = groups.get(base) || [];
      const unnumbered = group.every((item) => item.number == null);
      const match = group.find((candidate) => {
        if (used.has(candidate.id)) return false;
        if (pass === 'exact') return full === candidate.full && (number != null || (row.ordinal === 1 && group.length === 1));
        if (pass === 'ordinal') return candidate.number === (number ?? row.ordinal);
        return unnumbered && row.ordinal === 1;
      });
      if (match) {
        matches[index] = match.id;
        used.add(match.id);
      }
    });
  }
  return matches;
}

export function importedHp(row, token) {
  const max = row.max || token?.hp?.max || parseHpValue(token?.meta?.hp);
  if (!max) return undefined;
  const cur = row.current == null ? token?.hp?.cur ?? max : row.inverted ? max - row.current : row.current;
  return normalizeHp({ cur, max, temp: token?.hp?.temp });
}

function mapStats(row, token = {}) {
  const hp = importedHp(row, token);
  return {
    hp, conditions: row.conditions, invisible: row.invisible || Boolean(token.invisible),
    exhaustion: token.exhaustion || Number(row.exhausted),
    ...(token.autoDead && hp?.cur > 0 && { dead: false, autoDead: false }),
  };
}

function stagingArea(board, viewport = {}) {
  const left = Math.max(0, Math.ceil(viewport.x || 0));
  const right = Math.min(board.columns, Math.floor(viewport.right ?? board.columns));
  const top = Math.max(0, Math.ceil(viewport.y || 0));
  const occupied = board.tokens.map((token) => ({ x: token.x, y: token.y, ...tokenFootprint(token) }));
  let x = left, y = top;
  return (size) => {
    const lastX = Math.max(0, board.columns - size);
    const lastY = Math.max(0, board.rows - size);
    const start = Math.min(left, lastX);
    const end = Math.max(start, right - size);
    // Scan visible columns first. Continue from the board origin if we run out of rows.
    for (let pass = 0; pass < 2; pass++) {
      const limit = pass ? lastX : end;
      for (; y <= lastY; y++, x = pass ? 0 : start) {
        for (; x <= limit; x++) {
          if (occupied.some((box) => x < box.x + box.width && x + size > box.x
            && y < box.y + box.height && y + size > box.y)) continue;
          occupied.push({ x, y, width: size, height: size });
          const position = { x, y };
          x += size;
          return position;
        }
      }
      x = y = 0;
    }
    return { x: start, y: Math.min(top, lastY) };
  };
}

function spawn(board, row, { id, template }, stats, place) {
  const hex = isHexBoard(board);
  const size = hex ? 1 : template?.size || 1;
  return {
    color: row.source ? '#df5d52' : '#3ea7ff', image: '', visionEnabled: false, ...template,
    ...stats, id, label: row.name, size, ...place(size), tokenKind: hex ? 'hex50' : 'creature',
    layer: row.hidden ? 'dm' : 'player', visible: true, side: row.source || row.hidden ? 'foe' : 'party',
  };
}

// Each plan item supplies an existing tokenId, or a fresh id and optional bestiary template.
// Allocate ids and finish any network access before entering the board edit.
export function applyInitiative(board, tracker, plan, mode = 'replace', viewport) {
  const tokens = [...board.tokens];
  const indices = new Map(tokens.map(({ id }, index) => [id, index]));
  const combatants = [...(board.combat.combatants || [])];
  const place = stagingArea(board, viewport);
  const hidden = [];
  let matched = 0, spawned = 0, exhausted = false;
  const merge = mode === 'merge';
  const existing = board.combat.order;
  const previousEntries = new Map(existing.map((entry) => [entryId(entry), entry]));
  const imported = tracker.rows.map((row, index) => {
    const choice = plan[index];
    const at = indices.get(choice.tokenId);
    if (choice.tokenId && at == null) throw new Error('A matched token left the board. Check the preview and try again.');
    const token = tokens[at];
    const stats = mapStats(row, token || choice.template);
    if (row.exhausted && !token?.exhaustion) exhausted = true;
    const initiative = row.initiative;
    if (token) {
      matched++;
      const hide = row.hidden && token.layer !== 'dm' && token.visible !== false;
      if (hide) hidden.push(token.label);
      tokens[at] = { ...token, ...stats, ...(hide && { visible: false }) };
      return { ...(merge && previousEntries.get(token.id)), tokenId: token.id, initiative };
    }
    if (choice.trackerOnly) {
      const { name, source, baseName, hidden, current, inverted } = row;
      combatants.push({ id: choice.id, name, source, baseName, hidden, initiative, ...stats,
        ...(!stats.hp && current != null && { pendingHp: current, inverted }) });
      return { combatantId: choice.id, initiative };
    }
    spawned++;
    tokens.push(spawn(board, row, choice, stats, place));
    return { tokenId: choice.id, initiative };
  });
  const ids = new Set(imported.map(entryId));
  const order = merge ? [...imported, ...existing.filter((entry) => !ids.has(entryId(entry)))] : imported;
  const active = tracker.rows.findIndex((row) => row.active);
  const previous = entryId(existing[board.combat.turn]);
  const turn = active >= 0 ? active : Math.max(0, order.findIndex((entry) => entryId(entry) === previous));
  const combat = normalizeCombat({ ...board.combat, order, combatants, turn, active: active >= 0 || board.combat.active }, tokens);
  const round = merge ? Math.max(board.round, tracker.round) : tracker.round;
  const count = imported.length;
  const summary = [
    `Imported ${count} combatant${count === 1 ? '' : 's'} (${matched} matched, ${spawned} spawned, ${count - matched - spawned} tracker-only).`,
    tracker.nameless && `Skipped ${tracker.nameless} row${tracker.nameless === 1 ? '' : 's'} with no name.`,
    tracker.skipped.length && `Skipped conditions: ${tracker.skipped.join(', ')}.`,
    exhausted && 'Exhausted imported as level 1.',
    hidden.length && `Hidden from players: ${hidden.join(', ')}.`,
  ].filter(Boolean).join(' ');
  return { board: { ...board, round, tokens, combat }, summary };
}

export function placeCombatant(board, combatantId, choice, viewport) {
  const row = board.combat.combatants?.find(({ id }) => id === combatantId);
  if (!row) return board;
  const { conditions, invisible, exhaustion } = row;
  const hp = row.hp || importedHp({ current: row.pendingHp, inverted: row.inverted }, choice.template);
  const token = spawn(board, row, choice, { hp, conditions, invisible, exhaustion }, stagingArea(board, viewport));
  const tokens = [...board.tokens, token];
  const order = board.combat.order.map((entry) => entry.combatantId === combatantId
    ? { tokenId: token.id, initiative: entry.initiative, skip: entry.skip } : entry);
  return { ...board, tokens, combat: normalizeCombat({ ...board.combat, order }, tokens) };
}

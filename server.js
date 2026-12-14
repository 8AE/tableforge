import express from 'express';
import fs from 'node:fs/promises';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ZipArchive } from 'archiver';
import multer from 'multer';
import unzipper from 'unzipper';
import { projectForPlayer, stageForPlayer } from './src/lib/projectSync.js';
import { makeProject, normalizeTvStage, normalizeBoard, normalizeLibraryToken } from './src/lib/board.js';
import { makeFiveEToolsMapBoard, normalizeFiveEToolsBaseUrl } from './src/lib/fiveETools.js';
import { ImportError } from './src/lib/importErrors.js';
import { mergeSettings, normalizeSettings } from './src/lib/settings.js';
import { hasProjectBoards, isPlainBoard, normalizeProjectSpells } from './server/projectSpells.js';
import { doorVisibleToPlayer } from './server/playerDoor.js';
import { createLiveChannel, createRateLimit } from './server/liveChannel.js';
import { createPlayerPresence, playerLocationsHeader } from './server/playerPresence.js';
import { detectImageFormat, fetchRemoteJson, fetchRemoteImage, remoteErrorBody } from './server/remoteContent.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || '0.0.0.0';
const dataDir = process.env.TABLEFORGE_DATA_DIR || path.join(__dirname, 'data');
const legacyDataFile = path.join(dataDir, 'projects.json');
const openProjectFile = path.join(dataDir, 'open-project.json');
const settingsFile = path.join(dataDir, 'settings.json');
let settingsWrites = Promise.resolve();
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const audioExtensions = new Set(['.mp3', '.wav']);
const videoExtensions = new Set(['.mp4', '.webm', '.mov']);
const immutableCacheControl = 'public, max-age=31536000, immutable';
const assetHashPattern = /^sha256-([0-9a-f]{64})-/;

async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

const maxProjectAssetUploadBytes = 1024 * 1024 * 1024;
const upload = multer({
  storage: multer.diskStorage({
    destination: async (_request, _file, callback) => {
      try {
        const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-asset-upload-'));
        callback(null, tempDir);
      } catch (error) {
        callback(error);
      }
    },
    filename: (_request, file, callback) => {
      callback(null, `${Date.now()}-${randomUUID()}${path.extname(file.originalname || '.asset')}`);
    },
  }),
  limits: { fileSize: maxProjectAssetUploadBytes },
});
const importUpload = multer({
  storage: multer.diskStorage({
    destination: async (_request, _file, callback) => {
      try {
        const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tableforge-import-upload-'));
        callback(null, tempDir);
      } catch (error) {
        callback(error);
      }
    },
    filename: (_request, file, callback) => {
      callback(null, `${Date.now()}-${randomUUID()}${path.extname(file.originalname || '.zip')}`);
    },
  }),
  limits: { fileSize: 250 * 1024 * 1024 },
});

const live = createLiveChannel();
const pointerLimit = 512;
app.head('/api/live', (_request, response) => response.set('Allow', 'GET').sendStatus(405));
app.get('/api/live', live.subscribe);
app.post('/api/live/pointer', (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  if (Number(request.get('Content-Length')) > pointerLimit) {
    return response.status(413).json({ error: 'Pointer body too large.' });
  }
  next();
}, express.json({ limit: pointerLimit }), (request, response) => {
  const client = (request.get('X-Live-Client') || '').slice(0, 64);
  const { status, error } = live.publish(request.body, request.socket.remoteAddress, client);
  if (status === 429) response.set('Retry-After', '1');
  if (error) return response.status(status).json({ error });
  response.status(status).end();
}, (error, _request, response, _next) => {
  response.status(error.status || 400).json({ error: 'Invalid pointer body.' });
});

const playerDoorRoute = '/api/projects/:id/player-door';
const allowDoor = createRateLimit(16);
app.post(playerDoorRoute, express.json({ limit: '1kb' }), (request, response, next) => {
  if (!allowDoor(request.ip)) return response.set('Retry-After', '1').sendStatus(429);
  next();
}, (error, _request, response, _next) => response.sendStatus(error.status || 400));

app.use(express.json({ limit: '50mb' }));
app.use((_request, response, next) => {
  response.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      // SHA-256 of the first-paint theme script in index.html.
      "script-src 'self' 'sha256-alymqleni0JbDd397XIPVhcxgtaKaFd6CPMGsAnrDrQ='",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self' http: https: ws: wss:",
    ].join('; '),
  );
  next();
});

function projectDir(projectId) {
  return path.join(dataDir, projectId);
}

function projectFile(projectId) {
  return path.join(projectDir(projectId), 'project.json');
}

function projectAssetDir(projectId, bucket) {
  return path.join(projectDir(projectId), 'assets', bucket);
}

function isProjectId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_.-]+$/.test(value) && !value.includes('..');
}

function sanitizeFilename(value) {
  const extension = path.extname(value || '').toLowerCase();
  const basename = path.basename(value || 'asset', extension)
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'asset';
  return `${basename}${extension}`;
}

function sanitizeArchiveName(value) {
  const basename = String(value || 'project')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'project';
  return `${basename}.zip`;
}

function getAssetBucket(file, requestedType = '') {
  const extension = path.extname(file.originalname || '').toLowerCase();
  const assetType = String(requestedType || '').toLowerCase();
  if (file.mimetype?.startsWith('audio/') || audioExtensions.has(extension)) return 'audio';
  if (file.mimetype?.startsWith('video/') || videoExtensions.has(extension)) return 'videos';
  if (file.mimetype?.startsWith('image/') || imageExtensions.has(extension)) return 'images';
  if (assetType === 'audio') return 'audio';
  if (assetType === 'video') return 'videos';
  if (assetType === 'image') return 'images';
  return null;
}

function getAssetCategory(file, fallback = '') {
  const normalized = String(fallback || '').trim().toLowerCase();
  if (['map', 'token', 'handout', 'token-thumbnail', 'map-thumbnail', 'music', 'audio', 'image', 'video'].includes(normalized)) return normalized;
  if (file.mimetype?.startsWith('video/')) return 'video';
  return file.mimetype?.startsWith('audio/') ? 'audio' : 'image';
}

function isAllowedAsset(file, bucket) {
  const extension = path.extname(file.originalname || '').toLowerCase();
  if (bucket === 'images') return imageExtensions.has(extension);
  if (bucket === 'audio') return audioExtensions.has(extension);
  if (bucket === 'videos') return videoExtensions.has(extension);
  return false;
}

function mimeTypeForExtension(extension) {
  if (extension === '.png') return 'image/png';
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.mp3') return 'audio/mpeg';
  if (extension === '.wav') return 'audio/wav';
  if (extension === '.mp4') return 'video/mp4';
  if (extension === '.webm') return 'video/webm';
  if (extension === '.mov') return 'video/quicktime';
  return 'application/octet-stream';
}

function supportedAssetExtension(value) {
  const extension = path.extname(value || '').toLowerCase();
  return imageExtensions.has(extension) || audioExtensions.has(extension) || videoExtensions.has(extension) ? extension : '';
}

function remoteAssetOriginalName(displayName, remotePathname, extension) {
  const fallbackName = path.basename(decodeURIComponent(remotePathname || '')) || 'remote-map';
  const rawName = String(displayName || fallbackName).trim() || fallbackName;
  return sanitizeFilename(`${rawName}${extension && !supportedAssetExtension(rawName) ? extension : ''}`);
}

async function isHandoutImage(file) {
  const type = mimeTypeForExtension(path.extname(file.originalname).toLowerCase());
  if (file.mimetype !== type) return false;
  if (file.buffer) return detectImageFormat(file.buffer)?.[1] === type;
  const handle = await fs.open(file.path, 'r');
  try {
    const { buffer } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    return detectImageFormat(buffer)?.[1] === type;
  } finally {
    await handle.close();
  }
}

async function saveProjectAsset(project, file, fields = {}) {
  const bucket = getAssetBucket(file, fields.assetType);
  const category = getAssetCategory(file, fields.category || fields.assetType);
  if (!bucket || !isAllowedAsset(file, bucket)
    || (category === 'handout' && (bucket !== 'images' || !await isHandoutImage(file)))) {
    const error = new ImportError('ASSET_UNSUPPORTED_FORMAT', 'Unsupported asset format. Use PNG, JPEG, WebP, MP3, WAV, MP4, WebM, or MOV.');
    error.status = 400;
    throw error;
  }

  const safeName = sanitizeFilename(file.originalname);
  const extension = path.extname(safeName).toLowerCase();
  const mimePrefix = bucket === 'images' ? 'image/' : bucket === 'videos' ? 'video/' : 'audio/';
  const mimeType = file.mimetype?.startsWith(mimePrefix)
    ? file.mimetype
    : mimeTypeForExtension(extension);
  const digest = file.path ? await hashFile(file.path) : createHash('sha256').update(file.buffer).digest('hex');
  const storedName = `sha256-${digest}-${Date.now()}-${randomUUID().slice(0, 8)}-${safeName}`;
  const targetDir = projectAssetDir(project.id, bucket);
  const targetFile = path.join(targetDir, storedName);
  await fs.mkdir(targetDir, { recursive: true });
  if (file.path) {
    await fs.copyFile(file.path, targetFile, constants.COPYFILE_EXCL);
  } else {
    await fs.writeFile(targetFile, file.buffer, { flag: 'wx' });
  }
  await syncFile(targetFile);
  await syncDirectory(targetDir);

  const asset = {
    id: `asset-${Date.now()}-${randomUUID().slice(0, 8)}`,
    name: fields.name?.trim() || safeName,
    filename: storedName,
    originalName: file.originalname,
    bucket,
    type: bucket === 'images' ? 'image' : bucket === 'videos' ? 'video' : 'audio',
    category,
    mimeType,
    size: file.size,
    path: `/api/projects/${encodeURIComponent(project.id)}/assets/${bucket}/${encodeURIComponent(storedName)}`,
    createdAt: new Date().toISOString(),
  };
  // Callers append this to the stored list inside withProjectWrite.
  return { asset };
}

function uploadProjectAssetFile(request, response, next) {
  upload.single('file')(request, response, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      response.status(413).json(remoteErrorBody(new ImportError('ASSET_TOO_LARGE', 'Asset is larger than 1 GB. Choose a smaller file.')));
      return;
    }
    response.status(400).json(remoteErrorBody(new ImportError('ASSET_UPLOAD_FAILED', error.message || 'Unable to upload asset. Retry the file.')));
  });
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return fallback;
  }
}

async function readSettingsFile() {
  try {
    const contents = await fs.readFile(settingsFile, 'utf8');
    return JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

async function syncDirectory(directory) {
  try {
    const handle = await fs.open(directory, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    // Some platforms and filesystems do not support syncing a directory.
    if (!['EINVAL', 'EPERM', 'ENOTSUP', 'EISDIR'].includes(error.code)) throw error;
  }
}

// Flush a new asset file (and its directory entry) before project.json can
// reference it, so a crash cannot leave the project pointing at a lost file.
async function syncFile(file) {
  const handle = await fs.open(file, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function writeJsonAtomic(file, data) {
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive: true });
  const tempFile = path.join(directory, `${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(tempFile, 'wx');
    try {
      await handle.writeFile(JSON.stringify(data));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tempFile, file);
    await syncDirectory(directory);
  } catch (error) {
    await fs.rm(tempFile, { force: true }).catch(() => {});
    throw error;
  }
}

async function ensureProjectFolders(projectId) {
  await fs.mkdir(projectAssetDir(projectId, 'images'), { recursive: true });
  await fs.mkdir(projectAssetDir(projectId, 'audio'), { recursive: true });
  await fs.mkdir(projectAssetDir(projectId, 'videos'), { recursive: true });
}

async function readOpenProjectId() {
  const data = await readJson(openProjectFile, { openProjectId: null });
  return data.openProjectId || null;
}

async function writeOpenProjectId(openProjectId) {
  await writeJsonAtomic(openProjectFile, { openProjectId });
}

async function listProjectIds() {
  await fs.mkdir(dataDir, { recursive: true });
  const entries = await fs.readdir(dataDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && isProjectId(entry.name))
    .map((entry) => entry.name)
    .sort();
}

const lastProjectWriteMs = new Map();
const projectWrites = new Map();
const maxProjectClockSkewMs = 5 * 60 * 1000;

function projectStampFloor(ms, now) {
  return Number.isFinite(ms) && Number.isFinite(new Date(ms).getTime()) && ms <= now + maxProjectClockSkewMs
    ? ms
    : -Infinity;
}

function normalizeStoredProject(project) {
  const { state } = project;
  return {
    ...project,
    state: Array.isArray(state?.boards) && !hasProjectBoards(state)
      ? { ...state, boards: state.boards.filter(isPlainBoard) }
      : state,
    assets: Array.isArray(project.assets) ? project.assets : [],
  };
}

async function readProject(projectId) {
  if (!isProjectId(projectId)) return null;
  const project = await readJson(projectFile(projectId), null);
  if (!project) return null;
  const now = Date.now();
  const diskMs = projectStampFloor(typeof project.updatedAt === 'string' ? Date.parse(project.updatedAt) : NaN, now);
  if (diskMs > projectStampFloor(lastProjectWriteMs.get(projectId), now)) lastProjectWriteMs.set(projectId, diskMs);
  return normalizeStoredProject(project);
}

function nextProjectUpdatedAt(projectId) {
  const now = Date.now();
  const next = new Date(Math.max(now, projectStampFloor(lastProjectWriteMs.get(projectId), now) + 1));
  return (Number.isFinite(next.getTime()) ? next : new Date(now)).toISOString();
}

async function withProjectWrite(projectId, write) {
  // Commit writes for this project in stamp order, even if requests overlap.
  const previous = projectWrites.get(projectId);
  const pending = (previous ? previous.catch(() => {}) : Promise.resolve()).then(write);
  projectWrites.set(projectId, pending);
  try {
    return await pending;
  } finally {
    if (projectWrites.get(projectId) === pending) projectWrites.delete(projectId);
  }
}

// Callers that already hold this project's queue slot (inside withProjectWrite)
// must use this one; calling the queued wrapper from inside the queue deadlocks.
async function writeProjectUnqueued(project) {
  if (!isProjectId(project.id)) throw new Error('Invalid project id.');
  const hasAssets = Array.isArray(project.assets);
  // Read on the first write after startup to recover the disk stamp. Later
  // writes with an assets array can use the in-memory floor and skip the read.
  // Writes without an assets array (autosave PUTs) re-read so the server's
  // asset list wins over a client's stale copy.
  const existing = hasAssets && lastProjectWriteMs.has(project.id) ? null : await readProject(project.id);
  const nextProject = {
    ...project,
    state: normalizeProjectSpells(project.state),
    updatedAt: nextProjectUpdatedAt(project.id),
    assets: hasAssets ? project.assets : existing?.assets || [],
  };
  // Validate against the committed assets even if a stale autosave follows a deletion.
  const stage = nextProject.state.tvStage;
  if (stage?.mode === 'handout' || stage?.mode === 'splash') {
    nextProject.state.tvStage = normalizeTvStage(stage, nextProject.assets);
  }
  await ensureProjectFolders(project.id);
  await writeJsonAtomic(projectFile(project.id), nextProject);
  lastProjectWriteMs.set(project.id, Date.parse(nextProject.updatedAt));
  return nextProject;
}

async function writeProject(project) {
  if (!isProjectId(project.id)) throw new Error('Invalid project id.');
  return withProjectWrite(project.id, () => writeProjectUnqueued(project));
}

function boardAssetReferences(board) {
  const references = new Set();
  const add = (value) => {
    if (typeof value === 'string' && (value.includes('/assets/images/') || value.includes('/assets/videos/'))) references.add(value);
  };
  add(board?.background?.src);
  for (const token of board?.tokens || []) {
    add(token.image);
    add(token.thumbnail);
    add(token.vehicle?.backgroundImage);
  }
  return references;
}

async function pruneBoardAssets(project, removedBoard) {
  const removedRefs = boardAssetReferences(removedBoard);
  if (!removedRefs.size) return project.assets || [];
  const remainingRefs = new Set();
  for (const board of project.state?.boards || []) {
    for (const reference of boardAssetReferences(board)) remainingRefs.add(reference);
  }
  for (const token of project.state?.tokenLibrary || []) {
    remainingRefs.add(token.image);
    remainingRefs.add(token.thumbnail);
    remainingRefs.add(token.vehicle?.backgroundImage);
  }
  for (const asset of project.assets || []) {
    if (asset.category === 'handout' || asset.id === project.state?.tvStage?.splash?.assetId) remainingRefs.add(asset.path);
    if (asset.thumbnail && remainingRefs.has(asset.path)) remainingRefs.add(asset.thumbnail);
  }
  // A removed background takes its picker thumbnail with it.
  for (const asset of project.assets || []) {
    if (asset.thumbnail && removedRefs.has(asset.path) && !remainingRefs.has(asset.path)) removedRefs.add(asset.thumbnail);
  }
  const nextAssets = [];
  for (const asset of project.assets || []) {
    const isRemovedBoardMedia = ['image', 'video'].includes(asset.type) && removedRefs.has(asset.path) && !remainingRefs.has(asset.path);
    if (!isRemovedBoardMedia) {
      nextAssets.push(asset);
      continue;
    }
    if (asset.filename && ['images', 'videos'].includes(asset.bucket)) {
      await fs.rm(path.join(projectAssetDir(project.id, asset.bucket), asset.filename), { force: true }).catch(() => {});
    }
  }
  return nextAssets;
}

const projectNames = new Map();

async function projectNameExists(name, { excludeId, trim = true } = {}) {
  const normalize = (value) => (trim ? value.trim() : value).toLowerCase();
  const target = normalize(name);
  const ids = await listProjectIds();
  const activeFiles = new Set(ids);
  for (const id of projectNames.keys()) {
    if (!activeFiles.has(id)) projectNames.delete(id);
  }
  if (!ids.length) {
    const legacy = await readJson(legacyDataFile, { projects: [] });
    return (legacy.projects || []).some((project) => project.id !== excludeId && normalize(project.name) === target);
  }
  const names = await Promise.all(ids.filter((id) => id !== excludeId).map(async (id) => {
    const version = await projectFileVersion(projectFile(id));
    if (!version) {
      projectNames.delete(id);
      return null;
    }
    const cached = projectNames.get(id);
    if (cached?.version === version) return cached.name;
    // Capture metadata before reading so a racing edit is rechecked next time.
    const project = await readProject(id);
    if (!project) return null;
    projectNames.set(id, { version, name: project.name });
    return project.name;
  }));
  return names.some((value) => value != null && normalize(value) === target);
}

async function readProjects(savedProject, { appendSaved = false } = {}) {
  const ids = await listProjectIds();
  if (!ids.length && await pathExists(legacyDataFile)) {
    const legacy = await readJson(legacyDataFile, { projects: [], openProjectId: null });
    return {
      projects: (legacy.projects || []).map(normalizeStoredProject),
      openProjectId: legacy.openProjectId || null,
    };
  }
  const projects = (await Promise.all(ids.map((id) => id === savedProject?.id
    ? (appendSaved ? null : savedProject)
    : readProject(id)))).filter(Boolean);
  if (appendSaved) projects.push(savedProject);
  const openProjectId = await readOpenProjectId();
  return {
    projects,
    openProjectId: projects.some((project) => project.id === openProjectId) ? openProjectId : null,
  };
}

async function projectExists(projectId) {
  return isProjectId(projectId) && await pathExists(projectFile(projectId));
}

function validateProjectSchema(project) {
  return Boolean(
    project
    && typeof project === 'object'
    && isProjectId(project.id)
    && typeof project.name === 'string'
    && project.name.trim()
    && hasProjectBoards(project.state)
  );
}

function validateArchiveEntryPath(entryName, targetDirectory) {
  if (!entryName || entryName.includes('\0')) {
    throw new Error('Invalid archive entry.');
  }
  const normalizedName = entryName.replace(/\\/g, '/');
  if (path.posix.isAbsolute(normalizedName)) {
    throw new Error('Malicious entry detected (Directory Traversal Attack blocked).');
  }
  const normalized = path.posix.normalize(normalizedName);
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error('Malicious entry detected (Directory Traversal Attack blocked).');
  }
  const targetFile = path.resolve(targetDirectory, ...normalized.split('/'));
  const boundary = path.resolve(targetDirectory);
  if (targetFile !== boundary && !targetFile.startsWith(boundary + path.sep)) {
    throw new Error('Malicious entry detected (Directory Traversal Attack blocked).');
  }
  return { normalized, targetFile };
}

function validateArchiveShape(entry, normalized) {
  const isDirectory = entry.type === 'Directory';
  const withoutTrailingSlash = normalized.replace(/\/$/, '');
  if (isDirectory) {
    if (['assets', 'assets/images', 'assets/audio', 'assets/videos'].includes(withoutTrailingSlash)) return;
    throw new Error(`Unexpected directory in archive: ${entry.path}`);
  }
  if (normalized === 'project.json') return;
  const imagePrefix = 'assets/images/';
  const audioPrefix = 'assets/audio/';
  const videoPrefix = 'assets/videos/';
  if (normalized.startsWith(imagePrefix)) {
    const filename = normalized.slice(imagePrefix.length);
    if (filename && filename === path.posix.basename(filename) && imageExtensions.has(path.extname(filename).toLowerCase())) return;
  }
  if (normalized.startsWith(audioPrefix)) {
    const filename = normalized.slice(audioPrefix.length);
    if (filename && filename === path.posix.basename(filename) && audioExtensions.has(path.extname(filename).toLowerCase())) return;
  }
  if (normalized.startsWith(videoPrefix)) {
    const filename = normalized.slice(videoPrefix.length);
    if (filename && filename === path.posix.basename(filename) && videoExtensions.has(path.extname(filename).toLowerCase())) return;
  }
  throw new Error(`Unexpected file in archive: ${entry.path}`);
}

async function inspectProjectArchive(zipFile) {
  const archive = await unzipper.Open.file(zipFile);
  const projectEntry = archive.files.find((entry) => entry.path === 'project.json' && entry.type !== 'Directory');
  if (!projectEntry) {
    const error = new Error('Archive must contain a root-level project.json file.');
    error.status = 400;
    throw error;
  }
  let project;
  try {
    project = JSON.parse((await projectEntry.buffer()).toString('utf8'));
  } catch {
    const error = new Error('project.json is not valid JSON.');
    error.status = 400;
    throw error;
  }
  if (!validateProjectSchema(project)) {
    const error = new Error('project.json does not match this application schema.');
    error.status = 400;
    throw error;
  }
  const targetDirectory = projectDir(project.id);
  for (const entry of archive.files) {
    const { normalized } = validateArchiveEntryPath(entry.path, targetDirectory);
    validateArchiveShape(entry, normalized);
  }
  return { project, archive };
}

async function extractProjectArchive(archive, targetDirectory, project) {
  const stagingDirectory = path.join(dataDir, `.import-${Date.now()}-${randomUUID()}`);
  try {
    await fs.mkdir(stagingDirectory, { recursive: true });
    const writtenDirectories = new Set();
    for (const entry of archive.files) {
      const { normalized, targetFile } = validateArchiveEntryPath(entry.path, stagingDirectory);
      validateArchiveShape(entry, normalized);
      if (normalized === 'project.json') continue;
      if (entry.type === 'Directory') {
        await fs.mkdir(targetFile, { recursive: true });
        continue;
      }
      await fs.mkdir(path.dirname(targetFile), { recursive: true });
      await pipeline(entry.stream(), createWriteStream(targetFile, { flags: 'wx' }));
      // Restoring over an existing project must preserve bytes at cached URLs.
      const digest = path.basename(targetFile).match(assetHashPattern)?.[1];
      if (digest && await hashFile(targetFile) !== digest) throw new Error(`Asset content does not match its filename: ${entry.path}`);
      await syncFile(targetFile);
      writtenDirectories.add(path.dirname(targetFile));
    }
    for (const directory of writtenDirectories) await syncDirectory(directory);
    await writeJsonAtomic(path.join(stagingDirectory, 'project.json'), {
      ...project,
      state: normalizeProjectSpells(project.state),
    });
    await fs.rm(targetDirectory, { recursive: true, force: true });
    await fs.rename(stagingDirectory, targetDirectory);
    await syncDirectory(path.dirname(targetDirectory));
  } catch (error) {
    await fs.rm(stagingDirectory, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    app: 'tableforge',
    dataDir,
  });
});

async function projectFileVersion(file) {
  const stat = await fs.stat(file, { bigint: true }).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  return stat && [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

async function projectsETag(player) {
  const ids = await listProjectIds();
  const files = ids.length ? [...ids.map(projectFile), openProjectFile] : [legacyDataFile];
  // All response data comes from these files. Metadata detects atomic replacements
  // and ordinary in-place writes by other processes. External content edits must
  // also advance each changed project's updatedAt for client identity reuse.
  const versions = await Promise.all(files.map(projectFileVersion));
  const signature = createHash('sha256').update(JSON.stringify([ids, versions])).digest('hex');
  return `W/"${player ? 'player-' : ''}${signature}"`;
}

const playerPresence = createPlayerPresence();

function reportPlayer(clientId, projectId, boardId, version) {
  if (typeof clientId !== 'string' || !/^[a-f0-9]{32}$/.test(clientId)) return false;
  if (!Number.isSafeInteger(version) || version < 1) return false;
  if (projectId !== null && (!isProjectId(projectId) || projectId.length > 120)) return false;
  if (projectId === null ? boardId !== null : typeof boardId !== 'string' || !boardId || boardId.length > 120) return false;
  playerPresence.report(clientId, projectId, boardId, version);
  return true;
}

app.post('/api/players', (request, response) => {
  const { clientId, projectId, boardId, version, gone } = request.body || {};
  if (gone === true) {
    if (typeof clientId !== 'string' || !/^[a-f0-9]{32}$/.test(clientId)
      || !Number.isSafeInteger(version) || version < 1) return response.sendStatus(400);
    playerPresence.remove(clientId, version);
    return response.sendStatus(204);
  }
  response.sendStatus(reportPlayer(clientId, projectId, boardId, version) ? 204 : 400);
});

app.get('/api/players', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({ players: playerPresence.read() });
});

app.get('/api/settings', async (_request, response, next) => {
  try {
    response.set('Cache-Control', 'no-store').json(normalizeSettings(await readSettingsFile()));
  } catch (error) {
    next(error);
  }
});

// Only the fields that are sent change, so two windows saving different settings do not undo each other.
app.put('/api/settings', async (request, response) => {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return response.status(400).json({ error: 'Expected a settings object.' });
  }
  const write = settingsWrites.then(async () => {
    const merged = mergeSettings(await readSettingsFile(), body);
    await writeJsonAtomic(settingsFile, merged);
    return merged;
  });
  settingsWrites = write.catch(() => {});
  try {
    response.json(await write);
  } catch {
    response.status(500).json({ error: 'Settings could not be saved on this computer.' });
  }
});

app.get('/api/projects', async (request, response) => {
  const playerId = request.get('X-Tableforge-Player-Id');
  const player = playerId !== undefined;
  if (playerId) {
    try {
      const boardId = request.get('X-Tableforge-Player-Board');
      reportPlayer(playerId,
        request.get('X-Tableforge-Player-Project') || null,
        boardId ? decodeURIComponent(boardId) : null, Number(request.get('X-Tableforge-Player-Version')));
    } catch {
      // A malformed presence header does not interrupt project polling.
    }
  }
  // Capture the validator before reading the body so a racing write is checked
  // again on the next poll.
  const etag = await projectsETag(player);
  response.vary('X-Tableforge-Player-Id');
  response.set('ETag', etag);
  response.vary('X-Tableforge-GM-Presence');
  const includePresence = request.get('X-Tableforge-GM-Presence') === '1';
  response.set('Cache-Control', includePresence ? 'no-store' : 'no-cache');
  if (includePresence) {
    response.set('X-Tableforge-Player-Locations', playerLocationsHeader(playerPresence.read()));
  }
  const validators = request.get('If-None-Match')?.split(',') || [];
  if (validators.some((value) => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag.slice(2))) {
    response.status(304).end();
    return;
  }
  const payload = await readProjects();
  if (player) payload.projects = payload.projects.map(projectForPlayer);
  response.json(payload);
});

// The client decodes a map backup and prepares an image before this request. Commit the
// background and complete board together, preserving the current player board.
const scrawlUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, fieldSize: 4 * 1024 * 1024, files: 1, fields: 3 } });
app.post(['/api/dungeon-scrawl/import', '/api/inkarnate/import'], (request, response, next) => {
  scrawlUpload.single('file')(request, response, (error) => {
    if (error) response.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'The rendered map exceeds 25 MB. Import a smaller map.' : 'Unable to read the map upload.' });
    else next();
  });
}, async (request, response) => {
  let createdAsset;
  let project;
  let isNew = false;
  let committed = false;
  try {
    const format = request.file && detectImageFormat(request.file.buffer);
    if (!format) throw new Error('The rendered map must be a PNG, JPEG, or WebP image.');
    const [extension, mimetype] = format;
    let raw;
    try { raw = JSON.parse(request.body.board); } catch { throw new Error('Invalid imported board.'); }
    const validPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 1000 && Math.abs(p.y) <= 1000;
    const expectedSource = request.path === '/api/inkarnate/import' ? 'inkarnate' : 'dungeon-scrawl';
    if (raw?.importMetadata?.source !== expectedSource || typeof raw.name !== 'string' || !raw.name.trim()
      || ![raw.rows, raw.columns].every((n) => Number.isInteger(n) && n >= 4 && n <= 200)
      || !Array.isArray(raw.lighting?.walls) || raw.lighting.walls.length > 4000
      || raw.lighting.walls.some((wall) => !validPoint(wall.start) || !validPoint(wall.end))
      || !Array.isArray(raw.lighting?.lights) || raw.lighting.lights.length > 64
      || raw.lighting.lights.some((light) => !validPoint(light) || !Number.isFinite(light.radiusFeet) || light.radiusFeet < 0 || light.radiusFeet > 1000)
      || !Array.isArray(raw.doors) || raw.doors.length > 1000
      || raw.doors.some((door) => !validPoint(door.position) || !Array.isArray(door.lightingSegment) || door.lightingSegment.length !== 2 || door.lightingSegment.some((p) => !Array.isArray(p) || p.length !== 2 || !validPoint({ x: p[0], y: p[1] })))) throw new Error('The imported board contains invalid geometry.');
    const board = normalizeBoard({ ...raw, id: `board-${randomUUID()}`, name: raw.name.trim().slice(0, 120), tileSize: 42, tokens: [], drawings: [] });
    if (request.body.projectId) {
      project = await readProject(request.body.projectId);
      if (!project) { response.status(404).json({ error: 'Campaign not found. Open it again before importing.' }); return; }
    } else {
      const name = String(request.body.campaignName || board.name).trim().slice(0, 120);
      if (await projectNameExists(name)) { response.status(409).json({ error: 'A campaign with that name already exists. Choose another name or import from inside that campaign.' }); return; }
      project = makeProject(name);
      isNew = true;
    }
    const media = await saveProjectAsset(project, { ...request.file, originalname: `${board.name}${extension}`, mimetype }, { name: board.name, category: 'map' });
    createdAsset = media.asset;
    board.background = { ...board.background, src: media.asset.path, type: 'image', opacity: 1, x: 0, y: 0, scale: 1, fitToBoard: true };
    const saved = await withProjectWrite(project.id, async () => {
      const latest = isNew ? project : await readProject(project.id);
      if (!latest) throw new ImportError('CAMPAIGN_NOT_FOUND', 'The campaign was removed during the import.', { status: 404 });
      return writeProjectUnqueued({
        ...latest,
        assets: [...(latest.assets || []), media.asset],
        state: { ...latest.state, boards: isNew ? [board] : [...latest.state.boards, board], activeBoardId: board.id, playerBoardId: isNew ? board.id : latest.state.playerBoardId },
      });
    });
    committed = true;
    response.status(201).json({ ...await readProjects(saved, { appendSaved: isNew }), importedProjectId: saved.id, importedBoardId: board.id, assets: saved.assets });
  } catch (error) {
    if (!committed && project) {
      if (isNew) await fs.rm(projectDir(project.id), { recursive: true, force: true }).catch(() => {});
      else if (createdAsset) await fs.rm(path.join(projectAssetDir(project.id, 'images'), createdAsset.filename), { force: true }).catch(() => {});
    }
    response.status(400).json({ error: error.message || 'Unable to save the imported map.' });
  }
});

app.post('/api/projects', async (request, response) => {
  const project = request.body;
  if (!isProjectId(project?.id)) {
    response.status(400).json({ error: 'Invalid project id.' });
    return;
  }
  if (!validateProjectSchema(project)) {
    response.status(400).json({ error: 'Invalid project.' });
    return;
  }
  if (await projectNameExists(project.name)) {
    response.status(409).json({ error: 'A project with that name already exists.' });
    return;
  }
  const savedProject = await writeProject({ ...project, assets: Array.isArray(project.assets) ? project.assets : [] });
  await writeOpenProjectId(savedProject.id);
  response.status(201).json(await readProjects(savedProject, { appendSaved: true }));
});

// A player has only a projection of the project. Apply door clicks to the
// latest stored board so a player never writes that projection back.
app.post(playerDoorRoute, async (request, response) => {
  const { id } = request.params;
  const { boardId, doorId, player } = request.body || {};
  if (!isProjectId(id) || !boardId || !doorId) return response.sendStatus(400);
  const status = await withProjectWrite(id, async () => {
    const project = await readProject(id);
    const state = project?.state;
    if (!hasProjectBoards(state)) return 404;
    const playerBoardId = state.playerBoardId || state.activeBoardId;
    const board = state.boards.find((item) => item.id === playerBoardId) || state.boards[0];
    if (board?.id !== boardId) return 404;
    const doors = board.doors || board.dungeonMetadata?.doors;
    const door = Array.isArray(doors) && doors.find((item) => item?.id === doorId);
    if (!door || normalizeTvStage(state.tvStage, project.assets ?? []).mode !== 'board') return 404;
    if (!doorVisibleToPlayer(board, doorId, player)) return 404;
    if (door.isLocked || door.state === 'locked') return 409;
    door.state = door.state === 'open' ? 'closed' : 'open';
    await writeProjectUnqueued(project);
    return 204;
  });
  response.sendStatus(status);
});

app.put('/api/projects/:id', async (request, response) => {
  if (!await projectExists(request.params.id)) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  const project = { ...request.body, id: request.params.id, assets: undefined };
  if (!validateProjectSchema(project)) {
    response.status(400).json({ error: 'Invalid project.' });
    return;
  }
  if (await projectNameExists(project.name, { excludeId: project.id })) {
    response.status(409).json({ error: 'A project with that name already exists.' });
    return;
  }
  const stage = project.state.tvStage;
  if (stage && typeof stage === 'object' && !Array.isArray(stage)) {
    const { splash, handout } = stage;
    if (typeof handout?.caption === 'string') handout.caption = handout.caption.trim().slice(0, 200);
    if (typeof splash?.title === 'string') splash.title = splash.title.trim().slice(0, 80);
    if (typeof splash?.subtitle === 'string') splash.subtitle = splash.subtitle.trim().slice(0, 160);
  }
  // Asset uploads maintain this list independently of board autosaves, so the
  // PUT drops the client's copy and the write re-reads the stored list.
  const savedProject = await withProjectWrite(request.params.id, async () => {
    if (!await projectExists(request.params.id)) return null;
    return writeProjectUnqueued(project);
  });
  if (!savedProject) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  response.json({ ok: true, updatedAt: savedProject.updatedAt });
});

app.delete('/api/projects/:id', async (request, response) => {
  const data = await readProjects();
  if (!isProjectId(request.params.id)) {
    response.status(400).json({ error: 'Invalid project id.' });
    return;
  }
  await withProjectWrite(request.params.id, async () => {
    await fs.rm(projectDir(request.params.id), { recursive: true, force: true });
    lastProjectWriteMs.delete(request.params.id);
    projectNames.delete(request.params.id);
  });
  const openProjectId = data.openProjectId === request.params.id ? null : data.openProjectId;
  await writeOpenProjectId(openProjectId);
  response.json({
    projects: data.projects.filter((project) => project.id !== request.params.id),
    openProjectId,
  });
});

app.delete('/api/projects/:projectId/boards/:boardId', async (request, response) => {
  if (!isProjectId(request.params.projectId)) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  const result = await withProjectWrite(request.params.projectId, async () => {
    const project = await readProject(request.params.projectId);
    if (!project) return { status: 404, error: 'Project not found.' };
    const boards = project.state?.boards || [];
    if (boards.length <= 1) return { status: 400, error: 'A campaign must keep at least one board.' };
    const removedBoard = boards.find((board) => board.id === request.params.boardId);
    if (!removedBoard) return { status: 404, error: 'Board not found.' };

    const remainingBoards = boards.filter((board) => board.id !== request.params.boardId);
    const landingBoard = remainingBoards[0];
    const nextProject = {
      ...project,
      state: {
        ...project.state,
        boards: remainingBoards,
        activeBoardId: project.state.activeBoardId === request.params.boardId ? landingBoard.id : project.state.activeBoardId,
        playerBoardId: project.state.playerBoardId === request.params.boardId ? landingBoard.id : project.state.playerBoardId,
      },
    };
    nextProject.assets = await pruneBoardAssets(nextProject, removedBoard);
    return { savedProject: await writeProjectUnqueued(nextProject) };
  });
  if (result.error) {
    response.status(result.status).json({ error: result.error });
    return;
  }
  response.json(await readProjects(result.savedProject));
});

app.get('/api/projects/:projectId/export', async (request, response, next) => {
  try {
    const project = await readProject(request.params.projectId);
    if (!project) {
      response.status(404).json({ error: 'Project not found.' });
      return;
    }

    response.setHeader('Content-Type', 'application/zip');
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizeArchiveName(project.name)}"`);

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', next);
    archive.pipe(response);
    archive.directory(projectDir(project.id), false);
    await archive.finalize();
  } catch (error) {
    next(error);
  }
});

app.post('/api/projects/import', importUpload.single('file'), async (request, response) => {
  const uploadedFile = request.file?.path;
  const uploadedDir = uploadedFile ? path.dirname(uploadedFile) : null;
  try {
    if (!uploadedFile) {
      response.status(400).json({ error: 'No archive uploaded.' });
      return;
    }
    if (path.extname(request.file.originalname || '').toLowerCase() !== '.zip') {
      response.status(400).json({ error: 'Import file must be a .zip archive.' });
      return;
    }

    await fs.mkdir(dataDir, { recursive: true });
    const { project, archive } = await inspectProjectArchive(uploadedFile);
    const overwrite = String(request.query.overwrite || 'false').toLowerCase() === 'true';
    const existingDirectory = await pathExists(projectDir(project.id));
    const existingProject = await readProject(project.id);

    if (existingDirectory && !overwrite) {
      response.status(409).json({
        error: 'Project already exists.',
        conflict: {
          id: existingProject?.id || project.id,
          name: existingProject?.name || project.id,
          incomingName: project.name,
        },
      });
      return;
    }

    await withProjectWrite(project.id, async () => {
      const updatedAt = nextProjectUpdatedAt(project.id);
      await extractProjectArchive(archive, projectDir(project.id), { ...project, updatedAt });
      lastProjectWriteMs.set(project.id, Date.parse(updatedAt));
    });
    await ensureProjectFolders(project.id);
    await writeOpenProjectId(project.id);
    const data = await readProjects();
    response.status(existingDirectory ? 200 : 201).json({ ...data, importedProjectId: project.id });
  } catch (error) {
    // Zip readers fail with bare codes such as FILE_ENDED; say what went wrong instead.
    const raw = error.message || '';
    const unreadable = !raw || /^[A-Z][A-Z0-9_]+$/.test(raw) || /central directory|invalid (?:zip|signature)|end of (?:file|data)/i.test(raw);
    response.status(error.status || 400).json({ error: unreadable ? 'That file isn’t a Tableforge campaign export. Choose a .zip that Tableforge exported.' : raw });
  } finally {
    if (uploadedDir) await fs.rm(uploadedDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post('/api/projects/:id/open', async (request, response) => {
  if (!await projectExists(request.params.id)) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  await writeOpenProjectId(request.params.id);
  const data = await readProjects();
  response.json({ ...data, openProjectId: request.params.id });
});

app.get('/api/projects/:projectId/assets', async (request, response) => {
  const project = await readProject(request.params.projectId);
  if (!project) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  const player = request.get('X-Tableforge-Player-Id') !== undefined;
  response.vary('X-Tableforge-Player-Id');
  response.set('Cache-Control', 'no-cache');
  response.json({ assets: player ? stageForPlayer(project).assets : project.assets || [] });
});

const handoutRoute = '/api/projects/:projectId/assets/:assetId';

async function editHandout(request, response) {
  const { projectId, assetId } = request.params;
  const rename = request.method === 'PATCH';
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
  if (rename && (!name || name.length > 120)) {
    response.status(400).json({ error: 'Use a handout name between 1 and 120 characters.' });
    return;
  }
  const saved = await withProjectWrite(projectId, async () => {
    const project = await readProject(projectId);
    const handout = project?.assets?.find((asset) => asset.id === assetId && asset.category === 'handout');
    if (!handout) return null;
    if (rename) {
      handout.name = name;
      return writeProjectUnqueued(project);
    }
    const removed = project.assets.filter((asset) => asset === handout
      || (handout.thumbnail && asset.category === 'map-thumbnail' && asset.path === handout.thumbnail));
    project.assets = project.assets.filter((asset) => !removed.includes(asset));
    if (project.state.tvStage) project.state.tvStage = normalizeTvStage(project.state.tvStage, project.assets);
    const result = await writeProjectUnqueued(project);
    // Imported metadata must never be able to remove files outside this image directory.
    for (const { filename, bucket } of removed) {
      if (bucket === 'images' && typeof filename === 'string' && path.basename(filename) === filename
        && imageExtensions.has(path.extname(filename).toLowerCase())
        && !project.assets.some((asset) => asset.filename === filename)) {
        await fs.rm(path.join(projectAssetDir(projectId, bucket), filename), { force: true });
      }
    }
    return result;
  });
  if (!saved) return response.status(404).json({ error: 'Handout not found.' });
  response.json({ assets: saved.assets });
}

app.patch(handoutRoute, editHandout);
app.delete(handoutRoute, editHandout);

// Small previews for asset pickers, keyed by the category of the full image.
const thumbnailCategories = { token: 'token-thumbnail', map: 'map-thumbnail', handout: 'map-thumbnail', image: 'map-thumbnail' };

app.post('/api/projects/:projectId/assets', uploadProjectAssetFile, async (request, response) => {
  const uploadedFile = request.file?.path;
  const uploadedDir = uploadedFile ? path.dirname(uploadedFile) : null;
  let stagedAsset;
  let project;
  try {
    project = await readProject(request.params.projectId);
    if (!project) {
      response.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!request.file) {
      response.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const original = project.assets?.find((asset) => asset.id === request.body.thumbnailFor && thumbnailCategories[asset.category] && asset.type === 'image');
    if (request.body.thumbnailFor && (!original || !isAllowedAsset(request.file, 'images'))) {
      response.status(400).json({ error: 'A thumbnail must be an image for an existing token, map or image asset.' });
      return;
    }
    const data = await saveProjectAsset(project, request.file, original
      ? { category: thumbnailCategories[original.category], assetType: 'image' }
      : request.body);
    stagedAsset = data.asset;
    data.assets = await withProjectWrite(project.id, async () => {
      const latest = await readProject(project.id);
      if (!latest) throw new ImportError('CAMPAIGN_NOT_FOUND', 'The campaign was removed during upload.', { status: 404 });
      if (original && !latest.assets.some((asset) => asset.id === original.id)) {
        throw new ImportError('TOKEN_ASSET_NOT_FOUND', 'The token asset was removed during upload.', { status: 404 });
      }
      const assets = original
        ? latest.assets.map((asset) => asset.id === original.id ? { ...asset, thumbnail: stagedAsset.path } : asset)
        : latest.assets;
      return (await writeProjectUnqueued({ ...latest, assets: [...assets, stagedAsset] })).assets;
    });
    stagedAsset = null;
    response.status(201).json(data);
  } catch (error) {
    if (stagedAsset) await removeImportedAssets(project, [stagedAsset]).catch(() => {});
    response.status(error.status || 400).json(remoteErrorBody(error));
  } finally {
    if (uploadedDir) await fs.rm(uploadedDir, { recursive: true, force: true }).catch(() => {});
  }
});

function remoteRequestSignal(response) {
  const controller = new AbortController();
  response.on('close', () => { if (!response.writableEnded) controller.abort(); });
  return controller.signal;
}

async function downloadProjectImage(project, url, name, category, signal) {
  const image = await fetchRemoteImage(url, { signal });
  return saveProjectAsset(project, {
    originalname: remoteAssetOriginalName(name, new URL(image.url).pathname, image.extension),
    mimetype: image.mimeType, size: image.buffer.length, buffer: image.buffer,
  }, { name, category, assetType: 'image' });
}

async function removeImportedAssets(project, assets) {
  await Promise.all(assets.map((asset) => fs.rm(path.join(projectAssetDir(project.id, asset.bucket), asset.filename), { force: true })));
}

app.post('/api/projects/:projectId/assets/remote', async (request, response) => {
  let created;
  let project;
  try {
    project = await readProject(request.params.projectId);
    if (!project) throw new ImportError('CAMPAIGN_NOT_FOUND', 'Open the campaign again before importing.', { status: 404 });
    const media = await downloadProjectImage(project, request.body.url, request.body.name, request.body.category || 'map', remoteRequestSignal(response));
    created = media.asset;
    const assets = await withProjectWrite(project.id, async () => {
      const latest = await readProject(project.id);
      if (!latest) throw new ImportError('CAMPAIGN_NOT_FOUND', 'The campaign was removed during the import.', { status: 404 });
      return (await writeProjectUnqueued({ ...latest, assets: [...latest.assets, created] })).assets;
    });
    const asset = created;
    created = null;
    response.status(201).json({ asset, assets });
  } catch (error) {
    if (created) await removeImportedAssets(project, [created]).catch(() => {});
    if (!response.destroyed) response.status(error.status || 500).json(remoteErrorBody(error));
  }
});

// Stream download progress, then commit the complete selection once. A failed
// map must not leave an empty campaign or orphan assets behind on retry.
app.post('/api/5etools/import', async (request, response) => {
  const signal = remoteRequestSignal(response);
  const createdAssets = [];
  let project;
  let isNew = false;
  let committed = false;
  const emit = (event) => { if (!response.destroyed) response.write(`${JSON.stringify(event)}\n`); };
  try {
    const maps = request.body.maps;
    if (!Array.isArray(maps) || !maps.length || maps.length > 500 || maps.some((map) => !map || typeof map.imageUrl !== 'string' || !map.imageUrl)) throw new ImportError('INVALID_MAP_SELECTION', 'Select between 1 and 500 maps with valid image URLs.', { status: 400 });
    const baseUrl = normalizeFiveEToolsBaseUrl(request.body.baseUrl);
    if (request.body.projectId) {
      project = await readProject(request.body.projectId);
      if (!project) throw new ImportError('CAMPAIGN_NOT_FOUND', 'Open the campaign again before importing.', { status: 404 });
    } else {
      const name = String(request.body.campaignName || 'Imported Campaign').trim().slice(0, 120) || 'Imported Campaign';
      if (await projectNameExists(name, { trim: false })) throw new ImportError('CAMPAIGN_NAME_EXISTS', 'A campaign with this name already exists. Choose another name or import from inside that campaign.', { status: 409 });
      project = makeProject(name);
      isNew = true;
    }
    response.setHeader('Content-Type', 'application/x-ndjson');
    response.setHeader('Cache-Control', 'no-store');
    const boards = [];
    for (const [index, map] of maps.entries()) {
      emit({ type: 'progress', completed: index, total: maps.length, map: { displayTitle: map.displayTitle } });
      let media;
      try { media = await downloadProjectImage(project, map.imageUrl, map.displayTitle || 'Imported Map', 'map', signal); }
      catch (error) { error.message = `${map.displayTitle || 'Map'}: ${error.message} No maps from this attempt were saved.`; throw error; }
      createdAssets.push(media.asset);
      boards.push(makeFiveEToolsMapBoard(map, media.asset.path, { useRegionWalls: Boolean(request.body.useRegionWalls) }));
    }
    signal.throwIfAborted();
    const saved = await withProjectWrite(project.id, async () => {
      const latest = isNew ? project : await readProject(project.id);
      if (!latest) throw new ImportError('CAMPAIGN_NOT_FOUND', 'The campaign was removed during the import. No maps were saved.', { status: 404 });
      if (isNew && await projectNameExists(project.name, { trim: false })) throw new ImportError('CAMPAIGN_NAME_EXISTS', 'A campaign with this name was created during the import. Choose another name.', { status: 409 });
      return writeProjectUnqueued({
        ...latest, assets: [...(latest.assets || []), ...createdAssets],
        state: { ...latest.state, fiveEToolsBaseUrl: baseUrl, boards: isNew ? boards : [...latest.state.boards, ...boards], activeBoardId: boards[0].id, playerBoardId: isNew ? boards[0].id : latest.state.playerBoardId },
      });
    });
    if (isNew) await writeOpenProjectId(saved.id);
    committed = true;
    emit({ type: 'complete', payload: await readProjects(saved), projectId: saved.id, assets: saved.assets, importedBoards: boards });
    response.end();
  } catch (error) {
    if (!committed && project) {
      if (isNew) await fs.rm(projectDir(project.id), { recursive: true, force: true }).catch(() => {});
      else await removeImportedAssets(project, createdAssets).catch(() => {});
    }
    if (response.destroyed) return;
    const body = remoteErrorBody(error);
    if (response.headersSent) { emit({ type: 'error', ...body }); response.end(); }
    else response.status(error.status || 400).json(body);
  }
});

app.post('/api/projects/:projectId/tokens/remote', async (request, response) => {
  let project;
  let asset;
  let committed = false;
  try {
    project = await readProject(request.params.projectId);
    if (!project) throw new ImportError('CAMPAIGN_NOT_FOUND', 'Open the campaign again before saving this token.', { status: 404 });
    if (typeof request.body.token?.label !== 'string' || !request.body.token.label.trim()) throw new ImportError('INVALID_TOKEN', 'Choose a monster before saving a token.', { status: 400 });
    const token = normalizeLibraryToken({ ...request.body.token, thumbnail: '' });
    const signal = remoteRequestSignal(response);
    if (token.image) {
      const media = await downloadProjectImage(project, token.image, token.label, 'token', signal);
      asset = media.asset;
      token.image = asset.path;
    }
    signal.throwIfAborted();
    const saved = await withProjectWrite(project.id, async () => {
      const latest = await readProject(project.id);
      if (!latest) throw new ImportError('CAMPAIGN_NOT_FOUND', 'The campaign was removed during the import.', { status: 404 });
      if (token.meta?.importKey && latest.state.tokenLibrary?.some((entry) => entry.meta?.importKey === token.meta.importKey || (entry.label === token.label && entry.meta?.source === token.meta.source && entry.meta?.origin === token.meta.origin))) throw new ImportError('TOKEN_ALREADY_SAVED', 'This monster is already in the token library. Open Saved Tokens to use it.', { status: 409 });
      return writeProjectUnqueued({ ...latest, assets: [...latest.assets, ...(asset ? [asset] : [])], state: { ...latest.state, tokenLibrary: [...(latest.state.tokenLibrary || []), token] } });
    });
    committed = true;
    response.status(201).json({ payload: await readProjects(saved), assets: saved.assets, token });
  } catch (error) {
    if (asset && !committed) await removeImportedAssets(project, [asset]).catch(() => {});
    if (!response.destroyed) response.status(error.status || 500).json(remoteErrorBody(error));
  }
});

app.get('/api/projects/:projectId/assets/:bucket/:filename', async (request, response, next) => {
  const { projectId, bucket, filename } = request.params;
  if (!isProjectId(projectId) || !['images', 'audio', 'videos'].includes(bucket) || filename !== path.basename(filename)) {
    response.status(400).json({ error: 'Invalid asset path.' });
    return;
  }
  if (!await projectExists(projectId)) {
    response.status(404).json({ error: 'Project not found.' });
    return;
  }
  response.sendFile(filename, {
    root: path.resolve(projectAssetDir(projectId, bucket)),
    headers: { 'Cache-Control': assetHashPattern.test(filename) ? immutableCacheControl : 'no-cache' },
  }, (error) => {
    if (!error) return;
    if (!response.headersSent && (error.code === 'ENOENT' || error.status === 404 || error.code === 'EISDIR')) {
      response.set('Cache-Control', 'no-cache').status(404).json({ error: 'Asset not found.' });
    } else {
      next(error);
    }
  });
});

app.get('/api/5etools', async (request, response) => {
  try {
    response.setHeader('Cache-Control', 'no-store');
    response.json(await fetchRemoteJson(request.query.url, { signal: remoteRequestSignal(response) }));
  } catch (error) {
    if (!response.destroyed) response.status(error.status || 500).json(remoteErrorBody(error));
  }
});

app.get('/api/5etools/image', async (request, response) => {
  try {
    const image = await fetchRemoteImage(request.query.url, { signal: remoteRequestSignal(response) });
    response.setHeader('Cache-Control', 'no-store');
    response.type(image.mimeType).send(image.buffer);
  } catch (error) {
    if (!response.destroyed) response.status(error.status || 500).json(remoteErrorBody(error));
  }
});

app.use('/api', (_request, response) => response.status(404).json({ error: 'API route not found.' }));
const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, {
  setHeaders(response, filename) {
    const relative = path.relative(distDir, filename).split(path.sep).join('/');
    const hashed = /^assets\/[^/]+-[a-zA-Z0-9_-]{8}\.[^/]+$/.test(relative);
    response.setHeader('Cache-Control', hashed ? immutableCacheControl : 'no-cache');
  },
}));
app.use('/assets', (_request, response) => response.status(404).end());
app.use((_request, response) => {
  response.set('Cache-Control', 'no-cache').sendFile(path.join(distDir, 'index.html'));
});

const server = app.listen(port, host, (error) => {
  if (error) throw error;
  const { port: listeningPort } = server.address();
  console.log(`Tableforge host running on http://${host}:${listeningPort}`);
  if (process.send) {
    process.send({ type: 'ready', port: listeningPort, host, dataDir });
  }
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  live.close();
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  // Bound the wait for active requests that never finish.
  setTimeout(() => {
    server.closeAllConnections();
    process.exit(0);
  }, 1000);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

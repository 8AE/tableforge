import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { builtinModules } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const entryPoints = ['desktop/main.js', 'desktop/preload.cjs', 'server.js'];
const runtimeProvided = new Set(['electron', ...builtinModules]);

// Line-based YAML `files` parsing; a path is packaged if any include matches and no exclude does (order is ignored).
function packagedFilePatterns() {
  const lines = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8').split('\n');
  const start = lines.indexOf('files:');
  const patterns = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const item = line.match(/^\s+-\s+(.+?)\s*$/)?.[1];
    if (item) patterns.push(item.replace(/^["']|["']$/g, ''));
  }
  return patterns;
}

function isPackaged(file, patterns) {
  const includes = patterns.filter((pattern) => !pattern.startsWith('!'));
  const excludes = patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1));
  return includes.some((pattern) => path.matchesGlob(file, pattern)) && !excludes.some((pattern) => path.matchesGlob(file, pattern));
}

function specifiers(source) {
  const found = [];
  const pattern = /\b(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(pattern)) found.push(match[1] || match[2] || match[3] || match[4]);
  return found;
}

function resolveLocal(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidate = [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}.json`, path.join(base, 'index.js')].find((file) => fs.existsSync(file) && fs.statSync(file).isFile());
  assert.ok(candidate, `${path.relative(root, fromFile)} imports ${specifier}, which does not exist`);
  return candidate;
}

function packageName(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function runtimeImports(entries = entryPoints) {
  const files = new Set();
  const packages = new Map();
  const queue = entries.map((file) => path.join(root, file));
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of specifiers(fs.readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) queue.push(resolveLocal(file, specifier));
      else if (specifier.startsWith('#')) queue.push(fileURLToPath(import.meta.resolve(specifier)));
      else if (!specifier.startsWith('node:') && !runtimeProvided.has(packageName(specifier))) packages.set(packageName(specifier), path.relative(root, file));
    }
  }
  return { files: [...files].map((file) => path.relative(root, file).split(path.sep).join('/')), packages };
}

test('every file the desktop app and its server import is packaged by electron-builder.yml files', () => {
  const patterns = packagedFilePatterns();
  const { files } = runtimeImports();
  const missing = files.filter((file) => !isPackaged(file, patterns));
  assert.deepEqual(missing, [], `Add these to "files" in electron-builder.yml, or the packaged app fails to start: ${missing.join(', ')}`);
});

test('every package the desktop app and its server import ships in the packaged app', () => {
  const patterns = packagedFilePatterns();
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { packages } = runtimeImports();
  const problems = [...packages].flatMap(([name, importer]) => {
    if (!dependencies[name]) return [`${name} (imported by ${importer}) must be in package.json "dependencies"; electron-builder leaves devDependencies out`];
    if (!isPackaged(`node_modules/${name}/package.json`, patterns)) return [`${name} (imported by ${importer}) is excluded by "files" in electron-builder.yml`];
    return [];
  });
  assert.deepEqual(problems, []);
});

test('the server import graph is compatible with Electron 28’s Node loader', () => {
  const { files } = runtimeImports(['server.js']);
  assert.ok(files.includes('server/projectSpells.js'));
  assert.ok(files.includes('server/spellCatalog.js'));
  for (const file of files) {
    assert.notEqual(file, 'src/lib/spellLibrary.js');
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /\b(?:with|assert)\s*\{\s*type\s*:\s*['"]json['"]/, file);
  }
  assert.ok(isPackaged('src/data/spells.json', packagedFilePatterns()), 'The server reads the spell catalog through fs');
});

test('dev-only scripts such as the spell LOS benchmark are neither packaged nor imported at runtime', () => {
  const patterns = packagedFilePatterns();
  const bench = 'scripts/bench-spell-los.mjs';
  assert.ok(fs.existsSync(path.join(root, bench)));
  assert.equal(isPackaged(bench, patterns), false, `${bench} must not ship in the desktop app`);
  const { files } = runtimeImports();
  assert.deepEqual(files.filter((file) => file.startsWith('scripts/')), []);
});

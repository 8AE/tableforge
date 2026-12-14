import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProject, migrateState, normalizeTvStage } from '../src/lib/board.js';
import { historySnapshot, mergeProjects, projectForPlayer, restoreSnapshot, setTvStage, shouldFadeStage } from '../src/lib/projectSync.js';

const splash = { title: 'Intermission', subtitle: 'Back at eight', assetId: 'art' };
const handout = { assetId: 'letter', caption: 'Private' };
const assets = [{ id: 'art', path: '/art.png' }, { id: 'letter', name: 'Secret', path: '/letter.png' }];

test('old saves, invalid modes and missing assets', () => {
  const { state } = makeProject();
  delete state.tvStage;
  const migrate = (tvStage, list = assets) => migrateState({ ...state, tvStage }, list).tvStage;
  assert.deepEqual(migrateState(state).tvStage, {
    mode: 'board', splash: { title: '', subtitle: '', assetId: null }, handout: { assetId: null, caption: '' },
  });
  assert.equal(migrateState({ board: state.boards[0] }).tvStage.mode, 'board');
  for (const mode of ['invalid', '__proto__', 'constructor', null, 'handout']) assert.equal(migrate({ mode }).mode, 'board');
  assert.equal(migrate({ mode: 'handout', handout }).mode, 'handout');
  assert.equal(migrate({ mode: 'handout', handout }, []).mode, 'board');
  const missing = migrate({ mode: 'splash', splash }, []);
  assert.equal(missing.mode, 'splash');
  assert.deepEqual(missing.splash, { ...splash, assetId: null });
});

test('stage migration accepts only own fields, clamps strings and ignores prototype keys', () => {
  const input = JSON.parse('{"__proto__":{"mode":"blackout"},"constructor":1,"splash":{"prototype":1}}');
  Object.assign(input.splash, { title: 'x'.repeat(81), subtitle: 'y'.repeat(180), assetId: 123 });
  input.handout = { caption: 'z'.repeat(250) };
  assert.deepEqual(normalizeTvStage(input), {
    mode: 'board', splash: { title: 'x'.repeat(80), subtitle: 'y'.repeat(160), assetId: null },
    handout: { assetId: null, caption: 'z'.repeat(200) },
  });
  assert.deepEqual(normalizeTvStage(Object.create({ mode: 'splash', splash })), normalizeTvStage());
  assert.equal(normalizeTvStage({ splash: Object.create(splash) }).splash.title, '');
});

test('stage changes preserve the draft and bypass history on the normal save path', () => {
  let { state } = makeProject();
  const setState = (apply, options) => {
    assert.deepEqual(options, { skipHistory: true });
    state = migrateState(apply(state), assets);
  };
  setTvStage(setState, 'splash', splash);
  setTvStage(setState, 'board');
  setTvStage(setState, 'blackout');
  assert.equal(state.tvStage.mode, 'blackout');
  assert.deepEqual(state.tvStage.splash, splash);
});

test('history skips the stage on undo and redo, including a change between the two', () => {
  const { state } = makeProject();
  const past = historySnapshot(state);
  assert.ok(!Object.hasOwn(past, 'tvStage'));
  const edit = { ...state, tokenLibrary: [{ id: 1 }], tvStage: normalizeTvStage({ mode: 'blackout' }) };
  const future = historySnapshot(edit);
  const undo = restoreSnapshot(past, edit);
  assert.equal(undo.tvStage.mode, 'blackout');
  assert.deepEqual(undo.tokenLibrary, []);
  const redo = restoreSnapshot(future, { ...undo, tvStage: normalizeTvStage({ mode: 'splash', splash }) });
  assert.deepEqual(redo.tvStage.splash, splash);
  assert.deepEqual(redo.tokenLibrary, edit.tokenLibrary);
});

test('player polls and older same-browser project messages omit private stage fields', () => {
  const project = { ...makeProject(), assets };
  for (const mode of ['board', 'blackout', 'handout', 'splash']) {
    project.state.tvStage = { mode, splash: { ...splash, private: 'secret' }, handout };
    const copy = projectForPlayer(project);
    assert.deepEqual(copy.state.tvStage, mode === 'splash' ? { mode, splash } : { mode });
    const visible = mode === 'splash' ? [assets[0]] : [];
    assert.deepEqual(copy.assets, visible);
    assert.deepEqual(projectForPlayer(copy), copy);
    for (const input of [project, copy]) {
      const [player] = mergeProjects([], [input], null, 'player');
      assert.deepEqual(player.assets, visible);
      assert.equal(player.state.tvStage.handout.caption, '');
      assert.deepEqual(player.state.tvStage.splash, mode === 'splash' ? splash : normalizeTvStage().splash);
    }
    assert.deepEqual(mergeProjects([], [project], null)[0].assets, assets);
    assert.equal(project.state.tvStage.handout, handout);
  }
});

test('player splash without a matching image exposes no assets', () => {
  for (const [assetId, list] of [[null, assets], ['missing', assets], ['art', {}]]) {
    const project = { ...makeProject(), assets: list };
    project.state.tvStage = { mode: 'splash', splash: { ...splash, assetId } };
    const copy = projectForPlayer(project);
    assert.deepEqual(copy.assets, []);
    assert.equal(copy.state.tvStage.splash.assetId, null);
    assert.deepEqual(projectForPlayer(copy), copy);
  }
});

test('only splash changes fade, and blackout cuts even from a splash', () => {
  const card = { mode: 'splash', splash };
  assert.equal(shouldFadeStage(card, { mode: 'blackout' }), false);
  assert.equal(shouldFadeStage(card, { ...card, splash: { ...splash } }), false);
  assert.equal(shouldFadeStage({ mode: 'board' }, card), true);
  assert.equal(shouldFadeStage(card, { mode: 'board' }), true);
  assert.equal(shouldFadeStage(card, { ...card, splash: { ...splash, title: 'Updated' } }), true);
});

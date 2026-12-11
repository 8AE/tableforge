import { expect, test } from '@playwright/test';
import { CHANNEL_KEY } from '../src/lib/board.js';
import { expectPrivateTV, fireball, nearColor, openGm, pixels, seed, token, updateBoard, wall } from './spellHelpers.js';

const effects = '.spell-effects-layer .fx';
const area = (id, x = 5, y = 6) => ({ ...fireball, id, x, y, sizeFt: 10 });
const animations = (page) => page.evaluate(() => document.getAnimations()
  .filter((animation) => animation instanceof CSSAnimation && animation.effect?.target?.closest('.spell-effects-layer'))
  .map((animation) => ({
    name: animation.animationName,
    duration: animation.effect.getTiming().duration,
    iterations: animation.effect.getTiming().iterations === Infinity ? 'infinite' : animation.effect.getTiming().iterations,
    properties: [...new Set(animation.effect.getKeyframes().flatMap(Object.keys))]
      .filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key)),
  })));

async function setMotion(request, spellMotion) {
  expect((await request.put('/api/settings', { data: { spellMotion } })).ok()).toBe(true);
}

async function openTV(context, motion = '') {
  const tv = await context.newPage();
  await tv.goto(`/?view=player${motion ? `&motion=${motion}` : ''}`);
  await expect(tv.locator('.board-player')).toBeVisible();
  return tv;
}

async function publish(request, project, page, configure) {
  await updateBoard(request, project, configure);
  // Trigger the same refresh the GM sends after saving. Subscribe to DOM
  // mutations before this so even the shortest cast or dismiss can be seen.
  await page.evaluate((key) => {
    const channel = new BroadcastChannel(key);
    channel.postMessage({ type: 'refresh' });
    channel.close();
  }, CHANNEL_KEY);
}

async function watchPhases(page) {
  await page.evaluate(() => {
    window.spellPhases = [];
    const capture = (node) => {
      if (node.matches?.('.fx.is-cast, .fx.is-dismiss, .fx.is-fading')) {
        const body = node.querySelector('.fx-body');
        window.spellPhases.push({
          classes: [...node.classList],
          occluder: Boolean(node.closest('.spell-occluder-layer')),
          names: body.getAnimations().map(({ animationName }) => animationName),
          running: node.getAnimations({ subtree: true })
            .filter(({ playState }) => playState === 'running').map(({ animationName }) => animationName),
          duration: body.getAnimations()[0]?.effect.getTiming().duration,
          opacity: Number(getComputedStyle(body).opacity),
        });
      }
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') capture(record.target);
        for (const node of record.addedNodes) {
          capture(node);
          node.querySelectorAll?.('.fx').forEach(capture);
        }
      }
    }).observe(document.querySelector('.board'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
}

const expectPhase = (page, classes, name, duration) => expect.poll(() => page.evaluate(() => window.spellPhases))
  .toContainEqual(expect.objectContaining({
    classes: expect.arrayContaining(classes),
    ...(name ? { names: [name], duration } : {}),
  }));

test.afterEach(async ({ request }) => setMotion(request, 'auto'));

test('dismissing mid-cast preserves the visible scale and opacity', async ({ page, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Dismiss during Fireball cast', () => {});
  await openGm(page, project);
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);

  await publish(request, project, page, (board) => { board.effects = [fireball]; });
  const cast = page.locator('.spell-effects-layer.full .fx.is-cast .fx-body');
  const before = await cast.evaluate((body) => {
    const animation = document.getAnimations().find((item) => item.effect.target === body && item.animationName === 'fx-cast');
    animation.pause();
    animation.currentTime = 100;
    const { opacity, transform } = getComputedStyle(body);
    body.dataset.snapshotTest = 'original';
    return { opacity, transform, scaled: transform !== 'none' && !new DOMMatrix(transform).isIdentity };
  });
  expect(before.scaled).toBe(true);
  expect(Number(before.opacity)).toBeGreaterThan(0);
  expect(Number(before.opacity)).toBeLessThan(1);

  await publish(request, project, page, (board) => { board.effects = []; });
  const dismiss = page.locator('.spell-effects-layer .fx.is-dismiss .fx-body');
  await expect(dismiss).toHaveAttribute('data-snapshot-test', 'original');
  const start = await dismiss.evaluate((body) => {
    const animation = body.getAnimations().find((item) => item.animationName === 'fx-fade');
    animation.pause();
    animation.currentTime = 0;
    const { opacity, transform } = getComputedStyle(body);
    return { opacity, transform, snapshot: body.style.getPropertyValue('--fx-fade-from-transform') };
  });
  expect(start.transform).toBe(before.transform);
  expect(Number(start.opacity)).toBeCloseTo(Number(before.opacity), 5);
  expect(start.snapshot).toBe(before.transform);

  // Restore the same effect before the dismissal deadline so React reuses its body.
  await publish(request, project, page, (board) => { board.effects = [fireball]; });
  const restored = page.locator('.spell-effects-layer .fx:not(.is-dismiss) .fx-body');
  await expect(restored).toHaveAttribute('data-snapshot-test', 'original');
  expect(await restored.evaluate((body) => body.style.getPropertyValue('--fx-fade-from-transform'))).toBe('');
});

test('loaded effects loop on GM and TV without replaying their cast', async ({ page, context, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Loaded spell motion', (board) => {
    board.effects = [area('loaded'), { id: 'mist', spellId: 'fog-cloud', x: 11, y: 6 }];
  });
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  for (const view of [page, tv]) {
    await expect(view.locator(effects)).toHaveCount(2);
    await expect(view.locator('.fx.is-cast')).toHaveCount(0);
    await expect.poll(async () => (await animations(view)).map(({ name }) => name)).toContain('fx-ripple-out');
  }
  expect((await animations(page)).map(({ name }) => name)).toContain('fx-drift');
  expect(await tv.locator('.spell-occluder-layer').evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);
  await expectPrivateTV(tv, { opaqueCount: 1 });
});

test('API additions cast with the right variants and removals dismiss', async ({ page, context, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Cast variants', () => {});
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  await Promise.all([watchPhases(page), watchPhases(tv)]);
  const variants = [
    ['fireball', '', 'fx-cast', 420, 'fx-ripple-out'],
    ['cone-of-cold', 'cast-sweep', 'fx-cast-sweep', 420, 'fx-shimmer'],
    ['lightning-bolt', 'cast-strike', 'fx-cast-strike', 300, 'fx-flicker'],
    ['fog-cloud', 'cast-spread', 'fx-cast-spread', 600, 'fx-drift', 'fx-fog'],
    ['wall-of-fire', 'cast-wall', 'fx-cast-wall', 420, 'fx-ripple-out', 'fx-barrier', 'anim-ripple-out'],
    ['wall-of-force', 'cast-wall', 'fx-cast-wall', 420, 'fx-breathe-edge', null, 'anim-edge-breathe'],
  ];
  await publish(request, project, page, (board) => {
    board.effects = variants.map(([spellId], i) => ({ ...area(`new-${i}`, 3 + 2 * i), spellId }));
  });
  for (const [, variant, cast, duration, loop, tvOccluder, wallLoopClass] of variants) {
    const classes = ['is-cast', variant, wallLoopClass].filter(Boolean);
    await expectPhase(page, tvOccluder ? [...classes, tvOccluder] : classes, cast, duration);
    if (tvOccluder) {
      const occluder = tv.locator(`.spell-occluder-layer .${tvOccluder}`);
      await expect(occluder).toHaveCount(1);
      await expect(occluder).not.toHaveClass(/\bis-cast\b/);
    } else {
      await expectPhase(tv, classes, cast, duration);
    }
    await expect.poll(async () => (await animations(page)).map(({ name }) => name)).toContain(loop);
  }
  await expect(page.locator('.fx.is-cast')).toHaveCount(0);
  await expect(tv.locator('.spell-occluder-layer .fx')).toHaveCount(2);
  expect(await tv.evaluate(() => window.spellPhases.some(({ occluder, classes }) =>
    occluder && classes.includes('is-cast')))).toBe(false);
  expect(await tv.locator('.spell-occluder-layer').evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);

  await publish(request, project, page, (board) => { board.effects = []; });
  await expectPhase(page, ['is-dismiss'], 'fx-fade', 320);
  await expectPhase(tv, ['is-dismiss'], 'fx-fade', 320);
  await expect(page.locator('.spell-effect-label')).toHaveCount(0);
  await expect(page.locator(effects)).toHaveCount(0);
  await expect(tv.locator(effects)).toHaveCount(0);
});

test('removal at 100 ms into a cast fades from the current opacity', async ({ page, context, request }) => {
  const project = await seed(request, 'Dismiss during cast', () => {});
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  const now = Date.now();
  await tv.clock.install({ time: now });
  await tv.clock.pauseAt(now + 1000);
  await watchPhases(tv);
  await publish(request, project, page, (board) => {
    board.effects = [{ ...area('strike'), spellId: 'lightning-bolt' }];
  });
  const before = await tv.locator('.fx.is-cast .fx-body').evaluate((body) => {
    const [cast] = body.getAnimations();
    cast.pause();
    cast.currentTime = 100;
    return Number(getComputedStyle(body).opacity);
  });
  expect(before).toBeGreaterThan(0.25);
  expect(before).toBeLessThan(0.7);

  await publish(request, project, page, (board) => { board.effects = []; });
  await expectPhase(tv, ['is-dismiss'], 'fx-fade', 320);
  const after = await tv.evaluate(() => window.spellPhases.find(({ classes }) => classes.includes('is-dismiss')).opacity);
  expect(after).toBeGreaterThan(0);
  expect(after).toBeLessThanOrEqual(before + 0.03);
});

test('instant casts fade on TV and stay spent and labelled on the GM view', async ({ page, context, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Instant spell motion', (board) => {
    board.effects = [
      { ...area('loaded', 3), pinned: false },
      { id: 'ended-ward', spellId: 'magic-circle', x: 15, y: 6, roundsLeft: 0 },
    ];
  });
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  const spent = page.locator('.fx.is-spent');
  await expect(spent).toHaveCount(2);
  await expect(page.getByRole('img', { name: /Magic Circle.*ended/ })).toBeAttached();
  for (const mode of ['reduced', 'low-power', 'full']) {
    await setMotion(request, mode);
    await openGm(page, project);
    await expect(page.locator(`.spell-effects-layer.${mode}`)).toBeAttached();
    await expect(spent).toHaveCount(2);
    await expect(page.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    for (const fx of await spent.all()) {
      await expect(fx.locator('.fx-body')).toHaveCSS('opacity', '0.35');
      await expect(fx.locator('.fx-fill')).toHaveCSS('fill', 'rgb(93, 93, 93)');
      await expect(fx.locator('.fx-edge')).toHaveCSS('stroke-dasharray', '7px, 5px');
      await expect(fx.locator('.fx-edge')).toHaveCSS('vector-effect', 'non-scaling-stroke');
    }
  }
  await expect(tv.locator(effects)).toHaveCount(0);
  await Promise.all([watchPhases(page), watchPhases(tv)]);
  await publish(request, project, page, (board) => {
    board.effects.push({ ...area('fresh', 7), pinned: false }, area('pinned', 11));
  });
  await expectPhase(tv, ['is-cast', 'is-instant'], 'fx-cast', 420);
  await expectPhase(tv, ['is-fading'], 'fx-fade', 320);
  await expectPhase(page, ['is-fading'], 'fx-spend', 320);
  await expect(tv.locator(effects)).toHaveCount(1);
  await expect(tv.locator('.fx.is-spent')).toHaveCount(0);
  await expect(tv.locator('.fx-body')).toHaveCSS('opacity', '1');
  await expect(spent).toHaveCount(3);
  await tv.reload();
  await expect(tv.locator('.board-player')).toBeVisible();
  await expect(tv.locator(effects)).toHaveCount(1);
  await expectPrivateTV(tv);
  await watchPhases(tv);
  await expect(page.locator('.spell-effect-label-name').filter({ hasText: 'Fireball' })).toHaveCount(3);
  await publish(request, project, page, (board) => {
    board.effects.find(({ id }) => id === 'pinned').pinned = false;
  });
  await expectPhase(tv, ['is-fading'], 'fx-fade', 320);
  const fadingOpacity = await tv.evaluate(() => window.spellPhases.find(({ classes }) => classes.includes('is-fading')).opacity);
  expect(fadingOpacity).toBeGreaterThan(0);
  await expect(tv.locator(effects)).toHaveCount(0);
  await expect(spent).toHaveCount(4);
});

test('reduced motion uses a short cast fade and only opacity pulses on sustained fills', async ({ page, request }) => {
  await setMotion(request, 'auto');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const project = await seed(request, 'Reduced spell motion', (board) => { board.effects = [{ ...area('pulse'), spellId: 'magic-circle' }]; });
  await openGm(page, project);
  await expect(page.locator('.spell-effects-layer')).toHaveClass(/\breduced\b/);
  await watchPhases(page);
  await publish(request, project, page, (board) => {
    board.effects.push({ ...area('instant', 8), pinned: false }, { id: 'fog', spellId: 'fog-cloud', x: 12, y: 6 });
  });
  await expectPhase(page, ['is-cast'], 'fx-fade-in', 150);
  await expect.poll(async () => (await animations(page)).filter(({ iterations }) => iterations === 'infinite'))
    .toEqual([{ name: 'fx-slow-pulse', duration: 6000, iterations: 'infinite', properties: ['opacity'] }]);
  const explicit = await openTV(page.context(), 'full');
  await explicit.emulateMedia({ reducedMotion: 'reduce' });
  await expect(explicit.locator('.spell-effects-layer.full.motion-ok').first()).toBeAttached();
  await expect.poll(async () => (await animations(explicit)).map(({ name }) => name)).toContain('fx-orbit');
});

test('low power works through the shared setting and a TV-only URL override', async ({ page, context, request }) => {
  const project = await seed(request, 'Low-power spells', (board) => { board.effects = [area('loop')]; });
  await setMotion(request, 'low-power');
  await openGm(page, project);
  await expect(page.locator('.spell-effects-layer.low-power')).toBeAttached();
  expect(await animations(page)).toEqual([]);
  await watchPhases(page);
  await publish(request, project, page, (board) => { board.effects.push({ ...area('instant', 8), pinned: false }); });
  await expectPhase(page, ['is-cast'], 'fx-fade-in', 200);
  await expectPhase(page, ['is-fading'], 'fx-spend', 320);
  await setMotion(request, 'full');
  const tv = await openTV(context, 'Low-Power');
  await expect(tv.locator('.spell-effects-layer.low-power')).toBeAttached();
  expect(await animations(tv)).toEqual([]);
  const full = await openTV(context);
  await expect(full.locator('.spell-effects-layer.full')).toBeAttached();
  await expect.poll(async () => (await animations(full)).map(({ name }) => name)).toContain('fx-ripple-out');
});

test('auto uses core count only on TV and stops measuring when the board is empty', async ({ page, context, request }) => {
  await setMotion(request, 'auto');
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
    const raf = window.requestAnimationFrame.bind(window);
    window.frameRequests = 0;
    window.requestAnimationFrame = (callback) => {
      window.frameRequests++;
      return raf(callback);
    };
  });
  const project = await seed(request, 'TV core rule', (board) => { board.effects = [area('loaded')]; });
  await openGm(page, project);
  const tv = await openTV(context);
  await expect(page.locator('.spell-effects-layer.full')).toBeAttached();
  await expect(tv.locator('.spell-effects-layer.low-power')).toBeAttached();
  expect(await animations(tv)).toEqual([]);
  await publish(request, project, page, (board) => { board.effects = []; });
  await expect(page.locator('.spell-effects-layer')).toHaveCount(0);
  const requests = await page.evaluate(async () => {
    const before = window.frameRequests;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return window.frameRequests - before;
  });
  expect(requests).toBeLessThanOrEqual(2);
});

async function traceCast(page, trigger) {
  const session = await page.context().newCDPSession(page);
  const events = [];
  session.on('Tracing.dataCollected', ({ value }) => events.push(...value));
  const complete = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve));
  await session.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,toplevel' });
  try {
    await trigger();
  } finally {
    await session.send('Tracing.end');
    await complete;
    await session.detach();
  }
  const start = events.find(({ name }) => name === 'spell-cast-start');
  const end = events.find(({ name }) => name === 'spell-cast-end');
  expect(start).toBeDefined();
  expect(end).toBeDefined();
  const intervals = events.filter(({ pid, tid, name, ph, ts, dur }) =>
    pid === start.pid && tid === start.tid && ph === 'X'
      && ['RunTask', 'ThreadControllerImpl::RunTask'].includes(name)
      && ts < end.ts && ts + dur > start.ts,
  ).map(({ ts, dur }) => [Math.max(ts, start.ts), Math.min(ts + dur, end.ts)])
    .sort(([a], [b]) => a - b);
  expect(intervals.length).toBeGreaterThan(0);
  let previousEnd = start.ts;
  let total = 0;
  for (const [from, to] of intervals) {
    total += Math.max(0, to - Math.max(from, previousEnd));
    previousEnd = Math.max(previousEnd, to);
  }
  return total / 1000;
}

test('a seventh cast stays within the frame budget and loops stop at eight', async ({ page, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Spell budget', (board) => {
    board.effects = Array.from({ length: 6 }, (_, i) => area(`initial-${i}`, 3 + i));
  });
  await openGm(page, project);
  await expect(page.locator('.fx-anim')).toHaveCount(6);
  await page.evaluate(() => {
    // Mark after the poll's JSON is available, excluding HTTP and body decoding.
    // The observer forces animation style resolution before marking the end.
    const json = Response.prototype.json;
    Response.prototype.json = async function () {
      const payload = await json.call(this);
      if (this.url.endsWith('/api/projects') && payload.projects?.some(({ state }) =>
        state.boards.some(({ effects }) => effects?.some(({ id }) => id === 'budget-cast')))) {
        performance.mark('spell-cast-start');
      }
      return payload;
    };
    const observer = new MutationObserver(() => {
      const node = document.querySelector('.spell-effects-layer .fx.is-cast');
      if (!node || !performance.getEntriesByName('spell-cast-start').length) return;
      node.getAnimations({ subtree: true });
      performance.mark('spell-cast-end');
      performance.measure('spell-cast', 'spell-cast-start', 'spell-cast-end');
      observer.disconnect();
      Response.prototype.json = json;
    });
    observer.observe(document.querySelector('.drawing-layer'), { childList: true, subtree: true });
  });
  const elapsed = await traceCast(page, async () => {
    await publish(request, project, page, (board) => { board.effects.push(area('budget-cast', 9)); });
    await expect.poll(() => page.evaluate(() => performance.getEntriesByName('spell-cast').length)).toBe(1);
  });
  const measurement = `${elapsed.toFixed(2)} ms of main-thread tasks from decoded board to styled cast`;
  test.info().annotations.push({ type: 'cast budget', description: measurement });
  console.log(`SPELL_BUDGET ${measurement}`);
  expect(elapsed).toBeLessThan(16);
  await publish(request, project, page, (board) => {
    board.effects.push(area('eighth', 10), area('ninth', 11), area('tenth', 12));
  });
  await expect(page.locator('.fx-anim')).toHaveCount(8);
  await expect(page.locator('.fx.is-frozen')).toHaveCount(2);
  await expect(page.locator(effects).nth(0)).toHaveClass(/is-frozen/);
  await expect(page.locator(effects).nth(1)).toHaveClass(/is-frozen/);
  const keyframes = await page.evaluate(() => document.getAnimations()
    .filter((animation) => animation instanceof CSSAnimation)
    .map((animation) => [animation.animationName, ...new Set(animation.effect.getKeyframes().flatMap(Object.keys))]));
  expect(keyframes.some(([name]) => name === 'fx-ripple-out')).toBe(true);
  for (const [name, ...properties] of keyframes) {
    expect(properties.every((key) => ['opacity', 'transform', 'offset', 'computedOffset', 'easing', 'composite'].includes(key)), name).toBe(true);
  }
});

test('panning out of view pauses the loop until its world bounds return', async ({ page, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Offscreen loops', (board) => {
    board.effects = [area('west', 3), area('east', 17)];
  });
  await openGm(page, project);
  const shell = page.locator('.board-shell-gm');
  await shell.evaluate((node) => {
    // The shell is a flex item and normally grows to fill the map viewport.
    node.style.flex = 'none';
    node.style.width = '400px';
    node.scrollLeft = 0;
  });
  const probeVisibility = () => page.locator('.spell-effects-layer [data-fx-probe]').evaluateAll((probes) =>
    probes.map((probe) => {
      const shell = probe.closest('.board-shell-gm');
      const { left, top } = shell.getBoundingClientRect();
      const bounds = probe.getBoundingClientRect();
      return bounds.right > left && bounds.left < left + shell.clientWidth
        && bounds.bottom > top && bounds.top < top + shell.clientHeight;
    }));
  const west = page.locator(effects).first().locator('.fx-anim');
  const east = page.locator(effects).last().locator('.fx-anim');
  await expect.poll(probeVisibility).toEqual([true, false]);
  await expect(west).toHaveCSS('animation-play-state', 'running');
  await expect(east).toHaveCSS('animation-play-state', 'paused');
  await shell.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
  await expect.poll(probeVisibility).toEqual([false, true]);
  await expect(west).toHaveCSS('animation-play-state', 'paused');
  await expect(east).toHaveCSS('animation-play-state', 'running');
});

test('cast and ripple frames stay clipped at the wall on GM and TV', async ({ page, context, request }) => {
  await setMotion(request, 'full');
  const project = await seed(request, 'Animated wall clip', (board) => {
    board.lighting.walls = [wall('clip', 6, 0, 6, 14)];
  });
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  for (const view of [page, tv]) {
    const now = Date.now();
    await view.clock.install({ time: now });
    await view.clock.pauseAt(now + 1000);
  }
  await publish(request, project, page, (board) => { board.effects = [fireball]; });
  for (const view of [page, tv]) {
    await expect(view.locator('.spell-effects-layer')).toHaveAttribute('data-map-tone', 'light');
    await expect(view.locator('.fx.is-cast')).toHaveCount(1);
    for (const time of [120, 280, 760, 1220]) {
      await view.locator('.fx').evaluate((node, time) => {
        node.getAnimations({ subtree: true }).forEach((animation) => {
          animation.pause();
          animation.currentTime = time;
        });
      }, time);
      const [inside, across] = await pixels(view, [[5.3, 5.4], [6.7, 5.4]]);
      expect(inside[1]).toBeLessThan(235);
      nearColor(across, [255, 255, 255]);
    }
  }
  await expectPrivateTV(tv);
});


test('Full keeps running cast motion under OS reduced motion and shows the live Settings hint', async ({ page, request }) => {
  await setMotion(request, 'auto');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const project = await seed(request, 'Explicit Full spell motion under OS reduction', () => {});
  await openGm(page, project);
  const settings = page.getByRole('navigation', { name: 'App settings' }).getByRole('button', { name: 'Settings' });
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  const modes = dialog.getByRole('group', { name: 'Spell animations' });
  const hint = dialog.getByText('Your system prefers reduced motion', { exact: true });
  await settings.click();
  await expect(modes.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close settings' }).click();

  await watchPhases(page);
  await publish(request, project, page, (board) => { board.effects.push({ ...area('auto-cast'), pinned: false }); });
  await expectPhase(page, ['is-cast'], 'fx-fade-in', 150);
  expect(await page.evaluate(() => window.spellPhases.flatMap(({ running }) => running))).not.toContain('fx-cast');

  await settings.click();
  await modes.getByRole('button', { name: 'Full' }).click();
  await expect(hint).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(hint).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(hint).toBeVisible();
  await modes.getByRole('button', { name: 'Reduced' }).click();
  await expect(hint).toHaveCount(0);
  await modes.getByRole('button', { name: 'Full' }).click();
  await expect(hint).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).click();

  await watchPhases(page);
  await publish(request, project, page, (board) => { board.effects.push({ ...area('full-cast', 11), pinned: false }); });
  await expect(page.locator('.spell-effects-layer')).toHaveClass(/\bfull motion-ok\b/);
  await expectPhase(page, ['is-cast'], 'fx-cast', 420);
  await expect.poll(() => page.evaluate(() => window.spellPhases.flatMap(({ running }) => running))).toContain('fx-cast');
});

test('caster-attached emanations follow token visibility live on the TV', async ({ page, context, request }) => {
  const project = await seed(request, 'Spirit Guardians follows TV token visibility', (board) => {
    board.tokens = [token('Cleric', 6, 6, { layer: 'dm' })];
    board.effects = [
      { id: 'guardians', spellId: 'spirit-guardians', casterId: 'Cleric', x: 6.5, y: 6.5, visibleToPlayers: true },
      area('public-sentinel', 13),
    ];
  });
  await openGm(page, project);
  const tv = await openTV(context, 'full');
  const gmGuardians = page.getByRole('img', { name: /Spirit Guardians/ });
  const tvGuardians = tv.locator('.spell-effects-layer .fx-emanation');
  await expect(gmGuardians).toBeAttached();
  await expect(tv.locator(effects)).toHaveCount(1);
  await expect(tvGuardians).toHaveCount(0);
  await publish(request, project, page, (board) => { board.tokens[0].layer = 'player'; });
  await expect(tvGuardians).toHaveCount(1);
  await expect(gmGuardians).toBeAttached();
  await publish(request, project, page, (board) => { board.tokens[0].visible = false; });
  await expect(tvGuardians).toHaveCount(0);
  await expect(tv.locator(effects)).toHaveCount(1);
  await expect(gmGuardians).toBeAttached();
});

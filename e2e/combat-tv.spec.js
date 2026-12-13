import { expect, test } from '@playwright/test';
import { openGm, seed, token } from './spellHelpers.js';

function encounter(board) {
  board.round = 3;
  board.lighting = { ...board.lighting, enabled: true, ambient: 'bright', walls: [], lights: [] };
  const enemy = { side: 'foe', visionEnabled: false, conditions: ['charmed'], hp: { cur: 3721, max: 9353, temp: 6147 } };
  board.tokens = [
    token('Kara', 3, 7, { tremorsenseFeet: 30, hp: { cur: 8317, max: 8529 } }),
    token('Ogre', 9, 7, { ...enemy, conditions: ['charmed', 'prone', 'stunned'], exhaustion: 4 }),
    token('SecretWraith', 6, 7, { ...enemy, invisible: true }),
    token('SecretImp', 16, 7, { ...enemy, invisible: true }),
    token('SecretChief', 5, 4, { ...enemy, layer: 'dm' }),
    token('SecretScout', 11, 4, { ...enemy, visible: false }),
    token('Brom', 12, 9, { hp: { cur: 0, max: 20 } }),
    token('Orc', 7, 10, { dead: true, visionEnabled: false }),
  ];
  board.combat = { active: true, turn: 0, showOnTv: true, order: board.tokens.map(({ id }) => ({ tokenId: id })) };
  board.effects = [{ id: 'cloud', spellId: 'fog-cloud', x: 16, y: 12, roundsLeft: 3,
    casterId: 'Ogre', concentration: true, visibleToPlayers: false }];
}

const projectPoll = (tv) => tv.waitForResponse((response) =>
  new URL(response.url()).pathname === '/api/projects' && response.request().method() === 'GET', { timeout: 5000 });

async function expectPrivate(tv) {
  const html = await tv.locator('body').evaluate((body) => body.outerHTML);
  expect(html).not.toMatch(/SecretWraith|SecretImp|SecretChief|SecretScout|Concentration check|\bDC\b/);
  // Four-digit sentinels avoid matching the small coordinates in SVG icon paths.
  expect(html).not.toMatch(/\b(?:3721|9353|6147|8317|8529)\b/);
  await expect(tv.locator('.token-sensed')).toHaveCount(1);
  await expect(tv.locator('.token-sensed')).toBeEmpty();
}

async function expectStatic(tv) {
  const animated = await tv.locator('.tv-turns, .tv-turns *, .tv-marks, .tv-marks *').evaluateAll((nodes) =>
    nodes.some((node) => [null, '::before', '::after'].some((pseudo) => {
      const style = getComputedStyle(node, pseudo);
      return style.animationName !== 'none' || style.transitionDuration !== '0s';
    })));
  expect(animated).toBe(false);
}

for (const enabled of [true, false]) {
  test(`TV shows an invisible party viewer without combat details (lighting ${enabled ? 'on' : 'off'})`, async ({ page, request }) => {
    await seed(request, `Invisible party viewer lighting ${enabled ? 'on' : 'off'}`, (board) => {
      board.lighting = { ...board.lighting, enabled, ambient: 'bright' };
      board.tokens = [token('Kara', 3, 7, {
        invisible: true, conditions: ['prone'], hp: { cur: 3721, max: 9353, temp: 6147 },
      })];
      board.combat = { active: true, turn: 0, showOnTv: true, order: [{ tokenId: 'Kara' }] };
      board.effects = [{ id: 'cloud', spellId: 'fog-cloud', x: 16, y: 12, roundsLeft: 3,
        casterId: 'Kara', concentration: true, visibleToPlayers: true }];
    });
    await page.goto('/?view=player');
    const kara = page.locator('.map-token.token-invisible[data-token-id="Kara"]');
    await expect(kara).toBeVisible();
    await expect(page.locator('.tv-turns')).toBeVisible();
    await expect(page.locator('.tv-turn')).toHaveCount(0);
    await expect(kara.locator('.tv-marks, .tv-health, .tv-conditions, .tv-concentration')).toHaveCount(0);
    expect(await kara.evaluate((node) => node.outerHTML)).not.toMatch(/3721|9353|6147/);
  });
}

for (const mode of ['full', 'low-power']) {
  test(`TV combat privacy, idle polls and GM controls (${mode})`, async ({ page, browser, request }) => {
    const project = await seed(request, 'TV combat ' + mode, encounter);
    await openGm(page, project);
    await page.keyboard.press('c');
    const next = page.getByRole('tabpanel', { name: 'Combat' }).getByRole('button', { name: /Next turn/ });
    await expect(next).toBeVisible();

    // A separate context receives no GM BroadcastChannel messages.
    const tv = await browser.newPage({ reducedMotion: 'no-preference' });
    await tv.goto(new URL('/?view=player&motion=' + mode, page.url()).href);
    await expect(tv.locator('.player-screen')).toHaveAttribute('data-motion', mode);
    const strip = tv.locator('.tv-turns');
    const turn = strip.locator('[aria-current="step"] .tv-turn-name');
    await expect(strip).toHaveAttribute('role', 'status');
    await expect(strip).toHaveAttribute('aria-live', 'off');
    await expect(strip.locator('.tv-round')).toHaveText('Round 3');
    await expect(strip.locator('.tv-turn')).toHaveCount(4);
    await expect(turn).toHaveText('Kara');
    await expect(strip.locator('.tv-turn.dead')).toHaveCSS('opacity', '0.55');
    await expect(tv.getByRole('button', { name: 'Brom, Downed' }).locator('.tv-health')).toBeVisible();
    await expect(tv.getByRole('button', { name: 'Orc, Dead' }).locator('.tv-health')).toBeVisible();
    const ogre = tv.getByRole('button', { name: 'Ogre, Bloodied' });
    await expect(ogre.locator('.tv-health')).toBeVisible();
    await expect(ogre.locator('.tv-conditions > span')).toHaveText(['E4', '', '', '+1']);
    await expect(ogre.locator('.tv-concentration')).toHaveCount(0);
    await expectPrivate(tv);
    if (mode === 'low-power') await expectStatic(tv);
    else {
      await expect(strip.locator('.tv-turn').first()).toHaveCSS('transition-duration', '0.15s', { pseudo: 'before' });
      await tv.emulateMedia({ reducedMotion: 'reduce' });
      await expectStatic(tv);
      await tv.emulateMedia({ reducedMotion: 'no-preference' });
    }

    await tv.evaluate(() => {
      window.combatMutations = 0;
      const selector = '.tv-turns, .tv-marks';
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.target.closest?.(selector) || record.target.parentElement?.closest(selector)
            || [...record.addedNodes, ...record.removedNodes].some((node) => node.matches?.(selector) || node.querySelector?.(selector))) {
            window.combatMutations++;
          }
        }
      });
      observer.observe(document.body, { subtree: true, attributes: true, characterData: true, childList: true });
    });
    for (let i = 0; i < 3; i++) expect((await projectPoll(tv)).status()).toBe(304);
    expect(await tv.evaluate(() => window.combatMutations)).toBe(0);

    // Click just after a poll so the 250 ms save finishes before the next GET.
    const poll = projectPoll(tv);
    await next.click();
    expect((await poll).status()).toBe(200);
    await expect(turn).toHaveText('Ogre', { timeout: 1200 });
    await expectPrivate(tv);
    await expect(ogre.locator('.tv-marks.active')).toBeVisible();
    await next.click();
    await expect(turn).toHaveCount(0);
    await expect(strip.locator('[aria-current]')).toHaveCount(0);
    await expect(strip.locator('.tv-turn')).toHaveCount(4);
    await expect(tv.locator('.tv-marks.active')).toHaveCount(0);
    await expectPrivate(tv);

    const toggle = page.getByRole('switch', { name: 'Show turn order on TV' });
    await toggle.click();
    await expect(strip).toHaveCount(0);
    await toggle.click();
    await expect(strip).toBeVisible();
    await page.locator('.combat-row[aria-label="Ogre"]').click();
    await page.keyboard.press('a');
    await page.getByRole('switch', { name: 'Show status on TV' }).click();
    await expect(ogre.locator('.tv-conditions, .tv-concentration')).toHaveCount(0);
    await expect(ogre.locator('.tv-marks.bloodied .tv-health')).toBeVisible();
    await expectPrivate(tv);
    await tv.close();
  });
}

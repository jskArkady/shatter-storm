const test = require('node:test');
const assert = require('node:assert/strict');
const { createGamePage, snapshot, step, startGame, enterNameScreen } = require('./helpers/game-page');

test('failed score saves keep the form and retry saves exactly one entry', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await enterNameScreen(page);
    await page.evaluate(() => {
        window.originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    });
    await page.locator('#player-name').fill('Retry');
    await page.getByRole('button', { name: 'Save score', exact: true }).click();
    await step(page, 2);
    const failed = await snapshot(page);
    assert.equal(failed.state, 'NAME_INPUT');
    assert.equal(failed.ranking.length, 0);
    assert.equal(await page.locator('#player-name').inputValue(), 'Retry');
    assert.match(await page.locator('#name-notice').textContent(), /could not be saved/);
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await page.getByRole('button', { name: 'Save score', exact: true }).click();
    const saved = await snapshot(page);
    assert.equal(saved.state, 'RANKING');
    assert.equal(saved.ranking.length, 1);
    assert.equal(saved.ranking[0].score, failed.score);
    assert.equal(saved.ranking[0].name, 'Retry');
});

test('ranking frames reuse cached storage and external changes invalidate it', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await page.getByRole('button', { name: 'Ranking', exact: true }).click();
    await page.evaluate(() => {
        window.rankingReads = 0;
        const getItem = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) { window.rankingReads++; return getItem.call(this, key); };
    });
    for (let i = 0; i < 10; i++) await step(page, 0);
    assert.equal(await page.evaluate(() => window.rankingReads), 0);
    await page.evaluate(() => {
        localStorage.setItem('shatterStorm_v7', JSON.stringify([{ name: 'External', score: 99, level: 1, date: '09/17' }]));
        window.dispatchEvent(new StorageEvent('storage', { key: 'shatterStorm_v7' }));
    });
    assert.equal((await snapshot(page)).ranking[0].name, 'External');
    assert.equal(await page.evaluate(() => window.rankingReads), 1);
});

test('keyboard menu navigation selects a world and opens ranking without starting play', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    assert.equal(await page.locator(':focus').getAttribute('id'), 'start-game');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('id'), 'show-ranking');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('data-theme'), 'forge');
    await page.keyboard.press('Space');
    assert.equal((await snapshot(page)).themeKey, 'forge');
    assert.equal((await snapshot(page)).state, 'MENU');
    assert.equal(await page.locator('[data-theme="forge"]').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    assert.equal((await snapshot(page)).state, 'RANKING');
    await page.keyboard.press('Escape');
    await step(page, 0);
    assert.equal(await page.locator(':focus').getAttribute('id'), 'start-game');
});

test('mobile controls remain touch sized and can pause, resume and quit', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { touch: true });
    if (!page) return;
    for (const button of await page.locator('#menu-controls button').all()) {
        const rect = await button.boundingBox();
        assert.ok(rect.height >= 44 && rect.width >= 44);
        assert.ok(rect.x >= 0 && rect.x + rect.width <= 390);
    }
    await startGame(page, true);
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    const paused = await snapshot(page);
    await step(page, 5);
    assert.equal(paused.state, 'PAUSED');
    assert.deepEqual((await snapshot(page)).balls, paused.balls);
    await page.getByRole('button', { name: 'Resume', exact: true }).tap();
    assert.equal((await snapshot(page)).state, 'PLAYING');
    assert.equal((await snapshot(page)).bulletsLeft, paused.bulletsLeft);
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    await page.getByRole('button', { name: 'Quit', exact: true }).tap();
    assert.equal((await snapshot(page)).state, 'GAME_OVER');
});

test('desktop native controls align with the canvas menu and pause targets do not overlap', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await page.setViewportSize({ width: 1101, height: 826 });
    await page.locator('[data-theme="forge"]').click();
    assert.equal((await snapshot(page)).themeKey, 'forge');
    assert.equal((await snapshot(page)).state, 'MENU');
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    await page.evaluate(() => gameTest.finishIntro());
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await step(page, 0);
    const resume = await page.getByRole('button', { name: 'Resume', exact: true }).boundingBox();
    const quit = await page.getByRole('button', { name: 'Quit', exact: true }).boundingBox();
    assert.ok(resume.height >= 44 && quit.height >= 44);
    assert.ok(resume.y + resume.height <= quit.y);
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    assert.equal((await snapshot(page)).state, 'PLAYING');
});

for (const reducedMotion of ['reduce', 'no-preference']) {
    test(`combo impacts respect reduced motion: ${reducedMotion}`, { timeout: 60000 }, async t => {
        const page = await createGamePage(t, { reducedMotion });
        if (!page) return;
        await startGame(page);
        await page.evaluate(() => gameTest.hitBrickAtCombo(4));
        const hit = await snapshot(page);
        assert.equal(hit.combo, 5);
        if (reducedMotion === 'reduce') {
            assert.equal(hit.shake.intensity, 0);
            assert.equal(hit.depthPulse, 0);
            await step(page);
            assert.equal((await snapshot(page)).shake.x, 0);
            assert.equal((await snapshot(page)).shake.y, 0);
        } else {
            assert.ok(hit.shake.intensity > 0);
        }
    });
}

test('WebGL buffers follow display size while game coordinates stay fixed', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { touch: true, webgl: true });
    if (!page) return;
    await startGame(page, true);
    assert.equal((await snapshot(page)).renderFlags.useThreeGameplay, true);
    for (const viewport of [{ width: 390, height: 844 }, { width: 800, height: 600 }]) {
        await page.setViewportSize(viewport);
        await page.waitForFunction(() => ['scene3d', 'scene3d-gameplay', 'scene3d-overlay'].every(id => {
            const canvas = document.getElementById(id);
            const rect = canvas.getBoundingClientRect();
            const ratio = Math.min(devicePixelRatio || 1, 1.5);
            return canvas.width === Math.round(rect.width * ratio) && canvas.height === Math.round(rect.height * ratio);
        }), null, { polling: 50 });
        assert.deepEqual(await page.locator('#game').evaluate(canvas => [canvas.width, canvas.height]), [1600, 1200]);
        await step(page);
        assert.equal((await snapshot(page)).renderFlags.useThreeGameplay, true);
    }
});

for (const [outward, inward, direction] of [['ArrowRight', 'ArrowLeft', -1], ['a', 'd', 1]]) {
    test(`holding ${outward} at the wall allows immediate reverse movement`, { timeout: 60000 }, async t => {
        const page = await createGamePage(t);
        if (!page) return;
        await startGame(page);
        await page.keyboard.down(outward);
        await step(page, 120);
        await page.keyboard.up(outward);
        const before = await snapshot(page);
        assert.equal(before.state, 'PLAYING');
        assert.equal(before.mouseX, before.paddle.x);
        assert.equal(before.paddle.x, direction < 0 ? 1600 - before.paddle.w / 2 : before.paddle.w / 2);
        await page.keyboard.down(inward);
        await step(page);
        await page.keyboard.up(inward);
        assert.ok(((await snapshot(page)).paddle.x - before.paddle.x) * direction > 0);
    });
}

test('pause keys ignore repeats and Space resumes once while repeated shooting remains available', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    for (const key of ['p', 'Escape']) {
        await page.keyboard.down(key);
        await page.keyboard.down(key); // Playwright sends repeat=true for an already held key.
        assert.equal((await snapshot(page)).state, 'PAUSED');
        await page.keyboard.up(key);
        await page.keyboard.down(key);
        await page.keyboard.down(key);
        assert.equal((await snapshot(page)).state, 'PLAYING');
        await page.keyboard.up(key);
    }
    await page.keyboard.press('p');
    const paused = await snapshot(page);
    await step(page, 5);
    assert.deepEqual((await snapshot(page)).balls, paused.balls);
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    const resumed = await snapshot(page);
    assert.equal(resumed.state, 'PLAYING');
    assert.equal(resumed.bulletsLeft, paused.bulletsLeft, 'holding the resume key must not fire');
    await page.keyboard.up('Space');
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    assert.equal((await snapshot(page)).bulletsLeft, resumed.bulletsLeft - 2);
});

test('keyboard play, pause, quit, native name registration, ranking and menu work together', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.keyboard.press('p');
    assert.equal((await snapshot(page)).state, 'PAUSED');
    await page.keyboard.press('Escape');
    await enterNameScreen(page);
    assert.equal(await page.locator('#player-name').getAttribute('maxlength'), '10');
    assert.equal(await page.locator('#player-name').evaluate(input => input.required), true);
    await page.locator('#player-name').fill('   ');
    await page.getByRole('button', { name: 'Save score', exact: true }).click();
    assert.equal((await snapshot(page)).state, 'NAME_INPUT');
    assert.equal((await snapshot(page)).ranking.length, 0);
    await page.locator('#player-name').fill('  Pilot  ');
    await page.locator('#player-name').press('Enter');
    await step(page, 0);
    const saved = await snapshot(page);
    assert.equal(saved.state, 'RANKING');
    assert.equal(saved.ranking.length, 1);
    assert.equal(saved.ranking[0].name, 'Pilot');
    assert.equal(saved.ranking[0].score, saved.score);
    assert.equal(await page.locator('#name-entry').isVisible(), false);
    await page.keyboard.press('Enter');
    assert.equal((await snapshot(page)).state, 'MENU');
});

test('typing gameplay keys and composing a name cannot trigger game commands', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await enterNameScreen(page);
    const input = page.locator('#player-name');
    const before = await snapshot(page);
    await input.pressSequentially('adpQ ADP');
    await input.press('Space');
    await step(page, 3);
    let after = await snapshot(page);
    assert.equal(after.state, 'NAME_INPUT');
    assert.equal(after.paddle.x, before.paddle.x);
    assert.equal(after.bulletsLeft, before.bulletsLeft);
    // Browser automation cannot operate an OS IME; dispatch its DOM composition boundary.
    await input.dispatchEvent('compositionstart');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
    await input.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
    assert.equal((await snapshot(page)).state, 'NAME_INPUT');
    assert.equal((await snapshot(page)).ranking.length, 0);
    await input.dispatchEvent('compositionend', { data: '한' });
    await input.press('Escape');
    await step(page, 0);
    assert.equal((await snapshot(page)).state, 'RANKING');
    assert.equal((await snapshot(page)).ranking.length, 0);
    await page.keyboard.press('Enter');
    await startGame(page);
    const restarted = await snapshot(page);
    await step(page);
    assert.equal((await snapshot(page)).paddle.x, restarted.paddle.x, 'typing must not leave movement keys held');
});

test('touch-only play reaches the native name form and can save or skip', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { touch: true });
    if (!page) return;
    for (const save of [true, false]) {
        await startGame(page, true);
        await enterNameScreen(page, true);
        await page.locator('#player-name').tap();
        await page.locator('#player-name').fill(save ? '터치' : 'Skip me');
        if (save) await page.getByRole('button', { name: 'Save score', exact: true }).tap();
        else await page.locator('#skip-name').tap();
        await step(page, 0);
        const result = await snapshot(page);
        assert.equal(result.state, 'RANKING');
        assert.equal(result.ranking.length, 1);
        assert.equal(result.ranking[0].name, '터치');
        assert.equal(await page.locator('#name-entry').isVisible(), false);
        await page.locator('#game').tap();
        await step(page, 0);
        assert.equal((await snapshot(page)).state, 'MENU');
    }
});

for (const webgl of [false, true]) {
    test(webgl ? 'actual WebGL context loss falls back and movement continues' : 'WebGL-disabled game still renders and responds to pointer movement', { timeout: 60000 }, async t => {
        const page = await createGamePage(t, { webgl });
        if (!page) return;
        await startGame(page);
        if (webgl) {
            const before = await snapshot(page);
            assert.equal(before.renderFlags.useThreeGameplay, true, 'This check requires functional WebGL');
            await page.evaluate(async () => {
                await Promise.all(['scene3d', 'scene3d-gameplay', 'scene3d-overlay'].map(id => new Promise((resolve, reject) => {
                    const canvas = document.getElementById(id);
                    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
                    const extension = context && context.getExtension('WEBGL_lose_context');
                    if (!extension) { reject(new Error('WEBGL_lose_context is unavailable for ' + id)); return; }
                    canvas.addEventListener('webglcontextlost', resolve, { once: true });
                    extension.loseContext();
                })));
            });
        }
        await step(page);
        assert.deepEqual((await snapshot(page)).renderFlags, {
            useThreeEffects: false, useThreeGameplay: false, useThreeOverlay: false,
        });
        const before = await snapshot(page);
        const rect = await page.locator('#game').boundingBox();
        await page.mouse.move(rect.x + rect.width * 0.7, rect.y + rect.height * 0.8);
        await step(page);
        const after = await snapshot(page);
        assert.equal(after.state, 'PLAYING');
        assert.ok(after.paddle.x > before.paddle.x);
        assert.notDeepEqual(after.balls, before.balls);
        assert.equal(await page.locator('#game').evaluate(canvas => {
            const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            return pixels.some((value, index) => index % 4 === 3 && value > 0);
        }), true, 'The Canvas fallback must produce visible pixels');
    });
}

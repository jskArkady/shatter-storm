const test = require('node:test');
const assert = require('node:assert/strict');
const { createGamePage, snapshot, step, startGame, enterNameScreen } = require('./helpers/game-page');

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

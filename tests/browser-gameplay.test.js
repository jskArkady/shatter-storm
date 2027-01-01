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

test('one Q only pauses the run and a second Q quits it', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.keyboard.down('q');
    await page.keyboard.down('q');
    assert.equal((await snapshot(page)).state, 'PAUSED', 'holding Q must not quit');
    await page.keyboard.up('q');
    await page.keyboard.press('p');
    assert.equal((await snapshot(page)).state, 'PLAYING');
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    assert.equal((await snapshot(page)).state, 'GAME_OVER');
});

test('the Resume button holds play for a second while the paddle returns to the pointer', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.keyboard.press('p');
    await step(page, 0);
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    const resumed = await snapshot(page);
    const field = await page.locator('#game').boundingBox();
    await page.mouse.move(field.x + field.width * 0.2, field.y + field.height * 0.9);
    await page.keyboard.press('Space');
    await step(page, 50);
    const held = await snapshot(page);
    assert.ok(Math.abs(held.paddle.x - 320) < 2);
    assert.deepEqual(held.balls, resumed.balls);
    assert.equal(held.bulletsLeft, resumed.bulletsLeft);
    assert.equal(held.gameplayTimeMs, resumed.gameplayTimeMs);
    await step(page, 15);
    assert.notDeepEqual((await snapshot(page)).balls, resumed.balls);
});

test('game buttons stay off the paddle track and never block steering', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    for (const [width, height] of [[1920, 969], [1440, 789], [1366, 650], [1024, 768], [1180, 820], [1101, 826], [1280, 850], [1200, 800], [1512, 982], [844, 390], [390, 844]]) {
        await page.setViewportSize({ width, height });
        const field = await page.locator('#game').boundingBox();
        const paddleTop = field.y + field.height * 1145 / 1200;
        for (const id of ['pause-game', 'toggle-sound']) {
            const box = await page.locator('#' + id).boundingBox();
            const overlapsTrack = box.y + box.height > paddleTop && box.y < field.y + field.height
                && box.x < field.x + field.width && box.x + box.width > field.x;
            assert.equal(overlapsTrack, false, `${id} covers the paddle track at ${width}x${height}`);
            const scale = field.width / 1600;
            const coversLives = box.x < field.x + 1582 * scale && box.x + box.width > field.x + 1510 * scale
                && box.y < field.y + 34 * scale && box.y + box.height > field.y + 14 * scale;
            assert.equal(coversLives, false, `${id} covers the lives at ${width}x${height}`);
            assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await step(page, 1);
            const expected = Math.min(1520, (box.x + box.width / 2 - field.x) * 1600 / field.width);
            assert.ok(Math.abs((await snapshot(page)).paddle.x - expected) < 2, `${id} stops the paddle at ${width}x${height}`);
        }
    }
});

test('mute works from the button and the M key, survives a reload, and leaves typed names alone', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    const sound = page.getByRole('button', { name: 'Mute sound', exact: true });
    assert.equal(await sound.getAttribute('aria-pressed'), 'false');
    await startGame(page);
    await sound.click();
    assert.equal((await snapshot(page)).isMuted, true);
    const ammo = (await snapshot(page)).bulletsLeft;
    await page.keyboard.press('Space');
    assert.equal((await snapshot(page)).bulletsLeft, ammo - 1, 'Space must keep shooting after the button was used');
    await page.keyboard.press('p');
    await step(page, 0);
    await sound.click();
    assert.equal((await snapshot(page)).isMuted, false, 'the small-window pause screen must not cover the button');
    await sound.click();
    await page.reload();
    await page.waitForFunction(() => !!globalThis.gameTest);
    assert.equal(await sound.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('m');
    assert.equal((await snapshot(page)).isMuted, false);
    await startGame(page);
    await enterNameScreen(page);
    await page.locator('#player-name').pressSequentially('Mmm');
    assert.equal((await snapshot(page)).isMuted, false);
    assert.equal(await sound.isVisible(), false);
});

test('small windows explain every item in the menu', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { touch: true });
    if (!page) return;
    assert.equal(await page.locator('#item-help li').count(), 4);
    for (const name of ['MULTI BALL', 'WIDE PADDLE', 'FIRE BALL', 'MEGA BALL']) {
        assert.equal(await page.locator('#item-help').getByText(name).isVisible(), true);
    }
    await page.setViewportSize({ width: 1920, height: 969 });
    assert.equal(await page.locator('#item-help').isVisible(), false);
});

test('WebGL hits keep layers aligned and finished games leave nothing on later screens', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { webgl: true, reducedMotion: 'no-preference' });
    if (!page) return;
    assert.equal(await page.evaluate(() => gameTest.visuals().leftovers), 0, 'the first menu must not show a paddle glow');
    await page.locator('[data-theme="monolith"]').click();
    await page.locator('#start-game').click();
    await page.evaluate(() => { gameTest.finishIntro(); gameTest.hitBrickAtCombo(4); gameTest.randomScenario(); });
    assert.ok((await snapshot(page)).depthPulse > 0);
    const playing = await page.evaluate(() => gameTest.visuals());
    assert.deepEqual(playing.layerScales, [1, 1]);
    assert.ok(playing.leftovers > 3);
    await enterNameScreen(page);
    await page.locator('#skip-name').click();
    await step(page, 0);
    for (const state of ['RANKING', 'MENU']) {
        assert.equal((await snapshot(page)).state, state);
        assert.equal(await page.evaluate(() => gameTest.visuals().leftovers), 0, `${state} must be clean`);
        await page.keyboard.press('Enter');
        await step(page, 0);
    }
});

test('WebGL draws a full stage in a few batches and refreshes them after hits, worlds and stages', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { webgl: true });
    if (!page) return;
    await startGame(page);
    const load = () => page.evaluate(() => gameTest.webglLoad());
    await page.evaluate(() => { gameTest.loadStage(10); gameTest.grantItem('MULTI_BALL'); gameTest.visualNoise(); gameTest.step(5); });
    const full = await load();
    assert.equal(full.living, 1482);
    assert.deepEqual([full.drawn, full.lights], [1482, 1482]);
    assert.ok(full.calls.every(count => count <= 12), `draw calls per layer: ${full.calls}`);
    await page.evaluate(() => gameTest.destroyBrick());
    const hit = await load();
    assert.deepEqual([hit.living, hit.drawn, hit.lights], [1481, 1481, 1481]);
    await page.evaluate(() => gameTest.pickTheme('biomech'));
    assert.notDeepEqual((await load()).firstColor, hit.firstColor);
    await page.evaluate(() => gameTest.loadStage(1));
    assert.equal((await load()).drawn, 760);
});

test('the loop draws once per simulation step and stops behind the opaque small-window menu', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    const frames = (from, hz) => page.evaluate(times => gameTest.countFrames(times), Array.from({ length: hz }, (_, i) => from + i * 1000 / hz));
    await page.evaluate(() => gameTest.countFrames([9990]));
    assert.equal(await frames(10000, 60), 0, 'the small-window menu covers every canvas');
    const sameInstant = () => page.evaluate(() => gameTest.countFrames([12000, 12000]) + gameTest.countFrames([12000]));
    await page.evaluate(() => { gameTest.countFrames([12000]); document.getElementById('start-game').click(); });
    assert.equal(await sameInstant(), 1, 'a new screen is drawn even without a simulation step');
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    assert.equal(await sameInstant(), 1, 'a resize clears the canvases and needs a frame');
    await page.reload();
    await page.waitForFunction(() => !!globalThis.gameTest);
    await page.setViewportSize({ width: 1920, height: 969 });
    assert.ok(await frames(20000, 60) >= 58, 'the large menu is drawn on the canvas');
    await startGame(page);
    const fast = await frames(30000, 144);
    assert.ok(fast >= 58 && fast <= 61, `144 Hz display drew ${fast} frames`);
});

for (const reducedMotion of ['reduce', 'no-preference']) {
    test(`combo and item impacts respect reduced motion: ${reducedMotion}`, { timeout: 60000 }, async t => {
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
        for (const [id, intensity] of [['MULTI_BALL', 6], ['MEGA_BALL', 4]]) {
            await page.evaluate(id => gameTest.grantItem(id), id);
            assert.equal((await snapshot(page)).shake.intensity, reducedMotion === 'reduce' ? 0 : intensity);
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

test('the Enter that opens the name form does not submit it empty', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => {
        window.invalidEvents = 0;
        document.getElementById('player-name').addEventListener('invalid', () => { window.invalidEvents++; });
    });
    await enterNameScreen(page);
    assert.equal(await page.evaluate(() => window.invalidEvents), 0);
    await page.locator('#player-name').press('Enter');
    assert.equal(await page.evaluate(() => window.invalidEvents), 1, 'a deliberate empty submit still warns');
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

for (const touch of [false, true]) {
    test(`stage upgrades wait for ${touch ? 'touch' : 'keyboard'} choice and stack for one run`, { timeout: 60000 }, async t => {
        const page = await createGamePage(t, { touch });
        if (!page) return;
        await startGame(page, touch);
        for (const choice of ['ammo', 'fire', 'multi', 'ammo']) {
            await page.evaluate(() => { gameTest.clearStage(); gameTest.finishClear(); });
            assert.equal((await snapshot(page)).state, 'UPGRADE');
            await step(page, 600);
            assert.equal((await snapshot(page)).state, 'UPGRADE');
            const button = page.locator(`[data-upgrade="${choice}"]`);
            if (touch) {
                const box = await button.boundingBox();
                assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 390);
                await button.tap();
            } else {
                await button.focus();
                await page.keyboard.press('Enter');
            }
            assert.equal((await snapshot(page)).state, 'STAGE_INTRO');
            await page.evaluate(() => gameTest.finishIntro());
        }
        let result = await snapshot(page);
        assert.deepEqual(result.upgrades, { ammo: 2, fire: 1, multi: 1 });
        assert.equal(result.bulletsLeft, 16);
        await page.evaluate(() => { gameTest.grantItem('FIRE_BALL'); gameTest.grantItem('MULTI_BALL'); });
        result = await snapshot(page);
        assert.equal(result.effects.fireBall, 12000);
        assert.equal(result.balls.length, 19);
        await page.evaluate(() => gameTest.restart());
        assert.deepEqual((await snapshot(page)).upgrades, { ammo: 0, fire: 0, multi: 0 });
    });
}

test('cleanup support respects pause and waits between ammo refills', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => { gameTest.setupScenario({ idle: 7900 }); gameTest.parkBall(); });
    await page.keyboard.press('p');
    await step(page, 600);
    assert.equal((await snapshot(page)).bulletsLeft, 0);
    await page.keyboard.press('p');
    await step(page, 7);
    assert.equal((await snapshot(page)).bulletsLeft, 3);
    await page.evaluate(() => gameTest.setAmmo(0));
    await step(page, 1);
    assert.equal((await snapshot(page)).bulletsLeft, 0);
});

test('eight seconds with few balls makes the next brick hit drop one multi ball', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    // The 8 HP brick survives every hit, so a drop can only come from the guarantee.
    const hitBrick = async () => {
        await page.evaluate(() => gameTest.shootAtBrick());
        await step(page);
        return (await snapshot(page)).items;
    };
    await page.evaluate(() => { gameTest.setupScenario({ hp: 8, lowBall: 7900 }); gameTest.parkBall(5); });
    assert.deepEqual(await hitBrick(), []);
    await page.keyboard.press('p');
    await step(page, 600);
    await page.keyboard.press('p');
    assert.deepEqual(await hitBrick(), [], 'pausing must not advance the timer');
    await step(page, 5);
    assert.deepEqual(await hitBrick(), ['MULTI_BALL']);
    assert.deepEqual(await hitBrick(), ['MULTI_BALL'], 'the timer restarts after a drop');
    await page.evaluate(() => { gameTest.setupScenario({ hp: 8, lowBall: 7900 }); gameTest.parkBall(6); });
    await step(page, 10);
    assert.deepEqual(await hitBrick(), [], 'more than five balls resets the timer');
});

test('piercing contact hits once and ball versus bullet scoring stays distinct', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => gameTest.setupScenario({ hp: 4, fire: true }));
    await step(page, 4);
    let result = await snapshot(page);
    assert.deepEqual(result.brickHp, [3]);
    assert.equal(result.score, 104);
    assert.equal(result.combo, 1);
    assert.ok(result.balls[0].vy < 0);
    await step(page, 4);
    await page.evaluate(() => gameTest.reverseBall());
    await step(page, 3);
    assert.deepEqual((await snapshot(page)).brickHp, [2], 're-entering a brick can damage it again');
    await page.evaluate(() => { gameTest.setupScenario({ hp: 2 }); gameTest.parkBall(); gameTest.shootAtBrick(); });
    await step(page);
    result = await snapshot(page);
    assert.equal(result.score, 0);
    assert.deepEqual(result.brickHp, [1]);
    await page.evaluate(() => gameTest.shootAtBrick());
    await step(page);
    result = await snapshot(page);
    assert.equal(result.score, 25);
    assert.equal(result.combo, 0);
    assert.equal(result.state, 'STAGE_CLEAR');
});

test('item effects expire, wide paddle resets, and multiball remains capped', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => {
        gameTest.setupScenario();
        gameTest.grantItem('WIDE_PADDLE'); gameTest.grantItem('FIRE_BALL'); gameTest.grantItem('MEGA_BALL');
        for (let i = 0; i < 25; i++) gameTest.grantItem('MULTI_BALL');
    });
    assert.equal((await snapshot(page)).balls.length, 200);
    await page.evaluate(() => gameTest.parkBall());
    // Keep the ball away from the bricks and paddle while timers advance normally.
    for (let i = 0; i < 11; i++) {
        await page.evaluate(() => gameTest.parkBall());
        await step(page, 60);
    }
    const result = await snapshot(page);
    assert.deepEqual(result.effects, { widePaddle: 0, fireBall: 0, megaBall: 0 });
    assert.equal(result.paddle.targetW, 160);
});

test('canvas brick updates coalesce until render and visual randomness cannot alter a seeded run', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { seed: 42 });
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => gameTest.setupScenario({ hp: 8 }));
    assert.equal(await page.evaluate(() => gameTest.countLayerUpdates('hits')), 1);
    assert.equal(await page.evaluate(() => gameTest.countLayerUpdates('none')), 0);
    await page.evaluate(() => gameTest.restart());
    const first = await page.evaluate(() => gameTest.randomScenario());
    await page.evaluate(() => { gameTest.restart(); gameTest.visualNoise(); });
    const second = await page.evaluate(() => gameTest.randomScenario());
    assert.deepEqual(second, first);
    assert.equal((await snapshot(page)).runSeed, 42);
});

test('run results span stages and retry restores the original seed with fresh stats', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    const initial = await snapshot(page);
    await page.evaluate(() => {
        gameTest.setupScenario({ hp: 1 });
        gameTest.step();
        gameTest.finishClear();
    });
    await page.locator('[data-upgrade="ammo"]').click();
    await page.evaluate(() => {
        gameTest.finishIntro();
        gameTest.grantItem('MULTI_BALL');
        gameTest.parkBall();
        gameTest.step(60);
    });
    await page.keyboard.press('q');
    await step(page, 120);
    await page.keyboard.press('q');
    const stats = page.locator('#run-results dd');
    assert.deepEqual(await stats.allTextContents(), ['2', '1', '1×', '16', '0:01']);
    const score = (await snapshot(page)).score;
    assert.equal(await page.locator('#final-score').textContent(), score.toLocaleString());
    assert.equal(await page.locator('#best-score').isVisible(), true);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('#player-name').fill('Retry');
    await page.keyboard.press('Enter');
    const retry = await snapshot(page);
    assert.equal(retry.state, 'STAGE_INTRO');
    assert.equal(retry.ranking.length, 1);
    assert.equal(retry.ranking[0].score, score);
    for (const key of ['runSeed', 'level', 'score', 'upgrades', 'gameplayTimeMs', 'balls', 'bulletsLeft']) {
        assert.deepEqual(retry[key], initial[key], key);
    }
    await page.evaluate(() => gameTest.finishIntro());
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    assert.deepEqual(await stats.allTextContents(), ['1', '0', '0×', '1', '0:00']);
    assert.equal(await page.locator('#best-score').isVisible(), false);
    await page.locator('#results-menu').click();
    await page.keyboard.press('Escape');
    assert.equal((await snapshot(page)).state, 'MENU');
});

test('touch results fit narrow screens and allow retry after skipping a score', { timeout: 60000 }, async t => {
    const page = await createGamePage(t, { touch: true, seed: 0 });
    if (!page) return;
    await page.setViewportSize({ width: 320, height: 568 });
    await startGame(page, true);
    await page.evaluate(() => { for (let i = 0; i < 3; i++) gameTest.loseBalls(); });
    for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
        await page.setViewportSize(viewport);
        assert.ok(await page.locator('#run-results').evaluate(el =>
            el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
        for (const button of await page.locator('#run-results button').all()) {
            const box = await button.boundingBox();
            assert.ok(box.height >= 44 && box.y + box.height <= viewport.height);
        }
    }
    await page.locator('#retry-run').tap();
    await page.locator('#skip-name').tap();
    const retry = await snapshot(page);
    assert.equal(retry.state, 'STAGE_INTRO');
    assert.equal(retry.lives, 3);
    assert.equal(retry.runSeed, 0);
    assert.equal(retry.ranking.length, 0);
});

test('a full ranking can remove score eligibility while results are open', { timeout: 60000 }, async t => {
    const page = await createGamePage(t);
    if (!page) return;
    await startGame(page);
    await page.evaluate(() => gameTest.hitBrickAtCombo(4));
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    assert.equal(await page.locator('#best-score').isVisible(), true);
    await page.evaluate(() => {
        const entries = Array.from({ length: 10 }, (_, i) => ({
            name: 'Player' + i, score: 10000 + i, level: 2, date: '09/17',
        }));
        localStorage.setItem('shatterStorm_v7', JSON.stringify(entries));
        window.dispatchEvent(new StorageEvent('storage', { key: 'shatterStorm_v7' }));
    });
    assert.equal(await page.locator('#best-score').isVisible(), false);
    assert.equal(await page.locator('#results-notice').textContent(), '');
    await page.locator('#retry-run').click();
    const retry = await snapshot(page);
    assert.equal(retry.state, 'STAGE_INTRO');
    assert.equal(retry.ranking.length, 10);
});

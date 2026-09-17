const assert = require('node:assert/strict');
const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { launchBrowser, collectPageErrors } = require('./browser');

async function createGamePage(t, { touch = false, webgl = false, reducedMotion = 'reduce' } = {}) {
    const browser = await launchBrowser(t, webgl ? [] : ['--disable-webgl']);
    if (!browser) return null;
    const directory = mkdtempSync(join(tmpdir(), 'shatter-storm-gameplay-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const root = resolve(__dirname, '../..');
    for (const file of ['index.html', 'style.css', 'game-rules.js', 'three-renderer.js', 'vendor']) {
        cpSync(join(root, file), join(directory, file), { recursive: true });
    }
    const source = readFileSync(join(root, 'game.js'), 'utf8');
    assert.match(source, /\}\)\(\);\s*$/);
    // Hooks exist only in this temporary copy. State changes still run the game logic.
    const hook = `
globalThis.gameTest = {
    step(count = 1) { for (let i = 0; i < count; i++) update(); render(); },
    finishIntro() { update(STAGE_INTRO_DURATION_MS); render(); },
    loseBalls() { balls = []; update(); render(); },
    hitBrickAtCombo(count) {
        const brick = bricks.findLast(brick => brick.alive);
        balls = [createBall(brick.x + brick.w / 2, brick.y + brick.h + BALL_R + 1, 0, currentBallSpeed())];
        combo = count;
        lastHitTime = gameplayTimeMs;
        update(); render();
    },
    snapshot() { return {
        state, paddle: { ...paddle }, mouseX, balls: balls.map(ball => ({ ...ball })),
        lives, score, bulletsLeft, effects: { ...effects }, renderFlags: { ...renderFlags },
        startButton: startButton && { ...startButton }, ranking: loadRanking(),
        themeKey: currentThemeKey, combo, shake: { ...shake }, depthPulse,
    }; },
};
render();
`;
    writeFileSync(join(directory, 'game.js'), source.replace(/\}\)\(\);\s*$/, hook + '\n})();\n'));
    const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1000, height: 800 },
        hasTouch: touch,
        isMobile: touch,
        reducedMotion,
    });
    collectPageErrors(page, t);
    await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
    await page.goto(pathToFileURL(join(directory, 'index.html')).href);
    await page.waitForFunction(() => !!globalThis.gameTest);
    return page;
}

const snapshot = page => page.evaluate(() => gameTest.snapshot());
const step = (page, count = 1) => page.evaluate(n => gameTest.step(n), count);

async function startGame(page, touch = false) {
    if (touch) {
        await page.getByRole('button', { name: 'Start game', exact: true }).tap();
    } else {
        await page.keyboard.press('Enter');
    }
    assert.equal((await snapshot(page)).state, 'STAGE_INTRO');
    await page.evaluate(() => gameTest.finishIntro());
    assert.equal((await snapshot(page)).state, 'PLAYING');
}

async function enterNameScreen(page, touch = false) {
    if (touch) {
        for (let i = 0; i < 3; i++) await page.evaluate(() => gameTest.loseBalls());
        assert.equal((await snapshot(page)).state, 'GAME_OVER');
        await page.locator('#game').tap();
    } else {
        await page.keyboard.press('q');
        assert.equal((await snapshot(page)).state, 'GAME_OVER');
        await page.keyboard.press('Enter');
    }
    await step(page, 0);
    assert.equal((await snapshot(page)).state, 'NAME_INPUT');
    assert.equal(await page.locator('#name-entry').isVisible(), true);
}

module.exports = { createGamePage, snapshot, step, startGame, enterNameScreen };

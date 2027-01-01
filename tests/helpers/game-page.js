const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { launchBrowser, collectPageErrors } = require('./browser');

async function createGamePage(t, { touch = false, webgl = false, reducedMotion = 'reduce', seed } = {}) {
    const browser = await launchBrowser(t, webgl ? [] : ['--disable-webgl']);
    if (!browser) return null;
    const root = resolve(__dirname, '../..');
    const source = readFileSync(join(root, 'game.js'), 'utf8');
    assert.match(source, /\}\)\(\);\s*$/);
    // Hooks exist only in the served response. State changes still run the game logic.
    const hook = `
globalThis.gameTest = {
    step(count = 1) { for (let i = 0; i < count; i++) update(); render(); },
    clearStage() { bricks.forEach(br => { br.alive = false; }); markAllBricksChanged(); update(); render(); },
    finishClear() { update(STAGE_CLEAR_DURATION_MS); render(); },
    restart() { startGame(); render(); },
    grantItem(id) { applyItem({ type: { id } }); },
    setupScenario({ hp = 4, fire = false, ammo = 0, idle = 0, lowBall = 0 } = {}) {
        state = 'PLAYING';
        const br = { x: 700, y: BRICK_OFFSET_TOP, w: BRICK_W, h: BRICK_H, hp, maxHp: hp, alive: true, flashTimer: 0, row: 0 };
        bricks = [br]; brickRows = [[br]];
        balls = [createBall(br.x + br.w / 2, br.y + br.h + BALL_R + 1, 0)];
        effects = { widePaddle: 0, fireBall: fire ? 10000 : 0, megaBall: 0 };
        bullets = []; items = []; score = 0; combo = 0; bulletsLeft = ammo;
        lastDestructionTime = gameplayTimeMs - idle;
        lowBallMs = lowBall;
        markAllBricksChanged();
        render();
    },
    reverseBall() { balls[0].vy *= -1; },
    parkBall(count = 1) { balls = Array.from({ length: count }, () => createBall(W / 2, H / 2, 0)); },
    setAmmo(value) { bulletsLeft = value; },
    shootAtBrick() { bullets.push({ x: bricks[0].x + 2, y: bricks[0].y + 4 + BULLET_SPEED, vy: -BULLET_SPEED }); },
    countLayerUpdates(action) {
        const original = updateBrickLayer;
        let count = 0;
        updateBrickLayer = () => { count++; original(); };
        try {
            if (action === 'hits') for (let i = 0; i < 3; i++) damageBrick(bricks[0], { source: 'bullet', nx: 0, ny: -1 });
            render(); render();
        } finally { updateBrickLayer = original; }
        return count;
    },
    randomScenario() {
        const initial = createBall();
        const rows = generateEndlessLevel(10).rows;
        items = [];
        for (let i = 0; i < 30; i++) tryDropItem(i, 0);
        return { velocity: [initial.vx, initial.vy], rows, drops: items.map(item => item.type.id) };
    },
    visualNoise() { for (let i = 0; i < 100; i++) { spawnParticles(20, 20, '#fff'); rand(0, 1); } },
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
        state, level, upgrades: { ...upgrades }, runSeed, brickHp: bricks.map(br => br.hp), gameplayTimeMs, paddle: { ...paddle }, mouseX, balls: balls.map(ball => ({ ...ball })), items: items.map(item => item.type.id),
        lives, score, bulletsLeft, effects: { ...effects }, renderFlags: { ...renderFlags },
        startButton: startButton && { ...startButton }, ranking: loadRanking(),
        themeKey: currentThemeKey, combo, shake: { ...shake }, depthPulse, isMuted,
    }; },
    // Runs the real loop with the given display times and reports how often it drew a frame.
    countFrames(timestamps) {
        const original = render;
        let count = 0;
        render = () => { count++; original(); };
        try { timestamps.forEach(loop); } finally { render = original; }
        return count;
    },
    loadStage(number) { level = number - 1; loadLevel(level); state = 'PLAYING'; render(); },
    pickTheme(key) { setTheme(key); render(); },
    destroyBrick() { const brick = bricks.find(brick => brick.alive); while (brick.alive) damageBrick(brick, { source: 'bullet', nx: 0, ny: -1 }); render(); },
    webglLoad() {
        const { brickMesh, brickLightBatch, renderer } = threeGameplayRenderer;
        return {
            calls: [threeRenderer.renderer, renderer, threeOverlayRenderer.renderer].map(({ info }) => info.render.calls),
            living: bricks.filter(brick => brick.alive).length, drawn: brickMesh.count, lights: brickLightBatch.count,
            firstColor: [...brickMesh.instanceColor.array.slice(0, 3)],
        };
    },
    visuals() {
        const { balls, itemGlows, bulletGlows, brickFlashes, paddleAura, comboPulse } = getRenderSnapshot();
        return {
            leftovers: balls.length + itemGlows.length + bulletGlows.length + brickFlashes.length + Number(paddleAura !== null) + Number(comboPulse !== null),
            layerScales: [threeGameplayRenderer.gameplayRoot.scale.x, threeOverlayRenderer.overlayRoot.scale.x],
        };
    },
};
render();
`;
    const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1000, height: 800 },
        hasTouch: touch,
        isMobile: touch,
        reducedMotion,
    });
    collectPageErrors(page, t);
    await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
    // Swapping the script in flight avoids a temp copy, which sandboxed (snap) browsers cannot read.
    await page.route('**/game.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: source.replace(/\}\)\(\);\s*$/, () => `${hook}\n})();\n`),
    }));
    await page.goto(pathToFileURL(join(root, 'index.html')).href + (seed === undefined ? '' : `?seed=${seed}`));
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
        await page.locator('#results-ranking').tap();
    } else {
        await page.keyboard.press('q');
        await page.keyboard.press('q');
        assert.equal((await snapshot(page)).state, 'GAME_OVER');
        await page.keyboard.press('Enter');
    }
    await step(page, 0);
    assert.equal((await snapshot(page)).state, 'NAME_INPUT');
    assert.equal(await page.locator('#name-entry').isVisible(), true);
}

module.exports = { createGamePage, snapshot, step, startGame, enterNameScreen };

(function initShatterLogic(root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.ShatterLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createShatterLogic() {
    'use strict';

    const BRICK_SCORE_BY_HP = [0, 10, 25, 50, 80, 115, 155, 200, 250];
    const COMBO_LABELS = [
        [3, 'COMBO!'],
        [5, 'GREAT!'],
        [10, 'AMAZING!'],
        [20, 'RAMPAGE!'],
        [35, 'RELENTLESS!'],
        [60, 'DOMINATING!'],
        [100, 'DEVASTATING!'],
        [170, 'CATASTROPHIC!'],
        [280, 'WORLDBREAKER!'],
        [450, 'SINGULARITY!'],
        [700, 'PARADOX!'],
        [1100, 'COSMIC!'],
        [1700, 'UNFATHOMABLE!'],
        [2600, 'BEYOND LIMIT!'],
    ];

    // Gameplay owns this stream; visual effects continue to use Math.random.
    function createSeededRandom(seed) {
        let value = seed >>> 0;
        return () => {
            value = (value + 0x6D2B79F5) >>> 0;
            let mixed = Math.imul(value ^ value >>> 15, value | 1);
            mixed ^= mixed + Math.imul(mixed ^ mixed >>> 7, mixed | 61);
            return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
        };
    }

    function generateEndlessRows(stageIndex, random, rowCount = 39, cols = 38) {
        const pattern = (stageIndex - 10) % 3;
        const shift = Math.floor(random() * 6);
        const maxHp = Math.min(3 + Math.floor((stageIndex - 10) / 3), 8);
        return Array.from({ length: rowCount }, (_, r) =>
            Array.from({ length: cols }, (_, c) => {
                const filled = pattern === 0 ? (c + Math.floor(r / 6) + shift) % 10 < 7
                    : pattern === 1 ? r % 8 < 5 && (c + shift) % 9 < 6
                    : (r + c + shift) % 12 < 4 || (r - c + cols + shift) % 12 < 4;
                return filled ? 1 + Math.floor(random() * maxHp) : 0;
            }));
    }

    function getCleanupAmmo({ remaining, idleMs, bullets }) {
        return remaining > 0 && remaining <= 5 && idleMs >= 8000
            ? Math.max(0, 3 - bullets) : 0;
    }

    function ballRectCollision(ball, rect) {
        const cx = clamp(ball.x, rect.x, rect.x + rect.w);
        const cy = clamp(ball.y, rect.y, rect.y + rect.h);
        let dx = ball.x - cx, dy = ball.y - cy;
        const d = Math.hypot(dx, dy);
        const radius = ball.megaR || ball.r;
        if (d >= radius) return null;
        if (d === 0) {
            const distances = [ball.y - rect.y, rect.y + rect.h - ball.y,
                ball.x - rect.x, rect.x + rect.w - ball.x];
            const face = distances.indexOf(Math.min(...distances));
            const normals = [[0, -1], [0, 1], [-1, 0], [1, 0]];
            [dx, dy] = normals[face];
            return { nx: dx, ny: dy, overlap: radius + distances[face] };
        }
        return { nx: dx / d, ny: dy / d, overlap: radius - d };
    }

    function reflectBall(ball, nx, ny) {
        const dot = ball.vx * nx + ball.vy * ny;
        ball.vx -= 2 * dot * nx;
        ball.vy -= 2 * dot * ny;
    }

    function countLevelBricks(rows) {
        let count = 0;
        for (const row of rows) {
            for (const cell of row) {
                if (cell > 0) count++;
            }
        }
        return count;
    }

    function getBrickScore(maxHp) {
        return BRICK_SCORE_BY_HP[maxHp] ?? BRICK_SCORE_BY_HP[BRICK_SCORE_BY_HP.length - 1];
    }

    function getStageBulletCapacity(stageIndex, baseBullets) {
        const stageNumber = (stageIndex ?? 0) + 1;
        const bonusSteps = Math.floor(stageNumber / 10);
        return (baseBullets ?? 0) + bonusSteps * 10;
    }

    function cloneRows(rows) {
        return (rows || []).map(row => row.slice());
    }

    function getComboLabel(combo) {
        let label = '';
        for (const [threshold, text] of COMBO_LABELS) {
            if (combo >= threshold) label = text;
        }
        return label;
    }

    function getStageDensityPasses(stageIndex) {
        if (stageIndex <= 0) return 0;
        if (stageIndex <= 2) return 1;
        if (stageIndex <= 4) return 2;
        if (stageIndex <= 6) return 3;
        if (stageIndex <= 9) return 4;
        return Math.min(5 + Math.floor((stageIndex - 10) / 4), 6);
    }

    function averagePositive(values) {
        const positives = values.filter(value => value > 0);
        if (positives.length === 0) return 1;
        const sum = positives.reduce((acc, value) => acc + value, 0);
        return Math.max(1, Math.round(sum / positives.length));
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function advanceFixedStepClock({
        timestamp,
        lastTimestamp = null,
        accumulatorMs = 0,
        stepMs,
        maxDeltaMs,
    }) {
        if (!Number.isFinite(timestamp) || !Number.isFinite(stepMs) || stepMs <= 0) {
            throw new TypeError('A finite timestamp and positive stepMs are required');
        }

        if (lastTimestamp === null || !Number.isFinite(lastTimestamp)) {
            return { lastTimestamp: timestamp, accumulatorMs: 0, steps: 0, frameDeltaMs: 0 };
        }

        const safeMaxDelta = Number.isFinite(maxDeltaMs) && maxDeltaMs >= 0
            ? maxDeltaMs
            : stepMs;
        const frameDeltaMs = clamp(timestamp - lastTimestamp, 0, safeMaxDelta);
        const totalMs = Math.max(0, accumulatorMs) + frameDeltaMs;
        const steps = Math.floor((totalMs + stepMs * 1e-9) / stepMs);

        return {
            lastTimestamp: timestamp,
            accumulatorMs: Math.max(0, totalMs - steps * stepMs),
            steps,
            frameDeltaMs,
        };
    }

    function densifyStageRows(rows, stageIndex) {
        const passes = getStageDensityPasses(stageIndex);
        if (passes <= 0) return cloneRows(rows);

        let current = cloneRows(rows);
        const height = current.length;
        const width = current[0]?.length ?? 0;

        for (let pass = 0; pass < passes; pass++) {
            const next = cloneRows(current);

            for (let r = 0; r < height; r++) {
                for (let c = 0; c < width; c++) {
                    if (current[r][c] > 0) continue;

                    const left = current[r]?.[c - 1] ?? 0;
                    const right = current[r]?.[c + 1] ?? 0;
                    const up = current[r - 1]?.[c] ?? 0;
                    const down = current[r + 1]?.[c] ?? 0;
                    const diagonals = [
                        current[r - 1]?.[c - 1] ?? 0,
                        current[r - 1]?.[c + 1] ?? 0,
                        current[r + 1]?.[c - 1] ?? 0,
                        current[r + 1]?.[c + 1] ?? 0,
                    ];
                    const orthCount = [left, right, up, down].filter(value => value > 0).length;
                    const diagonalCount = diagonals.filter(value => value > 0).length;

                    let shouldFill = (left > 0 && right > 0) || (up > 0 && down > 0);
                    if (!shouldFill && passes >= 2) shouldFill = orthCount >= 3;
                    if (!shouldFill && passes >= 3) shouldFill = orthCount >= 2 && diagonalCount >= 2;
                    if (!shouldFill && passes >= 4) shouldFill = diagonalCount >= 3;
                    if (!shouldFill) continue;

                    next[r][c] = averagePositive([left, right, up, down, ...diagonals]);
                }
            }

            current = next;
        }

        return current;
    }

    function getBrickLayoutMetrics({ width, cols, offsetLeft, pad }) {
        const playfieldWidth = width - offsetLeft * 2;
        return {
            playfieldWidth,
            brickWidth: (playfieldWidth - pad * (cols - 1)) / cols,
        };
    }

    function getBrickRowRange({ y, radius, brickOffsetTop, brickHeight, brickPad, rowCount }) {
        if (rowCount <= 0) return { start: 0, end: -1 };

        const stride = brickHeight + brickPad;
        const start = Math.max(0, Math.min(
            rowCount - 1,
            Math.floor((y - radius - brickOffsetTop) / stride),
        ));
        const end = Math.max(0, Math.min(
            rowCount - 1,
            Math.floor((y + radius - brickOffsetTop) / stride),
        ));

        return { start, end };
    }

    function trimRankingEntries(ranking, maxEntries) {
        return [...(ranking || [])]
            .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
            .slice(0, Math.max(0, maxEntries || 0));
    }

    function sanitizeRankingEntries(ranking) {
        const entries = [];
        let invalidCount = 0;

        for (const entry of ranking || []) {
            const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
            const score = entry?.score;
            const level = entry?.level;
            const date = typeof entry?.date === 'string' ? entry.date.trim() : '';

            if (
                name.length === 0
                || name.length > 10
                || !Number.isSafeInteger(score)
                || score < 0
                || !Number.isSafeInteger(level)
                || level < 1
                || date.length === 0
                || date.length > 40
            ) {
                invalidCount++;
                continue;
            }

            entries.push({
                name,
                score,
                level,
                date,
            });
        }

        return { entries, invalidCount };
    }

    function getRankingLayout(maxEntries) {
        if ((maxEntries ?? 0) >= 10) {
            return {
                titleY: 54,
                titleSize: 40,
                startY: 118,
                rowHeight: 90,
                headerFont: 'bold 18px sans-serif',
                rankFont: '24px sans-serif',
                bodyFont: 'bold 22px sans-serif',
                metaFont: 'bold 14px sans-serif',
                emptyFont: 'bold 22px sans-serif',
                footerFontSize: 18,
                headerLabelOffset: -16,
                dividerOffset: 12,
                firstRowOffset: 46,
                footerY: 1160,
                noticeY: 1132,
            };
        }

        return {
            titleY: 55,
            titleSize: 34,
            startY: 110,
            rowHeight: 42,
            headerFont: 'bold 13px sans-serif',
            rankFont: '16px sans-serif',
            bodyFont: '16px sans-serif',
            metaFont: '12px sans-serif',
            emptyFont: '17px sans-serif',
            footerFontSize: 15,
            headerLabelOffset: -10,
            dividerOffset: 6,
            firstRowOffset: 20,
            footerY: 1155,
            noticeY: 1128,
        };
    }

    function loadRankingStore(storage, key) {
        if (!storage || typeof storage.getItem !== 'function') {
            return { ranking: [], error: 'unavailable' };
        }

        let raw;
        try {
            raw = storage.getItem(key);
        } catch {
            return { ranking: [], error: 'unavailable' };
        }

        if (!raw) return { ranking: [], error: null };

        let ranking;
        try {
            ranking = JSON.parse(raw);
        } catch {
            return { ranking: [], error: 'invalid_data' };
        }

        if (!Array.isArray(ranking)) {
            return { ranking: [], error: 'invalid_data' };
        }

        const { entries, invalidCount } = sanitizeRankingEntries(ranking);
        return {
            ranking: entries,
            error: invalidCount > 0 ? 'invalid_data' : null,
        };
    }

    function pickMultiBallSource(balls, fallback, random = Math.random) {
        if (Array.isArray(balls) && balls.length > 0) {
            const index = Math.min(
                balls.length - 1,
                Math.floor(random() * balls.length),
            );
            const source = balls[index];
            return { x: source.x, y: source.y };
        }

        return { x: fallback.x, y: fallback.y };
    }

    function resolveFrameOutcome({ allBricksCleared, ballsRemaining, lives }) {
        if (allBricksCleared) {
            return { state: 'STAGE_CLEAR', lives, respawn: false, clearItems: true };
        }

        if (ballsRemaining > 0) {
            return { state: 'PLAYING', lives, respawn: false, clearItems: false };
        }

        const nextLives = lives - 1;
        return {
            state: nextLives <= 0 ? 'GAME_OVER' : 'RESPAWN',
            lives: nextLives,
            respawn: nextLives > 0,
            clearItems: false,
        };
    }

    function createBrickImpactBurst(brick, color) {
        return {
            x: brick.x + brick.w / 2,
            y: brick.y + brick.h / 2,
            baseRadius: Math.max(brick.w, brick.h) * 0.6,
            life: 1,
            decay: 0.14,
            color,
        };
    }

    function isBrickDepthMeshEnabled(themeKey) {
        switch (themeKey) {
            case 'diorama':
            case 'biomech':
            case 'monolith':
                return false;
            default:
                return true;
        }
    }

    function getThemeHitProfile(themeKey) {
        switch (themeKey) {
            case 'diorama':
                return {
                    hitParticles: 10,
                    breakParticles: 24,
                    kick: 9,
                    depthPulse: 0.18,
                    sliceLength: 1.45,
                    sliceThickness: 1.15,
                    sliceDecay: 0.17,
                };
            case 'biomech':
                return {
                    hitParticles: 8,
                    breakParticles: 22,
                    kick: 7,
                    depthPulse: 0.16,
                    sliceLength: 1.25,
                    sliceThickness: 1.5,
                    sliceDecay: 0.13,
                };
            case 'monolith':
                return {
                    hitParticles: 6,
                    breakParticles: 20,
                    kick: 12,
                    depthPulse: 0.2,
                    sliceLength: 1.8,
                    sliceThickness: 0.9,
                    sliceDecay: 0.19,
                };
            default:
                return {
                    hitParticles: 4,
                    breakParticles: 18,
                    kick: 4,
                    depthPulse: 0.08,
                    sliceLength: 1.05,
                    sliceThickness: 1,
                    sliceDecay: 0.15,
                };
        }
    }

    function createImpactSlice(brick, { color, nx = 1, ny = 0, destroyed = false, themeKey = '' }) {
        const profile = getThemeHitProfile(themeKey);
        const baseLength = Math.max(brick.w, brick.h) * profile.sliceLength * (destroyed ? 1.35 : 1);
        const baseThickness = Math.min(brick.w, brick.h) * 0.24 * profile.sliceThickness;
        return {
            x: brick.x + brick.w / 2,
            y: brick.y + brick.h / 2,
            length: Number(baseLength.toFixed(2)),
            thickness: Number(baseThickness.toFixed(2)),
            angle: Number((Math.atan2(ny, nx) + Math.PI / 2).toFixed(4)),
            life: 1,
            decay: profile.sliceDecay,
            color,
        };
    }

    function advanceImpactBursts(bursts) {
        const next = [];
        for (const burst of bursts || []) {
            const life = burst.life - burst.decay;
            if (life <= 0) continue;
            next.push({ ...burst, life });
        }
        return next;
    }

    function advanceImpactSlices(slices) {
        const next = [];
        for (const slice of slices || []) {
            const life = slice.life - slice.decay;
            if (life <= 0) continue;
            next.push({ ...slice, life });
        }
        return next;
    }

    function collectActiveBrickFlashes(bricks, { brickStyle, brickFlashFrames }) {
        const flashes = [];
        const radius = brickStyle === 'wireframe' ? 2 : 4;

        for (const brick of bricks || []) {
            if (!brick.alive || brick.flashTimer <= 0) continue;
            flashes.push({
                x: brick.x + brick.w / 2,
                y: brick.y + brick.h / 2,
                width: brick.w,
                height: brick.h,
                alpha: 0.18 + (brick.flashTimer / brickFlashFrames) * 0.5,
                radius,
            });
        }

        return flashes;
    }

    function collectActiveItemGlows(items) {
        const glows = [];
        for (const item of items || []) {
            glows.push({
                x: item.x,
                y: item.y,
                radius: 15 + item.glow * 5,
                alpha: 0.16 + item.glow * 0.22,
                color: item.color,
            });
        }
        return glows;
    }

    function resolveComboPulse({ comboDisplay, comboCount, theme, width, height }) {
        if (!comboDisplay?.label || (comboDisplay.alpha ?? 0) <= 0.05) return null;

        return {
            x: width / 2,
            y: height / 2 - 70,
            alpha: comboDisplay.alpha,
            scale: comboDisplay.scale,
            color: comboCount >= 20 ? '#ff0055' : comboCount >= 10 ? '#ff6600' : comboCount >= 5 ? theme.text3 : theme.ball,
            text: `${comboDisplay.value}x ${comboDisplay.label}`,
        };
    }

    function collectActiveBulletGlows(bullets, { bulletHeight }) {
        const glows = [];
        for (const bullet of bullets || []) {
            glows.push({
                x: bullet.x,
                y: bullet.y - bulletHeight / 2,
                radius: bulletHeight / 2 + 4,
                alpha: 0.24,
                color: '#ffe04d',
            });
        }
        return glows;
    }

    function resolvePaddleAura({ paddle, paddleY, paddleHeight, theme, effects }) {
        if (!paddle) return null;
        return {
            x: paddle.x,
            y: paddleY + paddleHeight / 2,
            width: paddle.w + 36,
            height: paddleHeight + 16,
            alpha: (effects?.widePaddle ?? 0) > 0 ? 0.34 : 0.24,
            color: (effects?.widePaddle ?? 0) > 0 ? theme.text3 : theme.paddle,
        };
    }

    function resolveShakeLayers({ x = 0, y = 0, useThreeGameplay = false }) {
        const worldScale = useThreeGameplay ? 0.3 : 0.38;
        const worldX = Number(clamp(x * worldScale, -6, 6).toFixed(2));
        const worldY = Number(clamp(y * worldScale, -5, 5).toFixed(2));

        return {
            worldX,
            worldY,
            gameplayX: worldX,
            gameplayY: worldY,
            backgroundX: Number((worldX * 0.6).toFixed(2)),
            backgroundY: Number((worldY * 0.6).toFixed(2)),
            overlayX: Number((worldX * 1.1).toFixed(2)),
            overlayY: Number((worldY * 1.1).toFixed(2)),
        };
    }

    function collectActiveBrickBodies(bricks) {
        const bodies = [];
        for (const brick of bricks || []) {
            if (!brick.alive) continue;
            bodies.push({
                x: brick.x,
                y: brick.y,
                width: brick.w,
                height: brick.h,
                row: brick.row,
                hp: brick.hp,
                maxHp: brick.maxHp,
                lightAlpha: 0.1 + Math.min(brick.maxHp, 4) * 0.02,
                lightScale: 1.3 + Math.min(brick.maxHp, 4) * 0.06,
            });
        }
        return bodies;
    }

    function collectActiveBallBodies(balls, { ballRadius, megaScale, themeColors, effects }) {
        const isMega = (effects?.megaBall ?? 0) > 0;
        const isFire = !isMega && (effects?.fireBall ?? 0) > 0;
        const radius = isMega ? ballRadius * megaScale : ballRadius;
        const color = isMega ? themeColors.megaBall : isFire ? themeColors.fireBall : themeColors.ball;
        const glowAlpha = 0;
        const coreScale = isMega ? 1.45 : 2.25;
        const coreAlpha = isMega ? 0.68 : 0.96;

        return (balls || []).map(ball => ({
            x: ball.x,
            y: ball.y,
            radius,
            color,
            glowAlpha,
            coreScale,
            coreAlpha,
        }));
    }

    function resolveThreeEffectBridge({ rendererReady, theme, effects, balls, particles, impactBursts }) {
        return {
            useThreeEffects: Boolean(rendererReady),
            particleStyle: theme?.particleStyle ?? 'spark',
            trailStyle: theme?.trailStyle ?? 'plasma',
            effectFlags: {
                fireBall: (effects?.fireBall ?? 0) > 0,
                megaBall: (effects?.megaBall ?? 0) > 0,
            },
            themeColors: {
                ballGlow: theme?.ballGlow ?? '#ffffff',
                fireBall: theme?.fireBall ?? '#ff6600',
                megaBall: theme?.megaBall ?? '#ffd700',
            },
            balls: rendererReady ? balls : [],
            particles: rendererReady ? particles : [],
            impactBursts: rendererReady ? impactBursts : [],
        };
    }

    function resolveThreeGameplayBridge({ rendererReady, brickBodies, ballBodies }) {
        return {
            useThreeGameplay: Boolean(rendererReady),
            brickBodies: rendererReady ? brickBodies : [],
            ballBodies: rendererReady ? ballBodies : [],
        };
    }

    function resolveThreeOverlayBridge({
        rendererReady,
        bricks,
        items,
        bullets,
        paddle,
        flashAlpha,
        brickStyle,
        brickFlashFrames,
        comboDisplay,
        comboCount,
        theme,
        width,
        height,
        paddleY,
        paddleHeight,
        bulletHeight,
        effects,
    }) {
        return {
            useThreeOverlay: Boolean(rendererReady),
            overlayFlashAlpha: rendererReady ? flashAlpha : 0,
            brickFlashes: rendererReady
                ? collectActiveBrickFlashes(bricks, { brickStyle, brickFlashFrames })
                : [],
            itemGlows: rendererReady ? collectActiveItemGlows(items) : [],
            comboPulse: rendererReady ? resolveComboPulse({ comboDisplay, comboCount, theme, width, height }) : null,
            bulletGlows: rendererReady ? collectActiveBulletGlows(bullets, { bulletHeight }) : [],
            paddleAura: rendererReady ? resolvePaddleAura({ paddle, paddleY, paddleHeight, theme, effects }) : null,
        };
    }

    function saveRankingStore(storage, key, ranking) {
        if (!storage || typeof storage.setItem !== 'function') {
            return { ok: false, error: 'unavailable' };
        }

        try {
            storage.setItem(key, JSON.stringify(ranking));
            return { ok: true, error: null };
        } catch {
            return { ok: false, error: 'unavailable' };
        }
    }

    return {
        createSeededRandom, generateEndlessRows, getCleanupAmmo, ballRectCollision, reflectBall,
        advanceFixedStepClock,
        advanceImpactBursts,
        advanceImpactSlices,
        collectActiveBulletGlows,
        collectActiveBallBodies,
        collectActiveBrickFlashes,
        collectActiveItemGlows,
        collectActiveBrickBodies,
        countLevelBricks,
        createBrickImpactBurst,
        createImpactSlice,
        densifyStageRows,
        getBrickLayoutMetrics,
        isBrickDepthMeshEnabled,
        getRankingLayout,
        getStageBulletCapacity,
        getComboLabel,
        getBrickRowRange,
        getBrickScore,
        getThemeHitProfile,
        loadRankingStore,
        pickMultiBallSource,
        resolveComboPulse,
        resolvePaddleAura,
        resolveShakeLayers,
        resolveThreeEffectBridge,
        resolveThreeGameplayBridge,
        resolveThreeOverlayBridge,
        resolveFrameOutcome,
        saveRankingStore,
        trimRankingEntries,
    };
});

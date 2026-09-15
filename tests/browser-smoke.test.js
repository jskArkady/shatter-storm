const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { launchBrowser, collectPageErrors } = require('./helpers/browser');

test('original index.html boots the layered canvas application in a real browser', { timeout: 60000 }, async (t) => {
    const browser = await launchBrowser(t);
    if (!browser) return;
    const page = await browser.newPage();
    collectPageErrors(page, t);
    await page.goto(pathToFileURL(resolve(__dirname, '..', 'index.html')).href);
    await page.waitForFunction(() => document.body.classList.contains('is-ui-cursor'));
    assert.deepEqual(await page.locator('#game').evaluate(canvas => [canvas.width, canvas.height]), [1600, 1200]);
    assert.equal(await page.locator('.game-shell canvas').count(), 4);
    assert.equal(await page.locator('#name-entry').isVisible(), false);
    // Exercise the unmodified requestAnimationFrame loop and the real input handler.
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.body.classList.contains('is-ui-cursor'));
});

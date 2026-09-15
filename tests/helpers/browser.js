const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { accessSync, constants } = require('node:fs');
const { delimiter, isAbsolute, join } = require('node:path');
const { chromium } = require('playwright-core');

function findBrowser() {
    const candidates = [
        process.env.CHROME_BIN,
        'google-chrome',
        'google-chrome-stable',
        'chromium',
        'chromium-browser',
        chromium.executablePath(),
    ].filter(Boolean);
    for (const candidate of candidates) {
        const paths = isAbsolute(candidate) ? [candidate]
            : (process.env.PATH || '').split(delimiter).map(directory => join(directory, candidate));
        for (const executablePath of paths) {
            try { accessSync(executablePath, constants.X_OK); } catch { continue; }
            const probe = spawnSync(executablePath, ['--version'], { encoding: 'utf8', timeout: 5000 });
            if (probe.status === 0) return executablePath;
        }
    }
    return null;
}

async function launchBrowser(t, args = []) {
    const executablePath = findBrowser();
    let browser;
    try {
        browser = await chromium.launch({
            ...(executablePath ? { executablePath } : {}),
            headless: true,
            args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', ...args],
        });
    } catch (error) {
        if (!executablePath && /Executable doesn't exist/.test(error.message)) {
            if (process.env.REQUIRE_BROWSER === '1') assert.fail('Chrome or Chromium is required but was not found');
            t.skip('Chrome or Chromium is not installed');
            return null;
        }
        throw error;
    }
    t.after(() => browser.close());
    return browser;
}

function collectPageErrors(page, t) {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], 'The application must not raise uncaught JavaScript errors'));
}

module.exports = { launchBrowser, collectPageErrors };

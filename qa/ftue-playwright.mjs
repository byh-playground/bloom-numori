/* Real first-time flow: a match is learned by three user actions, never Next.
 * Run against static source: node qa/ftue-playwright.mjs http://127.0.0.1:8765/ */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pickGesture } from './unit-picker-gesture.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const captures = process.env.NUMORI_FTUE_CAPTURES ?? 'qa-out/ftue';
await mkdir(captures, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const cases = [
    { name: 'pc', viewport: { width: 1440, height: 900 } },
    { name: 'mobile-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'mobile-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];

async function startAI(page) {
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
}

async function test(view) {
    const context = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(new URL('?debug=1&seed=193&ftue=1', origin).href, {
        waitUntil: 'domcontentloaded',
    });
    await startAI(page);
    const banner = page.locator('#guide');
    assert.equal(await banner.isVisible(), true, view.name + ': first AI match must guide once');
    assert.equal(await banner.getAttribute('data-step'), 'start');
    assert.match(await banner.innerText(), /목표/);
    assert.equal((await page.locator('.ne-goal').textContent()).trim(), '32');
    assert.equal(
        await page.locator('[data-act="guideNext"]').count(),
        0,
        'Next cannot skip interaction',
    );

    const guideBox = await banner.boundingBox();
    const deskBox = await page.locator('#editor').boundingBox();
    assert.ok(guideBox && deskBox);
    assert.ok(
        guideBox.y + guideBox.height <= deskBox.y + 1 ||
            deskBox.y + deskBox.height <= guideBox.y + 1 ||
            guideBox.x + guideBox.width <= deskBox.x + 1 ||
            deskBox.x + deskBox.width <= guideBox.x + 1,
        view.name + ': onboarding covers keypad',
    );
    const firstKey = await page.locator('.ne-key.is-ftue-suggested').count();
    assert.equal(firstKey, 1, view.name + ': suggested starting digit must be visible');

    await page.screenshot({ path: captures + '/' + view.name + '-start.png' });
    await pickGesture(page, '#gameScreen [data-action="produce"]', 'spear');
    assert.equal(await banner.getAttribute('data-step'), 'start');
    await page.locator('#gameScreen [data-number="8"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'solve');
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue-need'), 'operator');
    await page.locator('#gameScreen [data-op="mul"]').click();
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue-need'), 'number');
    await page.locator('#gameScreen [data-number="3"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'solve', 'wrong formula must not advance');
    assert.equal(await page.locator('[data-action="produce"]').getAttribute('data-mode'), 'select');
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 0);

    // Last-digit replacement corrects a near miss without entering the formula bank.
    await page.locator('#gameScreen [data-number="4"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'launch');
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue'), 'launch');
    assert.equal(await page.locator('#gameScreen [data-action="produce"]').isEnabled(), true);
    assert.equal(await page.locator('.ne-bank').count(), 0);
    await page.screenshot({ path: captures + '/' + view.name + '-ready.png' });

    assert.match(await banner.innerText(), /전선/);
    await page.locator('#gameScreen [data-action="produce"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'success');
    assert.match(await banner.innerText(), /적 본진/);
    const produced = await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced);
    assert.equal(produced, 24, 'first production must use authoritative equation reward');
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.spear),
        24,
    );
    const seen = await page.evaluate(() => localStorage.getItem('numori.first-deployment.v3'));
    assert.equal(seen, 'done', 'successful launch should persist onboarding completion');
    await page.screenshot({ path: captures + '/' + view.name + '-success.png' });

    // The celebration disappears automatically; gameplay never waits for a click.
    await banner.waitFor({ state: 'hidden', timeout: 8000 });
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue'), null);
    assert.ok(await page.locator('#gameScreen [data-number="8"]').isEnabled());
    assert.deepEqual(errors, [], view.name + ': browser errors');
    console.log(
        'FTUE_PASS ' +
            JSON.stringify({
                view: view.name,
                produced,
                wrongAnswerBlocked: true,
                saved: true,
                firstKey,
                guideOverlapsDesk: false,
            }),
    );
    await context.close();
}

async function skipAndReplay() {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(new URL('?debug=1&seed=193&ftue=1', origin).href, {
        waitUntil: 'domcontentloaded',
    });
    await startAI(page);
    assert.equal(await page.locator('#guide').isVisible(), true);
    await page.locator('#guide [data-act="guideEnd"]').click();
    assert.equal(await page.locator('#guide').isVisible(), false);
    assert.equal(
        await page.evaluate(() => localStorage.getItem('numori.first-deployment.v3')),
        'done',
    );

    // The first-time banner stays absent on a normal second AI match.
    await page.goto(new URL('?seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    await startAI(page);
    assert.equal(await page.locator('#guide').isVisible(), false);

    // The deliberate tutorial button still replays the same learn-by-doing steps.
    await page.locator('#gameScreen [data-act="menu"]').click();
    await page.locator('#modal [data-act="leave"]').click();
    await page.locator('#titleScreen [data-act="tutorial"]').click();
    await page.locator('#guide:not([hidden])').waitFor({ timeout: 30000 });
    assert.equal(await page.locator('#guide').getAttribute('data-step'), 'start');
    await page.locator('#guide [data-act="guideEnd"]').click();
    assert.equal(await page.locator('#guide').isVisible(), false);
    console.log(
        'FTUE_PASS ' +
            JSON.stringify({
                view: 'persistence',
                skip: true,
                returningPlayer: true,
                replay: true,
            }),
    );
    await context.close();
}

try {
    for (const view of cases) await test(view);
    await skipAndReplay();
} finally {
    await browser.close();
}

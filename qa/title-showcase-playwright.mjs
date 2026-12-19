/* Reusable title-screen onboarding regression. Serve the original source root:
   python3 -m http.server 8765 --bind 127.0.0.1
   node qa/title-showcase-playwright.mjs http://127.0.0.1:8765/ */
import { chooseAiStage, openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const screenshots = process.env.NUMORI_TITLE_CAPTURES ?? 'qa-out/title-showcase';
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const cases = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'portrait-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'portrait-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'portrait-360-small',
        viewport: { width: 360, height: 640 },
        isMobile: true,
        hasTouch: true,
    },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];

async function review(testCase) {
    const context = await browser.newContext({
        ...testCase,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') console.log('TITLE_BROWSER_ERROR ' + message.text());
    });
    await page.goto(new URL('?debug=1&seed=193', url).href, { waitUntil: 'domcontentloaded' });
    await page.locator('#titleShowcaseCard').waitFor();
    assert.match(await page.locator('.title-lockup p').textContent(), /본진/);
    assert.equal(await page.locator('[data-act="gameStart"]').isVisible(), true);
    assert.equal(await page.locator('[data-act="chooseAi"]').isVisible(), false);
    assert.equal(await page.locator('[data-act="tutorial"]').isVisible(), true);
    assert.match(await page.locator('#titleShowcaseCard').textContent(), /목표 10/);
    await page.waitForFunction(() => globalThis.Numori.titleShowcase.backend !== null, null, {
        timeout: 20000,
    });
    const initial = await page.evaluate(() => globalThis.Numori.titleShowcase);
    assert.equal(initial.active, true);
    assert.ok(initial.units >= 30, 'intro must display live simulated soldiers');
    await page.screenshot({ path: screenshots + '/' + testCase.name + '-title.png' });

    const card = await page.locator('#titleShowcaseCard').boundingBox();
    const play = await page.locator('.title-play').boundingBox();
    const brand = await page.locator('.title-lockup').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(card && play && brand && viewport, 'main menu missing');
    assert.ok(
        card.x >= -1 && card.y >= -1 && card.x + card.width <= viewport.width + 1,
        testCase.name + ': instruction card clipped horizontally',
    );
    assert.ok(
        card.y + card.height <= viewport.height + 1,
        testCase.name + ': instruction card clipped vertically',
    );
    const intersects = (a, b) =>
        Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
        Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    assert.equal(intersects(card, play), 0, testCase.name + ': intro blocks start buttons');
    assert.equal(intersects(card, brand), 0, testCase.name + ': intro blocks title');
    if (testCase.name.startsWith('portrait')) {
        const gap = play.y - (card.y + card.height);
        assert.ok(
            gap >= 4 && gap <= 16,
            testCase.name + ': demo must sit directly above start buttons, gap=' + gap,
        );
        assert.ok(
            card.y >= brand.y + brand.height + 24,
            testCase.name + ': demo should leave the center of the battle uncovered',
        );
        const demoToggle = page.locator('.title-demo-toggle');
        assert.ok(await demoToggle.isVisible(), 'demo controls should remain available');
    }
    await page.locator('.up-mini[data-mode="select"]:not([hidden])').waitFor({ timeout: 20000 });
    assert.equal(await page.locator('.up-mini [data-unit-choice]').count(), 5);
    assert.equal(await page.locator('.title-demo-bench .ne-key').count(), 13);
    assert.equal(await page.locator('.title-demo-tools .title-demo-tool svg').count(), 5);
    assert.equal(await page.locator('.title-demo-bench button').count(), 0);
    assert.equal(await page.locator('.title-demo-queue').isVisible(), false);
    await page.screenshot({ path: screenshots + '/' + testCase.name + '-picker.png' });
    await page.locator('.title-demo-lanes:not([hidden])').waitFor({ timeout: 20000 });
    assert.equal(await page.locator('.title-demo-lanes [data-flick]:visible').count(), 4);
    assert.equal(
        await page.locator('.title-demo-lanes [data-flick="hold"]').getAttribute('data-ready'),
        'true',
    );
    assert.equal(
        await page.locator('.title-demo-lanes [data-flick="bridge"]').getAttribute('class'),
        'selected',
    );
    assert.equal(await page.locator('.up-mini:not([hidden])').count(), 0);
    await page.screenshot({ path: screenshots + '/' + testCase.name + '-lanes.png' });
    await page.waitForFunction(
        () =>
            globalThis.Numori.titleShowcase.chapter === 1 &&
            globalThis.Numori.titleShowcase.produced === 24,
        null,
        { timeout: 20000 },
    );
    const deployed = await page.evaluate(() => globalThis.Numori.titleShowcase);
    assert.equal(deployed.wave, 24, 'match math bonus: 8 × 3 = 24');
    assert.equal(deployed.produced, 24, 'exact formula must use real economy production');
    assert.match(await page.locator('.title-demo-status').textContent(), /5 \+ 5 = 10/);
    await page.screenshot({ path: screenshots + '/' + testCase.name + '-wave.png' });
    await page.locator('.title-demo-toggle').click();
    assert.equal((await page.evaluate(() => globalThis.Numori.titleShowcase)).playing, false);
    await page.locator('.title-demo-toggle').click();
    if (['desktop', 'portrait-320'].includes(testCase.name)) {
        await page.waitForFunction(
            () =>
                globalThis.Numori.titleShowcase.chapter === 3 &&
                globalThis.document
                    .querySelector('.title-demo-lanes [data-flick="hold"]')
                    ?.classList.contains('selected'),
            null,
            { timeout: 25000 },
        );
        assert.equal(await page.locator('.title-demo-queue').isVisible(), false);
        assert.equal(await page.locator('.title-demo-pointer').isVisible(), true);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-combo-snap.png' });
        await page.waitForFunction(
            () =>
                globalThis.Numori.titleShowcase.chapter === 3 &&
                globalThis.Numori.titleShowcase.held === 1,
            null,
            { timeout: 25000 },
        );
        const prepared = await page.evaluate(() => globalThis.Numori.titleShowcase);
        assert.equal(prepared.equalsSpent, 0);
        assert.equal(prepared.produced, 0);
        assert.equal(await page.locator('.title-demo-queue').isVisible(), true);
        assert.match(await page.locator('.title-demo-queue').innerText(), /단독 출격/);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-combo-hold.png' });
        await page.waitForFunction(
            () =>
                globalThis.Numori.titleShowcase.chapter === 3 &&
                globalThis.document
                    .querySelector('.title-demo-lanes [data-flick="hold"]')
                    ?.getAttribute('data-ready') === 'false' &&
                !globalThis.document.querySelector('.title-demo-lanes')?.hidden,
            null,
            { timeout: 15000 },
        );
        assert.match(await page.locator('.title-demo-dispatch').textContent(), /조합 출격/);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-combo-launch.png' });
        await page.waitForFunction(
            () => globalThis.Numori.titleShowcase.combinationDeployed > 0,
            null,
            { timeout: 15000 },
        );
        const combined = await page.evaluate(() => globalThis.Numori.titleShowcase);
        assert.equal(combined.held, 0);
        assert.equal(combined.equalsSpent, 1);
        assert.equal(combined.produced, combined.combinationDeployed);
        assert.ok(combined.combinationDeployed >= 2 && combined.combinationDeployed <= 6);
        assert.match(await page.locator('.title-demo-title').textContent(), /특수 병력 출격/);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-combo-result.png' });
        console.log('TITLE_COMBINATION_PASS ' + JSON.stringify(combined));
        await page.waitForFunction(
            () =>
                globalThis.Numori.titleShowcase.chapter === 4 &&
                globalThis.Numori.titleShowcase.held === 1,
            null,
            { timeout: 15000 },
        );
        assert.equal(await page.locator('.title-demo-queue').isVisible(), true);
        assert.equal(await page.locator('.title-demo-expression').textContent(), '□');
        assert.equal(await page.locator('.title-demo-queue.demo-active').count(), 1);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-solo-slot.png' });
        await page.waitForFunction(
            () =>
                globalThis.Numori.titleShowcase.chapter === 4 &&
                globalThis.Numori.titleShowcase.soloReleased > 0,
        );
        const solo = await page.evaluate(() => globalThis.Numori.titleShowcase);
        assert.equal(solo.held, 0);
        assert.equal(solo.equalsSpent, 1);
        assert.equal(solo.soloReleased, 15);
        assert.equal(solo.produced, 15);
        assert.equal(await page.locator('.title-demo-queue').isVisible(), false);
        await page.screenshot({ path: screenshots + '/' + testCase.name + '-solo-released.png' });
        console.log('TITLE_SOLO_PASS ' + JSON.stringify(solo));
    }
    if (testCase.name === 'desktop') {
        await page
            .locator('.up-mini[data-mode="research"]:not([hidden])')
            .waitFor({ timeout: 25000 });
        await page.waitForFunction(
            () => globalThis.Numori.titleShowcase.researchLevel === 1,
            null,
            { timeout: 20000 },
        );
        await page.screenshot({ path: screenshots + '/desktop-research.png' });
    }

    // Real match must immediately release the title simulation and its WebGL surface.
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await chooseAiStage(page);
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
    assert.equal((await page.evaluate(() => globalThis.Numori.titleShowcase)).active, false);
    assert.equal(await page.locator('#titleShowcaseWorld canvas').count(), 0);
    assert.deepEqual(errors, [], testCase.name + ': JavaScript errors');
    console.log(
        'TITLE_SHOWCASE_PASS ' +
            JSON.stringify({
                view: testCase.name,
                backend: initial.backend,
                initialSoldiers: initial.units,
                wave: deployed.wave,
                buttonOverlap: 0,
                stoppedOnMatch: true,
            }),
    );
    await context.close();
}

try {
    for (const testCase of cases) await review(testCase);
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(new URL('?debug=1', url).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.Numori.titleShowcase.backend !== null, null, {
        timeout: 20000,
    });
    assert.equal((await page.evaluate(() => globalThis.Numori.titleShowcase)).playing, false);
    await page.locator('.title-demo-toggle').click();
    assert.equal((await page.evaluate(() => globalThis.Numori.titleShowcase)).playing, true);
    console.log(
        'TITLE_SHOWCASE_PASS ' + JSON.stringify({ view: 'reduced-motion', playerControl: true }),
    );
    await context.close();
} finally {
    await browser.close();
}

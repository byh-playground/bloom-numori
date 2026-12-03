/* Menu acceptance: consistent title alignment, primary actions and optional disclosure. */
import assert from 'node:assert/strict';
import { openTitleModes } from './title-mode.mjs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const baseline = process.env.NUMORI_MENU_BASELINE;
const capture = process.env.NUMORI_MENU_CAPTURES ?? 'qa-out/menu';
await mkdir(capture, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const screens = [
    { width: 320, height: 700 },
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 780, height: 360 },
    { width: 1440, height: 900 },
];
const act = (page, name) => page.locator('#modal [data-act="' + name + '"]');
const group = (page, name) => page.locator('#modal [data-menu-section="' + name + '"]');
async function create(address, viewport) {
    const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
        hasTouch: viewport.width < 1000,
        isMobile: viewport.width < 1000,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('?debug=1&seed=193', address).href, { waitUntil: 'domcontentloaded' });
    await page.locator('#titleShowcaseCard').waitFor();
    return { page, context, errors };
}
async function alignment(page) {
    return page.locator('.title-play button:visible').evaluateAll((nodes) =>
        nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const range = globalThis.document.createRange();
            range.selectNodeContents(node);
            const text = range.getBoundingClientRect();
            return {
                name: node.dataset.act,
                centerDelta: Math.abs((box.left + box.right - text.left - text.right) / 2),
                height: box.height,
                width: box.width,
                inside:
                    box.left >= 0 &&
                    box.right <= globalThis.innerWidth + 1 &&
                    box.top >= 0 &&
                    box.bottom <= globalThis.innerHeight + 1,
            };
        }),
    );
}
async function shot(page, name) {
    if (/^(390x844|780x360)/.test(name)) {
        await page.screenshot({ type: 'jpeg', quality: 60, path: capture + '/' + name + '.jpg' });
    }
}
async function enterAi(page) {
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="chooseAi"]').click();
    await page.locator('#difficulty [data-level="normal"]').click();
    await page
        .locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]')
        .waitFor({ timeout: 30000 });
}
try {
    for (const viewport of screens) {
        const label = viewport.width + 'x' + viewport.height;
        let previous;
        if (baseline) {
            const old = await create(baseline, viewport);
            previous = await alignment(old.page);
            await shot(old.page, label + '-title-before');
            if (viewport.width === 390 || viewport.width === 780) {
                await enterAi(old.page);
                await old.page.locator('#gameScreen [data-act="menu"]').click();
                await shot(old.page, label + '-menu-before');
            }
            assert.deepEqual(old.errors, []);
            await old.context.close();
        }
        const { page, context, errors } = await create(url, viewport);
        const home = await alignment(page);
        assert.deepEqual(
            home.map((row) => row.name),
            ['gameStart', 'tutorial'],
        );
        assert.ok(home.every((row) => row.inside && row.centerDelta <= 2));
        await shot(page, label + '-title-after');
        for (const mode of ['chooseAi', 'multiplayer', 'campaign'])
            assert.equal(
                await page.locator('#titleScreen [data-act="' + mode + '"]').isVisible(),
                false,
            );
        await page.locator('#titleScreen [data-act="gameStart"]').click();
        const aligned = await alignment(page);
        assert.deepEqual(
            aligned.map((row) => row.name),
            ['chooseAi', 'multiplayer', 'campaign', 'backModes'],
        );
        assert.ok(
            aligned.every((row) => row.inside && row.centerDelta <= 2),
            JSON.stringify(aligned),
        );
        assert.ok(aligned.every((row) => row.height >= 37));
        await shot(page, label + '-modes-after');
        await page.locator('[data-act="backModes"]').click();
        assert.deepEqual(
            (await alignment(page)).map((row) => row.name),
            ['gameStart', 'tutorial'],
        );
        await openTitleModes(page);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('[data-act="gameStart"]').isVisible(), true);
        await openTitleModes(page);
        await page.locator('#titleScreen [data-act="multiplayer"]').click();
        assert.equal(await page.locator('#lobby').isVisible(), true);
        await page.locator('#lobby .lobby-close').click();
        assert.equal(await page.locator('#titleModeChoices').isVisible(), true);
        await page.locator('#titleScreen [data-act="chooseAi"]').click();
        const picker = page.locator('#difficulty');
        const perks = page.locator('#perkCollection');
        const selector = await picker.boundingBox();
        const extras = await perks.boundingBox();
        assert.ok(selector && extras && selector.y + selector.height <= extras.y + 1);
        assert.equal(await perks.getAttribute('open'), null);
        await shot(page, label + '-ai-after');
        await perks.locator('summary').click();
        assert.equal(await page.locator('#perkChoices').isVisible(), true);
        await page.locator('[data-act="closeAi"]').click();
        assert.equal(await page.locator('#titleModeChoices').isVisible(), true);
        await page.locator('#titleScreen [data-act="chooseAi"]').click();
        assert.equal(await perks.getAttribute('open'), null);
        await picker.locator('[data-level="normal"]').click();
        await page
            .locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]')
            .waitFor({ timeout: 30000 });
        await page.locator('#gameScreen [data-act="menu"]').click();
        assert.equal(await act(page, 'resumeMatch').isVisible(), true);
        assert.equal(await act(page, 'pause').isVisible(), true);
        assert.equal(await act(page, 'help').isVisible(), true);
        for (const name of ['audio', 'meter', 'restart', 'leave'])
            assert.equal(await act(page, name).isVisible(), false, name);
        const menu = page.locator('#modal');
        const rect = await menu.boundingBox();
        assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= viewport.height + 1);
        await shot(page, label + '-menu-after');
        await group(page, 'settings').locator('summary').click();
        assert.equal(await act(page, 'audio').isVisible(), true);
        assert.equal(await act(page, 'meter').isVisible(), true);
        await act(page, 'audio').click();
        assert.equal(await page.locator('#modal [data-setting="volume"]').isVisible(), true);
        await act(page, 'close').click();
        assert.equal(await menu.isVisible(), false);
        await page.locator('#gameScreen [data-act="menu"]').click();
        assert.equal(await group(page, 'settings').getAttribute('open'), null);
        await group(page, 'settings').locator('summary').click();
        await act(page, 'meter').click();
        assert.equal(await page.locator('#frameMeter').isVisible(), true);
        await page.locator('#gameScreen [data-act="menu"]').click();
        await act(page, 'resumeMatch').click();
        assert.equal(await menu.isVisible(), false);
        await page.locator('#gameScreen [data-act="menu"]').click();
        await act(page, 'pause').click();
        assert.match(await page.locator('#modalTitle').innerText(), /일시정지/);
        await act(page, 'pause').click();
        await page.locator('#gameScreen [data-act="menu"]').click();
        await group(page, 'match').locator('summary').click();
        assert.equal(await act(page, 'restart').isVisible(), true);
        assert.equal(await act(page, 'leave').isVisible(), true);
        await shot(page, label + '-menu-expanded');
        await act(page, 'leave').click();
        await page.locator('#titleScreen:not([hidden])').waitFor();
        assert.equal(await page.locator('[data-act="gameStart"]').isVisible(), true);
        assert.equal(await page.locator('#titleModeChoices').isVisible(), false);
        assert.deepEqual(errors, []);
        console.log('MENU_PASS', JSON.stringify({ label, previous, home, aligned }));
        await context.close();
    }
    const { page, context, errors } = await create(url, { width: 390, height: 844 });
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="campaign"]').click();
    assert.equal(await page.locator('#modal .learning-stage').count(), 21);
    await act(page, 'close').click();
    assert.equal(await page.locator('#titleModeChoices').isVisible(), true);
    await page.locator('#titleScreen [data-act="campaign"]').click();
    assert.equal(await page.locator('#modal .stage-age').count(), 21);
    await page.locator('#modal [data-stage="1"]').click();
    await page.locator('[data-coach="skip"]').click();
    await page.locator('#gameScreen .kids-editor').waitFor({ timeout: 30000 });
    await page.locator('#gameScreen [data-act="menu"]').click();
    assert.equal(await act(page, 'stages').isVisible(), false);
    await act(page, 'help').click();
    assert.match(await page.locator('#modalBody').innerText(), /그림부터 정답/);
    await act(page, 'close').click();
    await page.locator('#gameScreen [data-act="menu"]').click();
    await group(page, 'match').locator('summary').click();
    await act(page, 'stages').click();
    assert.equal(await page.locator('#modal .learning-stage').count(), 21);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('MENU_PASS campaign stage return and updated help');
} finally {
    await browser.close();
}

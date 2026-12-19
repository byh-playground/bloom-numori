/* Menu acceptance: consistent title alignment, primary actions and optional disclosure. */
import assert from 'node:assert/strict';
import { chooseAiStage, openTitleModes } from './title-mode.mjs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const baseline = process.env.NUMORI_MENU_BASELINE;
const capture = process.env.NUMORI_MENU_CAPTURES ?? 'qa-out/menu';
await mkdir(capture, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.NUMORI_QA_BROWSER,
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
async function create(address, viewport, { savedData, seed = 193 } = {}) {
    const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
        hasTouch: viewport.width < 1000,
        isMobile: viewport.width < 1000,
    });
    if (savedData) {
        await context.addInitScript((saved) => {
            for (const [key, entry] of Object.entries(saved)) {
                localStorage.setItem(key, JSON.stringify(entry));
            }
        }, savedData);
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL(`?debug=1&seed=${seed}&ftue=0`, address).href, {
        waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => globalThis.Numori?.titleShowcase);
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
    if (/-(ai|result)-/.test(name) || /^(390x844|780x360)/.test(name)) {
        await page.screenshot({ type: 'jpeg', quality: 60, path: capture + '/' + name + '.jpg' });
    }
}
async function openAi(page) {
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="chooseAi"]').click();
}
async function enterAi(page) {
    await chooseAiStage(page);
    await page.locator('#difficulty [data-level="normal"]').click();
    await page
        .locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]')
        .waitFor({ timeout: 30000 });
}

async function checkAiMenu(page, viewport) {
    const dialog = page.locator('#aiDifficultyDialog[open]');
    const bounds = await dialog.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0);
    assert.ok(bounds.x + bounds.width <= viewport.width + 1);
    assert.ok(bounds.y + bounds.height <= viewport.height + 1);
    const palette = await dialog.evaluate((node) => {
        const style = globalThis.getComputedStyle(node);
        return [style.backgroundColor, style.borderTopColor, style.color];
    });
    assert.deepEqual(palette, ['rgb(255, 248, 223)', 'rgb(66, 47, 36)', 'rgb(66, 47, 36)']);
    assert.equal(await dialog.locator('select').count(), 0);
    assert.doesNotMatch(await dialog.innerText(), /번 남음|누르면 시작|3번 선택/);
    assert.equal(await dialog.locator('[data-ai-stage]:visible').count(), 3);
    const multiplication = dialog.locator('[data-ai-stage="multiplication"]');
    assert.doesNotMatch(await multiplication.innerText(), /답 맞히기|식 만들기|6 × 7/);
    assert.equal(await dialog.locator('[data-ai-way]:visible').count(), 0);
    assert.equal(await dialog.locator('#difficulty').isVisible(), false);
    assert.equal(
        await dialog.locator('[aria-current="step"]').getAttribute('data-ai-step'),
        'stage',
    );
    await dialog.locator('[data-ai-stage="multiplication"]').click();
    assert.equal(await dialog.locator('[data-ai-way]:visible').count(), 2);
    assert.equal(await dialog.locator('[aria-current="step"]').getAttribute('data-ai-step'), 'way');
    assert.equal(await dialog.locator('#difficulty').isVisible(), false);
    await dialog.locator('[data-ai-way="answer"]:visible').click();
    assert.equal(await dialog.locator('#difficulty [data-level]:visible').count(), 3);
    assert.equal(
        await dialog.locator('[aria-current="step"]').getAttribute('data-ai-step'),
        'difficulty',
    );
    assert.equal(await dialog.evaluate((node) => node.scrollHeight <= node.clientHeight + 1), true);
    await dialog.locator('[data-ai-stage="free"]').click();
    assert.equal(await dialog.locator('[data-ai-way]:visible').count(), 2);
    assert.equal(await dialog.locator('[data-ai-step="way"]').isVisible(), true);
    assert.equal(await dialog.locator('#difficulty').isVisible(), false);
    await dialog.locator('[data-ai-way="expression"]:visible').click();
    assert.equal(await dialog.locator('#difficulty').isVisible(), true);
    await dialog.locator('[data-ai-stage="multiplication"]').click();
    assert.equal(await dialog.locator('#difficulty').isVisible(), false);
    assert.equal(await dialog.locator('#perkCollection, [data-perk]').count(), 0);
    assert.doesNotMatch(await dialog.innerText(), /퍽/);
}

async function checkAiResult(address) {
    const savedData = {
        'numori-perks-v1': { unlocked: ['even'], equipped: ['even'], wins: 1, misses: 2 },
        'numori-sound': { volume: 0.37, music: false, mute: true },
    };
    const { page, context, errors } = await create(
        address,
        { width: 390, height: 844 },
        {
            savedData,
            seed: 123,
        },
    );
    await openAi(page);
    await enterAi(page);
    assert.equal(await page.locator('#frontRoutes').count(), 0);
    assert.equal((await page.locator('.ne-goal').textContent())?.trim(), '32');
    await page.locator('.ne-key[data-number="4"]').tap();
    await page.locator('.ne-key[data-number="8"]').tap();
    assert.equal(await page.evaluate(() => globalThis.Numori.routeCue), null);
    assert.equal((await page.locator('.ne-dispatch-count').textContent())?.trim(), '24마리');
    await page.locator('.ne-produce').tap();
    await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.produced === 24);

    // The worker owns the battle; end it through the shared match command.
    await page.evaluate(() => globalThis.Numori.match.surrender());
    const result = page.locator('#modal[open] .result-stats');
    await result.waitFor({ timeout: 12000 });
    assert.match(await page.locator('#modalTitle').innerText(), /패배/);
    assert.equal(await result.locator('dt:text-is("총 출격 병력") + dd').innerText(), '24');
    assert.equal(await act(page, 'restart').isVisible(), true);
    assert.equal(await act(page, 'leave').isVisible(), true);
    assert.doesNotMatch(await page.locator('#modalBody').innerText(), /퍽/);
    const persisted = await page.evaluate((keys) => {
        return Object.fromEntries(keys.map((key) => [key, JSON.parse(localStorage.getItem(key))]));
    }, Object.keys(savedData));
    assert.deepEqual(persisted, savedData);
    assert.deepEqual(errors, []);
    await shot(page, '390x844-result-after');
    await context.close();
    console.log('MENU_PASS standard AI result after surrender and legacy saved preferences');
}

try {
    for (const viewport of screens) {
        const label = viewport.width + 'x' + viewport.height;
        let previous;
        if (baseline) {
            const old = await create(baseline, viewport);
            previous = await alignment(old.page);
            await shot(old.page, label + '-title-before');
            await openAi(old.page);
            await shot(old.page, label + '-ai-before');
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
        await checkAiMenu(page, viewport);
        await shot(page, label + '-ai-after');
        await page.locator('[data-act="closeAi"]').click();
        assert.equal(await page.locator('#titleModeChoices').isVisible(), true);
        await page.locator('#titleScreen [data-act="chooseAi"]').click();
        await enterAi(page);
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
    await checkAiResult(url);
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

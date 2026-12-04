/* Stable game UX acceptance: contextual action hierarchy, reward feedback, keyboard
 * focus, touch targets, and reduced motion. Does not change battle/AST state. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:8765/';
const captures = process.env.NUMORI_UI_CAPTURES ?? 'qa-out/ui-polish';
await mkdir(captures, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const views = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'mobile-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'mobile-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];
async function enter(page) {
    await page.goto(new URL('?debug=1&ftue=0&seed=193', base).href, {
        waitUntil: 'domcontentloaded',
    });
    await page.evaluate(() => {
        globalThis.__readyAudio = 0;
        const original = globalThis.NumoriAudio.play;
        globalThis.NumoriAudio.play = function (cue, ...args) {
            if (cue === 'ready') globalThis.__readyAudio++;
            return original.call(this, cue, ...args);
        };
    });
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
}
const number = (page, n) => page.locator('.ne-key[data-number="' + n + '"]');
const op = (page, id) => page.locator('.ne-key[data-op="' + id + '"]');
const state = (page) => page.locator('.ne-score').getAttribute('data-state');
const status = (page) => page.locator('.ne-delta').textContent();

async function review(view) {
    const ctx = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await enter(page);
    const startY = (await number(page, 8).boundingBox()).y;
    const startScore = await page.locator('.ne-score').boundingBox();
    assert.equal(await state(page), 'empty');
    assert.equal(await page.locator('.ne-foot').isVisible(), false);
    for (const name of ['new', 'undo', 'clear', 'research']) {
        const control = page.locator('#editor [data-action="' + name + '"]');
        assert.equal(await control.locator('svg').count(), 1);
        assert.ok(await control.getAttribute('aria-label'));
    }
    assert.equal(await page.locator('.ne-hint svg').count(), 1);
    assert.equal(await page.locator('.ne-hold').count(), 0);
    assert.equal(await page.locator('.ne-hold-actions').isVisible(), false);
    assert.equal(await page.locator('.ne-key[data-number="8"] small').textContent(), '2');
    const toolbar = await page.locator('.ne-toolbar').boundingBox();
    const desk = await page.locator('.desk').boundingBox();
    assert.ok(toolbar.x >= desk.x && toolbar.x + toolbar.width <= desk.x + desk.width + 1);
    assert.equal(await page.locator('.ne-expression').textContent(), '□');
    assert.equal(await page.locator('.ne-goal').textContent(), '32');
    assert.equal(await page.locator('.ne-actual').isVisible(), false);
    assert.equal((await status(page)).trim(), '');
    assert.match(await page.locator('.ne-rule').textContent(), /정답.*3배.*±1.*2배.*±2.*기본/);
    assert.equal(await page.locator('.ne-delta').getAttribute('aria-live'), 'polite');
    assert.equal(await number(page, 8).getAttribute('aria-keyshortcuts'), '8');
    assert.match(
        await page.locator('[data-action="undo"]').getAttribute('aria-keyshortcuts'),
        /Control\+Z/,
    );
    await page.screenshot({ path: captures + '/' + view.name + '-initial.png' });

    await number(page, 8).click();
    assert.equal(await state(page), 'off');
    assert.equal(await page.locator('.ne-actual').isVisible(), true);
    assert.equal(await page.locator('.ne-result').textContent(), '8');
    assert.equal(await page.locator('.ne-not-equal').textContent(), '≠');
    assert.match(await status(page), /↑.*더하면 출격 가능/);
    assert.equal(await page.locator('.ne-rule').isVisible(), false);
    await op(page, 'mul').click();
    assert.equal(await state(page), 'editing');
    assert.equal(await page.locator('.ne-actual').isVisible(), false);
    assert.match(await status(page), /□.*숫자 입력/);
    await number(page, 3).click();
    assert.equal(await state(page), 'off');
    assert.equal(await page.locator('[data-action="produce"]').getAttribute('data-mode'), 'select');
    assert.equal(await page.locator('[data-action="produce"]').isEnabled(), true);
    await number(page, 4).click();
    assert.equal(await state(page), 'exact');
    assert.equal(await page.locator('.ne-actual').isVisible(), false);
    assert.equal(await page.locator('.ne-correct-mark').isVisible(), true);
    assert.equal(await page.locator('.ne-goal').textContent(), '32');
    assert.match(await status(page), /✓.*정답.*출격 가능/);
    assert.equal((await page.locator('.ne-dispatch-count').textContent()).trim(), '24마리');
    assert.equal(await page.evaluate(() => globalThis.__readyAudio), 1);
    const activeBackground = await page
        .locator('.ne-produce')
        .evaluate((node) => globalThis.getComputedStyle(node).backgroundColor);
    const channels =
        activeBackground
            .match(/[0-9.]+/g)
            ?.slice(0, 3)
            .map(Number) ?? [];
    assert.equal(channels.length, 3, view.name + ': expected RGB active launch color');
    assert.ok(
        Math.max(...channels) < 175,
        view.name + ': ready text must not sit on a pale transitioning button: ' + activeBackground,
    );
    assert.equal(await page.locator('.ne-prep-hint').isVisible(), true);
    assert.match(await page.locator('.ne-prep-hint').textContent(), /↑조합/);

    const normalAnimation = await page
        .locator('.ne-dispatch-count')
        .evaluate((node) => globalThis.getComputedStyle(node).animationName);
    assert.equal(normalAnimation, 'ne-reward-punch');
    await page.evaluate(() => {
        for (let i = 0; i < 5; i++) globalThis.Numori.editor.refresh();
    });
    assert.equal(
        await page.evaluate(() => globalThis.__readyAudio),
        1,
        'refresh must not repeat the ready tone',
    );
    if (view.name === 'landscape-780') {
        assert.equal(
            await page.locator('.ne-combo').isVisible(),
            true,
            'compact landscape must keep the combo in its separate feedback slot',
        );
        assert.equal(await page.locator('.ne-unit-reason').isVisible(), false);
    }
    await page.screenshot({ path: captures + '/' + view.name + '-ready.png' });

    // Matching target is not a permanent state: a changed number goes back to mismatch.
    await number(page, 3).click();
    assert.equal(await state(page), 'off');
    await number(page, 4).click();
    assert.equal(await state(page), 'exact');
    assert.equal(await page.evaluate(() => globalThis.__readyAudio), 2);

    // Critical thumb actions remain fixed, including after extra editor content.
    const finalScore = await page.locator('.ne-score').boundingBox();
    const finalY = (await number(page, 8).boundingBox()).y;
    assert.ok(Math.abs(finalY - startY) <= 2, view.name + ': keypad moved during arithmetic');
    assert.ok(
        Math.abs(finalScore.height - startScore.height) <= 1,
        view.name + ': status changed score height',
    );
    if (view.isMobile) {
        for (const locator of [
            number(page, 8),
            op(page, 'mul'),
            page.locator('.ne-produce'),
            page.locator('[data-action="new"]'),
            page.locator('[data-action="undo"]'),
            page.locator('[data-action="clear"]'),
            page.locator('.ne-hint'),
        ]) {
            const rect = await locator.boundingBox();
            assert.ok(rect && rect.height >= 43, view.name + ': small touch target');
        }
    }
    // Enter on a focused hint opens hint, it must not be hijacked into deploying.
    await page.locator('.ne-hint').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#targetHint').isVisible(), true);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 0);
    await page.locator('#targetHint [data-act="hintClose"]').click();

    await page.locator('.ne-produce').click();
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 24);
    assert.equal(await page.locator('.ne-score').getAttribute('data-state'), 'empty');
    assert.equal(await page.locator('.ne-foot').isVisible(), false);
    if (view.isMobile) {
        const world = await page.locator('#world').boundingBox();
        await page.locator('[data-act="fieldFocus"]').click();
        assert.equal(await page.locator('.desk').isVisible(), false);
        assert.equal(
            await page.locator('[data-act="fieldFocus"]').getAttribute('aria-expanded'),
            'true',
        );
        const expanded = await page.locator('#world').boundingBox();
        assert.ok(expanded.width * expanded.height > world.width * world.height);
        await page.locator('[data-act="fieldFocus"]').click();
        assert.equal(await page.locator('.desk').isVisible(), true);
        assert.equal(
            await page.locator('[data-act="fieldFocus"]').getAttribute('aria-expanded'),
            'false',
        );
    }
    assert.deepEqual(errors, [], view.name + ': browser errors');
    console.log(
        'UI_POLISH_PASS ' +
            JSON.stringify({
                view: view.name,
                readyCueTransitions: 2,
                produced: 24,
                keypadDelta: finalY - startY,
                hintFocusEnter: true,
            }),
    );
    await ctx.close();
}
async function reducedMotion() {
    const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    await enter(page);
    await number(page, 8).click();
    await op(page, 'mul').click();
    await number(page, 4).click();
    assert.equal(await state(page), 'exact');
    assert.equal(
        await page
            .locator('.ne-dispatch-count')
            .evaluate((node) => globalThis.getComputedStyle(node).animationName),
        'none',
    );
    assert.equal(
        await number(page, 8).evaluate(
            (node) => globalThis.getComputedStyle(node).transitionDuration,
        ),
        '0s',
    );
    console.log('UI_POLISH_PASS ' + JSON.stringify({ view: 'reduced-motion', noAnimation: true }));
    await ctx.close();
}
try {
    for (const view of views) await review(view);
    await reducedMotion();
} finally {
    await browser.close();
}

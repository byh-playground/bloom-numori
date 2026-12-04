/* Repeatable browser review for Numori's main math/hold/tactical actions.
   Start a local server first; e.g. python3 -m http.server 8765 --bind 127.0.0.1
   Run: node qa/tactical-ux-playwright.mjs http://127.0.0.1:8765/ */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pickGesture, prepareGesture, pressGesture } from './unit-picker-gesture.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const screenshots = process.env.NUMORI_UX_CAPTURES ?? 'qa-out/tactical-ux';
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const results = [];

async function start(page) {
    await page.goto(new URL('?debug=1&seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
    assert.equal((await page.locator('.ne-goal').textContent())?.trim(), '32');
}

async function equation(page, a, op, b) {
    await page.locator('.ne-key[data-number="' + a + '"]').click();
    await page.locator('.ne-key[data-op="' + op + '"]').click();
    await page.locator('.ne-key[data-number="' + b + '"]').click();
}

async function flick(page, selector, route, type, screenshot = null) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box, 'missing deployment control: ' + selector);
    const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
    const dx =
        route === 'upper'
            ? -Math.min(60, x - 10)
            : route === 'supply'
              ? Math.min(60, (page.viewportSize()?.width ?? 390) - x - 10)
              : 0;
    if (type === 'touch') {
        const session = await page.context().newCDPSession(page);
        await session.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x, y, id: 0 }],
        });
        if (dx)
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: x + dx, y, id: 0 }],
            });
        if (dx) {
            assert.equal(
                await page
                    .locator('.ne-flick-cue:not([hidden]) .selected')
                    .getAttribute('data-flick'),
                route,
            );
            assert.equal(await page.evaluate(() => globalThis.Numori.routeCue?.route), route);
        }
        if (screenshot) await page.screenshot({ path: screenshots + '/' + screenshot + '.png' });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await session.detach();
    } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        if (dx) {
            await page.mouse.move(x + dx, y, { steps: 3 });
            assert.equal(
                await page
                    .locator('.ne-flick-cue:not([hidden]) .selected')
                    .getAttribute('data-flick'),
                route,
            );
            assert.equal(await page.evaluate(() => globalThis.Numori.routeCue?.route), route);
        }
        if (screenshot) await page.screenshot({ path: screenshots + '/' + screenshot + '.png' });
        await page.mouse.up();
    }
}
async function expectWave(page, route, n = 24) {
    await page.waitForFunction(
        ({ route, n }) => {
            const troops =
                globalThis.Numori?.battle?.units.filter((u) => u.side === 0 && !u.giantKind) ?? [];
            return troops.length === n && troops.every((u) => u.route === route);
        },
        { route, n },
    );
    const data = await page.evaluate(() => ({
        byRoute: globalThis.Numori.economy.sides[0].stats.byRoute,
        troopCount: globalThis.Numori.battle.units.filter((u) => u.side === 0).length,
        routes: Object.keys(globalThis.Battle.routes),
        towers: globalThis.Numori.battle.towers[0],
    }));
    assert.equal(data.byRoute[route], n);
    assert.deepEqual(data.routes, ['upper', 'bridge', 'supply']);
    assert.equal(Object.keys(data.towers).length, 3);
    return data;
}
async function prepareTwo(page) {
    await page.evaluate(() => {
        const side = globalThis.Numori.economy.sides[0];
        side.inventory['='] = 0;
        globalThis.Numori.editor.refresh();
    });
    await equation(page, '8', 'mul', '4');
    assert.match(await page.locator('.ne-result').textContent(), /32/);
    const launch = page.locator('.ne-produce');
    assert.equal(await page.locator('.ne-hold').count(), 0);
    assert.equal(await page.locator('.ne-hold-actions').isVisible(), false);
    assert.equal(await launch.isEnabled(), true);
    assert.equal(await launch.getAttribute('data-can-hold'), 'true');
    assert.equal(await launch.getAttribute('data-can-launch'), 'false');
    await launch.click();
    assert.equal(await page.locator('.ne-queue-button').count(), 0);
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.count(0)), 0);
    await prepareGesture(page);
    const holdRect = await page.locator('.ne-queue-button').boundingBox();
    assert.ok(holdRect && holdRect.width >= 44 && holdRect.height >= 44);
    assert.equal(await page.locator('.ne-queue-button').count(), 1);
    assert.equal(await page.locator('.ne-queue-button').isDisabled(), true);
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['='] ?? 0),
        0,
    );
    await page.evaluate(() => {
        globalThis.Numori.economy.sides[0].inventory['='] = 2;
        globalThis.Numori.editor.refresh();
    });
    assert.equal(await page.locator('.ne-combo-bars .is-lit').count(), 1);
    await page.waitForFunction(() =>
        globalThis.document.querySelector('#armyHud')?.textContent.includes('대기 24'),
    );
    assert.equal((await page.locator('.ne-goal').textContent())?.trim(), '16');
    await pickGesture(page, '.ne-produce', 'charger');
    await equation(page, '2', 'mul', '8');
    assert.equal(await page.locator('.ne-queue-button').count(), 1);
    assert.equal(await launch.getAttribute('data-can-hold'), 'false');
    await prepareGesture(page, false, true);
    assert.equal(await page.locator('.ne-queue-button').count(), 1);
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['='] ?? 0),
        0,
    );
    const releaseRect = await page.locator('.ne-queue-button').boundingBox();
    assert.ok(releaseRect && Math.abs(releaseRect.x - holdRect.x) <= 1);
    assert.ok(Math.abs(releaseRect.y - holdRect.y) <= 1);
    assert.equal(releaseRect.width, holdRect.width);
    assert.equal(await page.locator('.ne-foot').isVisible(), false);
    assert.equal(await page.locator('.ne-combo-bars .is-lit').count(), 1);
    // The player selects chargers for the second order (30), independent of its value.
    await page.waitForFunction(() =>
        globalThis.document.querySelector('#armyHud')?.textContent.includes('대기 24'),
    );
    assert.equal(await page.locator('.ne-combo-bars i').count(), 3);
    return holdRect;
}

async function view(page, label, type) {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await start(page);
    const initialY = (await page.locator('.ne-key[data-number="8"]').boundingBox())?.y;
    const initialBrandHeight = (await page.locator('.gamehead .brand').boundingBox())?.height;
    const holdRect = await prepareTwo(page);
    const preparedY = (await page.locator('.ne-key[data-number="8"]').boundingBox())?.y;
    const preparedBrandHeight = (await page.locator('.gamehead .brand').boundingBox())?.height;
    assert.ok(
        preparedBrandHeight <= initialBrandHeight + 1,
        'header brand wrapped after preparing troops',
    );
    assert.ok(Math.abs(initialY - preparedY) <= 2, 'keypad moved while preparing troops');
    const metrics = await page.evaluate(() => {
        const rect = (selector) => {
            const box = globalThis.document.querySelector(selector)?.getBoundingClientRect();
            return box && { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        };
        return {
            width: globalThis.innerWidth,
            firstSlot: rect('.ne-queue-button'),
            keypad: rect('.ne-key[data-number="8"]'),
            resultLabel: rect('.ne-status'),
            combo: rect('.ne-combo'),
        };
    });
    const collision =
        metrics.resultLabel.right > metrics.combo.left + 1 &&
        metrics.resultLabel.bottom > metrics.combo.top + 1 &&
        metrics.resultLabel.top < metrics.combo.bottom - 1;
    console.log(
        'UX_LAYOUT ' +
            label +
            ' ' +
            JSON.stringify({
                resultLabel: metrics.resultLabel,
                combo: metrics.combo,
                collision,
            }),
    );
    assert.equal(collision, false, 'combo indicator overlaps formula feedback');
    assert.ok(
        metrics.combo.left - metrics.resultLabel.right >= 3,
        'combo feedback gap is under 3px',
    );
    assert.ok(
        holdRect.x + holdRect.width <= metrics.width + 2,
        'hold button extends outside viewport',
    );
    assert.ok(
        metrics.firstSlot.right - metrics.firstSlot.left >= 44,
        'release tap width is under 44px',
    );
    assert.ok(metrics.firstSlot.right <= metrics.width + 2, 'held slot extends outside viewport');
    assert.match(await page.locator('.ne-produce-detail').innerText(), /특수 병력 2~6마리/);
    assert.match(await page.locator('.ne-produce').getAttribute('aria-label'), /특수 병력 2~6마리/);
    await page.screenshot({ path: screenshots + '/' + label + '-prepared.png' });
    assert.equal(await page.locator('#frontRoutes [data-front]').count(), 0);
    await flick(page, '[data-action="produce"]', 'supply', type, label + '-flick');
    assert.equal(await page.locator('.ne-queue-button').count(), 0);
    await page.waitForFunction(
        () =>
            globalThis.Numori.economy.sides[0].stats.combinations === 1 &&
            globalThis.Numori.battle.units.some((u) => u.side === 0),
    );
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['=']), 1);
    const combo = await page.evaluate(() =>
        globalThis.Numori.battle.units
            .filter((u) => u.side === 0)
            .map((u) => ({
                type: u.type,
                route: u.route,
                count: globalThis.Battle.specialTypes[u.type]?.count,
            })),
    );
    assert.ok(
        combo.every(
            (u) => u.route === 'supply' && u.type === combo[0].type && u.count === combo.length,
        ),
    );
    await page.screenshot({ path: screenshots + '/' + label + '-dispatched.png' });

    // A prepared wave shares the same flick selection; no separate route card.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await startFromTitle(page);
    await prepareTwo(page);
    await flick(page, '[data-action="release-0"]', 'upper', type);
    assert.equal(await page.locator('.ne-queue-button').count(), 0);
    await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.byRoute.upper === 24);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['=']), 1);
    await flick(page, '[data-action="produce"]', 'bridge', type);
    assert.equal(await page.locator('.ne-queue-button').count(), 0);
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byRoute.bridge),
        30,
    );

    assert.deepEqual(errors, [], 'page errors in ' + label);
    results.push({
        viewport: label,
        device: type,
        keypadDelta: preparedY - initialY,
        ...metrics,
        errors: errors.length,
    });
}

async function startFromTitle(page) {
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
}

async function threeRoutes(page, type) {
    for (const route of ['upper', 'bridge', 'supply']) {
        await start(page);
        await equation(page, '8', 'mul', '4');
        await flick(page, '[data-action="produce"]', route, type);
        const result = await expectWave(page, route);
        results.push({ route, type, count: result.troopCount, clickedOnce: true });
    }
}
async function returnToCenterCommits(page) {
    await start(page);
    await equation(page, '8', 'mul', '4');
    const press = await pressGesture(page, '.ne-produce');
    const cue = page.locator('.ne-flick-cue:not([hidden])');
    await cue.waitFor();
    await press.move({ x: press.start.x, y: press.start.y - 40 });
    await cue.locator('[data-flick="hold"].selected').waitFor();
    await press.move(press.start);
    await cue.locator('[data-flick="bridge"].selected').waitFor();
    await press.finish();
    await expectWave(page, 'bridge');
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['=']), 1);
    results.push({ returnToCenterCommits: true, noCancelDirection: true });
}

async function keyboardPrepare(page) {
    await start(page);
    await equation(page, '8', 'mul', '4');
    await page.locator('.ne-produce').focus();
    await page.keyboard.press('Shift+Enter');
    assert.equal(await page.locator('.ne-queue-button').count(), 1);
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent['='] ?? 0),
        0,
    );
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.count(0)), 0);
    results.push({ keyboardPrepare: true });
}

// Arithmetic should stay inline: adding × to a finished sum wraps that sum immediately.
async function automaticParentheses(page) {
    await start(page);
    await page.evaluate(() => {
        const side = globalThis.Numori.economy.sides[0];
        side.inventory['5'] = 2;
        side.inventory['9'] = 1;
        side.targets.summon = 90;
        globalThis.Numori.editor.refresh();
    });
    const numeral = (key) => page.locator('.ne-key[data-number="' + key + '"]');
    const operator = (key) => page.locator('.ne-key[data-op="' + key + '"]');
    await numeral('5').click();
    await operator('add').click();
    await numeral('5').click();
    assert.equal((await page.locator('.ne-result').textContent())?.trim(), '10');
    await operator('mul').click();
    const grouping = await page.locator('.ne-expression').textContent();
    assert.equal(grouping?.replace(/\s/g, ''), '(5+5)×□');
    assert.equal(await page.locator('.ne-bank').count(), 0, 'should not need partial storage');
    assert.equal(await page.locator('.ne-hole').count(), 1);
    await numeral('9').click();
    assert.equal((await page.locator('.ne-result').textContent())?.trim(), '90');
    assert.equal(
        await page.evaluate(() => globalThis.MathCore.format(globalThis.Numori.editor.ast())),
        '(5 + 5) × 9',
    );
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].held.length), 0);
    await page.locator('[data-action="produce"]').click();
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 24);
    const spent = await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.spent);
    assert.equal(spent['5'], 2);
    assert.equal(spent['9'], 1);
    assert.equal(spent.add, 1);
    assert.equal(spent.mul, 1);
    assert.equal(spent['='], 1);
    results.push({ autoParentheses: true, input: '5 + 5 × 9', result: 90, storageSteps: 0 });
}

async function regular(page) {
    await start(page);
    await equation(page, '8', 'mul', '4');
    assert.ok(await page.locator('[data-action="produce"]').isEnabled());
    await page.locator('[data-action="produce"]').click();
    assert.equal(await page.locator('.ne-queue-button').count(), 0);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 24);
    await page.waitForFunction(() =>
        globalThis.document.querySelector('#armyHud')?.textContent.includes('24/1,000'),
    );
    results.push({ baseline: 'ordinary production', clicks: 4 });
}

try {
    const desktop = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        serviceWorkers: 'block',
    });
    await view(await desktop.newPage(), 'pc', 'mouse');
    const mobile = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    await view(await mobile.newPage(), 'mobile-390', 'touch');
    const small = await browser.newContext({
        viewport: { width: 320, height: 700 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    await view(await small.newPage(), 'mobile-320', 'touch');
    await automaticParentheses(await desktop.newPage());
    await regular(await desktop.newPage());
    await returnToCenterCommits(await desktop.newPage());
    await keyboardPrepare(await desktop.newPage());
    await threeRoutes(await desktop.newPage(), 'mouse');
    await threeRoutes(await mobile.newPage(), 'touch');
    for (const result of results) console.log('UX_RESULT ' + JSON.stringify(result));
} finally {
    await browser.close();
}

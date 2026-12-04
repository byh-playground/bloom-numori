/* State-based selection: choose a type without cost, then solve and select only a lane. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import {
    exitGesture,
    pickGesture,
    pickLane,
    prepareGesture,
    pressGesture,
} from './unit-picker-gesture.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
await mkdir('qa-out/unit-picker', { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
try {
    for (const [width, height] of [
        [1280, 800],
        [390, 844],
        [320, 700],
        [780, 390],
    ]) {
        const page = await browser.newPage({
            viewport: { width, height },
            deviceScaleFactor: 1,
            isMobile: width < 800,
            hasTouch: width < 800,
            serviceWorkers: 'block',
        });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(new URL('?debug=1&ftue=0&seed=193', origin).href, {
            waitUntil: 'domcontentloaded',
        });
        await openTitleModes(page);
        await page.locator('[data-act="chooseAi"]').click();
        await page.locator('#aiFormulaMode').selectOption('free');
        await page.locator('#aiDifficultyDialog [data-level="normal"]').click();
        await page.locator('.ne-key[data-number="8"]').waitFor();
        await page.waitForFunction(() => globalThis.Numori?.loop);
        const launch = page.locator('.ne-produce');
        const mode = () => launch.getAttribute('data-mode');
        const stock = async (goal = 32, equals = 2) => {
            await page.evaluate(
                ({ goal, equals }) => {
                    const { economy, editor, loop } = globalThis.Numori;
                    loop.stop();
                    const s = economy.sides[0];
                    for (const k of [
                        ...globalThis.MathCore.numbers,
                        ...Object.keys(globalThis.MathCore.ops),
                    ])
                        s.inventory[k] = 100;
                    s.inventory['='] = equals;
                    s.targets.summon = goal;
                    editor.refresh();
                },
                { goal, equals },
            );
        };
        const number = (n) => page.locator('.ne-key[data-number="' + n + '"]');
        const multiply = page.locator('.ne-key[data-op="mul"]');
        const equation = async () => {
            await stock();
            await number(8).click();
            await multiply.click();
            await number(4).click();
        };
        await stock();
        const initial = await number(8).boundingBox();
        assert.equal(await mode(), 'select');
        assert.equal(await page.locator('.ne-unit-name').innerText(), '궁병');
        const before = await page.evaluate(() => ({
            ...globalThis.Numori.economy.sides[0].inventory,
        }));
        const plain = await pressGesture(page, '.ne-produce');
        await page.locator('.up-picker:not([hidden])').waitFor();
        await plain.finish();
        await page.locator('.up-picker:not([hidden])').waitFor({ state: 'hidden' });
        await exitGesture(
            page,
            '.ne-produce',
            '.up-picker',
            '.up-picker [data-unit-choice="shield"]',
        );
        assert.equal(await page.locator('.ne-unit-name').innerText(), '궁병');
        await pickGesture(page, '.ne-produce', 'shield', true);
        assert.equal(await page.locator('.ne-unit-name').innerText(), '궁병');
        await pickGesture(page, '.ne-produce', 'shield');
        assert.equal(await page.locator('.ne-unit-name').innerText(), '방패병');
        await number(8).click();
        await multiply.click();
        assert.equal(await mode(), 'select');
        await pickGesture(page, '.ne-produce', 'spear');
        assert.equal((await page.locator('.ne-expression').innerText()).replace(/\s/g, ''), '8×□');
        await number(3).click();
        assert.equal(await mode(), 'select');
        await pickGesture(page, '.ne-produce', 'shield');
        assert.equal(await page.locator('.ne-result').textContent(), '24');
        assert.deepEqual(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].inventory),
            before,
        );
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced),
            0,
        );
        await number(4).click();
        assert.equal(await mode(), 'route');
        for (const goal of [33, 34]) {
            await stock(goal);
            assert.equal(await mode(), 'route');
            assert.equal(await launch.isEnabled(), true);
        }
        await stock(32, 0);
        assert.equal(await mode(), 'route');
        assert.equal(await launch.isEnabled(), true);
        assert.equal(await launch.getAttribute('data-can-hold'), 'true');
        assert.equal(await launch.getAttribute('data-can-launch'), 'false');
        await launch.click();
        await stock();
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced),
            0,
        );
        await pickLane(page, '.ne-produce', 'upper');
        const first = await page.evaluate(() => {
            const s = globalThis.Numori.economy.sides[0];
            return {
                count: s.stats.byType.shield,
                route: s.stats.byRoute.upper,
                eq: s.inventory['='],
            };
        });
        assert.deepEqual(first, { count: 15, route: 15, eq: 1 });
        assert.equal(await mode(), 'select');
        assert.equal(await page.locator('.ne-unit-name').innerText(), '방패병');
        await equation();
        await launch.click();
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.shield),
            30,
        );
        await pickGesture(page, '.ne-produce', 'charger');
        await equation();
        await prepareGesture(page, true, true);
        const held = await page.evaluate(() => globalThis.Numori.economy.sides[0].held[0]);
        assert.equal(held.unitType, 'charger');
        assert.equal(held.raw, 30);
        await page.locator('.ne-queue-button').click();
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.charger),
            30,
        );
        await page.locator('.ne-unit').focus();
        const menu = page.locator('.up-picker[data-mode="select"]:not([hidden])');
        await page.keyboard.down('Enter');
        await menu.waitFor();
        await page.keyboard.up('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('.ne-unit-name').innerText(), '돌격병');
        await page.keyboard.down('Enter');
        await menu.waitFor();
        await page.keyboard.press('ArrowLeft');
        await page.screenshot({
            path: 'qa-out/unit-picker/' + width + '-' + height + '-picker.png',
        });
        await page.keyboard.up('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('.ne-unit-name').innerText(), '창병');
        await exitGesture(page, '.ne-unit', '.up-picker', '.up-picker [data-unit-choice="shield"]');
        assert.equal(await page.locator('.ne-unit-name').innerText(), '창병');
        await launch.click();
        assert.equal(await menu.isVisible(), false, 'tap left the menu latched');
        const final = await page.locator('.ne-key[data-number="8"]').boundingBox();
        assert.ok(Math.abs(final.y - initial.y) <= 2, 'keypad moved');
        assert.deepEqual(errors, []);
        console.log(
            'UNIT_PICKER_PASS ' +
                JSON.stringify({
                    width,
                    height,
                    selectedAndUpper: first,
                    exclusiveMenus: true,
                    nearAndCharging: true,
                    retained: true,
                    held: held.raw,
                    cancelledFree: true,
                    momentary: true,
                    exitAndReentryCancelled: true,
                    keyboard: true,
                }),
        );
        await page.close();
    }
} finally {
    await browser.close();
}

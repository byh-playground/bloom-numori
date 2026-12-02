/* Real single-gesture choice of type and lane; shared research gesture is in strategy QA. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pickGesture } from './unit-picker-gesture.mjs';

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
        await page.locator('[data-act="chooseAi"]').click();
        await page.locator('#aiDifficultyDialog [data-level="normal"]').click();
        await page.locator('.ne-key[data-number="8"]').waitFor();
        const equation = async () => {
            await page.evaluate(() => {
                const { economy, editor } = globalThis.Numori;
                const s = economy.sides[0];
                for (const k of [
                    ...globalThis.MathCore.numbers,
                    ...Object.keys(globalThis.MathCore.ops),
                ])
                    s.inventory[k] = 100;
                s.inventory['='] = 2;
                s.targets.summon = 32;
                editor.refresh();
            });
            await page.locator('.ne-key[data-number="8"]').click();
            await page.locator('.ne-key[data-op="mul"]').click();
            await page.locator('.ne-key[data-number="4"]').click();
        };
        await equation();
        const initial = await page.locator('.ne-key[data-number="8"]').boundingBox();
        assert.equal(await page.locator('.ne-unit-name').innerText(), '궁병');
        await pickGesture(page, '.ne-produce', 'shield', null, true);
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced),
            0,
        );
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].inventory['=']),
            2,
        );
        await pickGesture(page, '.ne-produce', 'shield', 'upper');
        const first = await page.evaluate(() => {
            const s = globalThis.Numori.economy.sides[0];
            return {
                count: s.stats.byType.shield,
                route: s.stats.byRoute.upper,
                eq: s.inventory['='],
            };
        });
        assert.deepEqual(first, { count: 15, route: 15, eq: 1 });
        assert.equal(await page.locator('.ne-unit-name').innerText(), '방패병');
        await equation();
        await page.locator('.ne-produce').click();
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.shield),
            30,
        );
        await equation();
        await pickGesture(page, '.ne-hold', 'charger');
        const held = await page.evaluate(() => globalThis.Numori.economy.sides[0].held[0]);
        assert.equal(held.unitType, 'charger');
        assert.equal(held.raw, 30);
        await page.locator('.ne-queue-button').click();
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.charger),
            30,
        );
        await page.locator('.ne-unit').click();
        const menu = page.locator('.up-picker[data-mode="select"]:not([hidden])');
        await menu.waitFor();
        await page.screenshot({
            path: 'qa-out/unit-picker/' + width + '-' + height + '-picker.png',
        });
        await menu.locator('[data-unit-choice="spear"]').focus();
        await page.keyboard.press('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('.ne-unit-name').innerText(), '창병');
        const final = await page.locator('.ne-key[data-number="8"]').boundingBox();
        assert.ok(Math.abs(final.y - initial.y) <= 2, 'keypad moved');
        assert.deepEqual(errors, []);
        console.log(
            'UNIT_PICKER_PASS ' +
                JSON.stringify({
                    width,
                    height,
                    selectedAndUpper: first,
                    retained: true,
                    held: held.raw,
                    cancelledFree: true,
                    keyboard: true,
                }),
        );
        await page.close();
    }
} finally {
    await browser.close();
}

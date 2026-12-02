/* Temporary visual comparison; same seed, stock, levels and held gesture. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pressGesture } from './unit-picker-gesture.mjs';
await mkdir('qa-out/comparison', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
try {
    for (const [width, height] of [[1280, 800], [390, 844], [320, 700], [780, 390]]) {
        for (const [label, port] of [['before', 8766], ['after', 8765]]) {
            const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 800, hasTouch: width < 800, serviceWorkers: 'block' });
            await page.goto('http://127.0.0.1:' + port + '/?debug=1&ftue=0&seed=193', { waitUntil: 'domcontentloaded' });
            await page.locator('[data-act="chooseAi"]').click();
            await page.locator('#aiDifficultyDialog [data-level="normal"]').click();
            await page.waitForFunction(() => globalThis.Numori?.world && globalThis.Numori?.loop);
            await page.evaluate(() => {
                const { economy, battle, editor, loop } = globalThis.Numori;
                loop.stop();
                const side = economy.sides[0];
                const reserved = editor.reservations();
                const protectedStock = globalThis.MathCore.evaluate(side.summonWitness).cost;
                for (const key of [...globalThis.MathCore.numbers, ...Object.keys(globalThis.MathCore.ops)])
                    side.inventory[key] = (reserved[key] || 0) + (protectedStock[key] || 0);
                side.inventory['1'] += 24;
                side.inventory.add += 12;
                Object.assign(battle.researchLevels[0], { shield: 0, archer: 1, spear: 2, charger: 3, thrower: 0 });
                editor.refresh();
            });
            const press = await pressGesture(page, '#researchOpen');
            const menu = page.locator('.up-picker[data-mode="research"]:not([hidden])');
            await menu.waitFor();
            const target = '.up-picker [data-unit-choice="spear"]';
            await press.move(await press.center(target));
            await page.locator(target + '[data-selected="true"]').waitFor({ timeout: 3000 });
            await page.screenshot({ path: 'qa-out/comparison/' + width + '-' + height + '-' + label + '.png' });
            const info = await menu.innerText();
            const bounds = await menu.boundingBox();
            console.log('COMPARE ' + JSON.stringify({ width, height, label, info, bounds }));
            assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1);
            await press.move(press.start);
            await press.finish();
            await page.close();
        }
    }
} finally {
    await browser.close();
}

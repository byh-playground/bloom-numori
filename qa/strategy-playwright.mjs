/* Reusable strategy workbench flow on desktop and mobile. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { exitGesture, pickGesture, pressGesture } from './unit-picker-gesture.mjs';
const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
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
        await page.waitForFunction(() => globalThis.Numori?.world && globalThis.Numori?.loop);
        await page.evaluate(() => {
            const { economy, battle } = globalThis.Numori;
            for (const key of [
                ...globalThis.MathCore.numbers,
                ...Object.keys(globalThis.MathCore.ops),
            ])
                economy.sides[0].inventory[key] = 100;
            battle.deployUnit(0, 'shield', globalThis.Battle.types.shield, 1500, 900, {
                route: 'bridge',
                waypoint: 1,
                offset: 0,
            });
        });
        const charge = page.locator('.ne-equals-charge');
        await charge.waitFor();
        assert.match(await charge.innerText(), /= [2-5]\/5/);
        const button = page.locator('.ne-produce');
        const outer = await button.boundingBox(),
            inner = await charge.boundingBox();
        assert.ok(
            inner &&
                outer &&
                inner.y >= outer.y - 1 &&
                inner.y + inner.height <= outer.y + outer.height + 1,
            'Charge meter must stay inside the dispatch button: ' +
                JSON.stringify({ outer, inner }),
        );
        const number = (n) => page.locator('.ne-key[data-number="' + n + '"]');
        const operator = (id) => page.locator('.ne-key[data-op="' + id + '"]');
        await number(8).click();
        await operator('mul').click();
        await number(4).click();
        await page.locator('[data-action="new"]').click();
        await number(2).click();
        await operator('add').click();
        const draft = await page.locator('.ne-expression').innerText();
        const bank = await page.locator('.ne-bank').innerText();
        const originalKey = await number(8).elementHandle();
        const keypadY = (await number(8).boundingBox()).y;
        const researchPress = await pressGesture(page, '#researchOpen');
        await page.locator('.up-picker[data-mode="research"]:not([hidden])').waitFor();
        const scarcity = await page.evaluate(() => {
            const { economy, editor } = globalThis.Numori;
            const side = economy.sides[0];
            const reserved = editor.reservations();
            const protectedStock = globalThis.MathCore.evaluate(side.summonWitness).cost;
            for (const key of [
                ...globalThis.MathCore.numbers,
                ...Object.keys(globalThis.MathCore.ops),
            ])
                side.inventory[key] = (reserved[key] || 0) + (protectedStock[key] || 0);
            side.inventory['1'] += 7;
            side.inventory.add += 3;
            editor.refresh();
            return {
                costs: globalThis.document
                    .querySelector('.up-picker [data-unit-choice="shield"]')
                    .getAttribute('aria-label'),
                ready: globalThis.document.querySelector('.up-picker [data-unit-choice="shield"]')
                    .dataset.ready,
            };
        });
        assert.match(scarcity.costs, /숫자 7\/10 \(3 부족\)/);
        assert.match(scarcity.costs, /연산 3\/5 \(2 부족\)/);
        assert.equal(scarcity.ready, 'false');
        await page.evaluate(() => {
            const stock = globalThis.Numori.economy.sides[0].inventory;
            stock['1'] += 3;
            stock.add += 2;
        });
        await page.waitForFunction(
            () =>
                globalThis.document.querySelector('.up-picker [data-unit-choice="shield"]').dataset
                    .ready === 'true',
        );
        await researchPress.finish();
        await page.locator('.up-picker:not([hidden])').waitFor({ state: 'hidden' });
        const beforeResearch = await page.evaluate(() => ({
            ...globalThis.Numori.economy.sides[0].inventory,
        }));
        await exitGesture(
            page,
            '#researchOpen',
            '.up-picker',
            '.up-picker [data-unit-choice="shield"]',
        );
        assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].research), null);
        // No cost is committed by cancelling a held research menu.
        const afterResearch = await page.evaluate(() => ({
            ...globalThis.Numori.economy.sides[0].inventory,
        }));
        for (const key of Object.keys(beforeResearch))
            assert.ok(afterResearch[key] >= beforeResearch[key]);
        await pickGesture(page, '#researchOpen', 'shield');
        await page.locator('#editor.is-research').waitFor();
        assert.equal(
            await page.locator('#researchPanel, .research-keys, .ne-research-select').count(),
            0,
        );
        assert.equal(await number(0).count(), 0);
        assert.equal(await page.locator('.ne-key[data-number]').count(), 9);
        assert.equal(await page.locator('.ne-key[data-op]:enabled').count(), 4);
        assert.ok(await originalKey.evaluate((key) => key.isConnected), 'Number key was replaced');
        assert.ok(
            Math.abs((await number(8).boundingBox()).y - keypadY) <= 2,
            'Keypad moved when entering research',
        );
        const before = await page.evaluate(() => ({
            tick: globalThis.Numori.battle.tick,
            eq: globalThis.Numori.economy.sides[0].inventory['='],
        }));
        for (let step = 0; step < 3; step++) {
            const r = await page.evaluate(() => globalThis.Numori.economy.sides[0].research);
            assert.equal(r.correct, step);
            assert.equal(Number(await page.locator('.ne-goal').innerText()), r.question.target);
            const exprBox = await page.locator('.ne-expression').boundingBox();
            const goalBox = await page.locator('.ne-goal').boundingBox();
            assert.ok(
                exprBox.x + exprBox.width <= goalBox.x && goalBox.x + goalBox.width <= width,
                'Target is not on the same line to the right of the formula',
            );
            assert.ok(
                goalBox.y >= exprBox.y && goalBox.y + goalBox.height <= exprBox.y + exprBox.height,
                'Target vertically separated from formula',
            );
            const ast = r.question.witness;
            // Lv.1 uses a single binary operation, so the real input path is three taps.
            await number(ast.args[0].key).click();
            await operator(ast.id).click();
            await number(ast.args[1].key).click();
            assert.equal(Number(await page.locator('.ne-result').textContent()), r.question.target);
            assert.equal(await page.locator('.ne-actual').isVisible(), false);
            assert.equal(await page.locator('.ne-correct-mark').isVisible(), true);
            assert.equal(await page.locator('.ne-sheet').getAttribute('data-equation'), 'exact');
            await button.click();
            if (step < 2) {
                await page.waitForFunction(
                    (n) => globalThis.Numori.economy.sides[0].research?.correct === n,
                    step + 1,
                );
                await page.waitForFunction(
                    () => globalThis.document.querySelector('.ne-expression').textContent === '□',
                );
            }
        }
        await page.waitForFunction(() => globalThis.Numori.battle.researchLevels[0].shield === 1);
        await page.locator('#editor:not(.is-research)').waitFor();
        assert.equal(await page.locator('.ne-expression').innerText(), draft);
        assert.equal(await page.locator('.ne-bank').innerText(), bank);
        assert.ok(await originalKey.evaluate((key) => key.isConnected));
        await originalKey.dispose();
        const result = await page.evaluate(() => {
            const { battle, economy } = globalThis.Numori;
            const u = battle.units.find((u) => u.side === 0 && u.type === 'shield');
            return {
                tick: battle.tick,
                equals: economy.sides[0].inventory['='],
                level: battle.researchLevels[0].shield,
                hp: u?.maxHp,
                result: economy.sides[0].researchResult?.success,
            };
        });
        assert.ok(result.tick > before.tick, 'Combat continues during research');
        assert.ok(result.equals >= before.eq, 'No equals consumed');
        assert.equal(result.hp, 360);
        assert.equal(result.level, 1);
        assert.equal(result.result, true);
        // A full bank must not retain the global recharge phase. Use actual dispatch UI.
        await page.evaluate(() => {
            const { economy, editor, loop } = globalThis.Numori;
            loop.stop();
            economy.computerOpponent = false;
            for (const s of economy.sides) s.workers = [];
            const s = economy.sides[0];
            s.inventory['='] = 5;
            s.equalsNextMs = Math.round(economy.time * 1000) + 3000;
            s.targets.summon = 32;
            for (const key of [
                ...globalThis.MathCore.numbers,
                ...Object.keys(globalThis.MathCore.ops),
            ])
                s.inventory[key] = 100;
            economy.updateStrategy();
            editor.refresh();
        });
        await page.locator('[data-action="clear"]').click();
        await number(8).click();
        await operator('mul').click();
        await number(4).click();
        assert.match(await charge.innerText(), /= 5\/5 · 최대/);
        await button.click();
        assert.match(await charge.innerText(), /= 4\/5 · \+1 7초/);
        await page.evaluate(() => globalThis.Numori.advance(30));
        assert.match(await charge.innerText(), /= 4\/5 · \+1 4초/);
        await page.evaluate(() => globalThis.Numori.advance(39));
        assert.match(await charge.innerText(), /= 4\/5 · \+1 1초/);
        await page.evaluate(() => globalThis.Numori.advance(1));
        assert.match(await charge.innerText(), /= 5\/5 · 최대/);
        assert.deepEqual(errors, []);
        console.log(
            'STRATEGY_BROWSER_PASS ' +
                JSON.stringify({
                    width,
                    height,
                    ...result,
                    meterContained: true,
                    liveCost: true,
                    capRecharge: true,
                }),
        );
        await page.close();
    }
} finally {
    await browser.close();
}

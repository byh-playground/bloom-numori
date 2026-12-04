/* Reusable strategy workbench flow on desktop and mobile. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { exitGesture, pickGesture, pressGesture } from './unit-picker-gesture.mjs';
const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
await mkdir('qa-out/research-picker', { recursive: true });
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
        await page.evaluate(() => globalThis.Numori.loop.stop());
        const researchPress = await pressGesture(page, '#researchOpen');
        const menu = page.locator('.up-picker[data-mode="research"]:not([hidden])');
        await menu.waitFor();
        const setStock = async (digits, operators, levels = null) => {
            await page.evaluate(
                ({ digits, operators, levels }) => {
                    const { economy, editor, battle } = globalThis.Numori;
                    const side = economy.sides[0];
                    const reserved = editor.reservations();
                    const protectedStock = globalThis.MathCore.evaluate(side.summonWitness).cost;
                    for (const key of [
                        ...globalThis.MathCore.numbers,
                        ...Object.keys(globalThis.MathCore.ops),
                    ])
                        side.inventory[key] = (reserved[key] || 0) + (protectedStock[key] || 0);
                    side.inventory['1'] += digits;
                    side.inventory.add += operators;
                    if (levels) Object.assign(battle.researchLevels[0], levels);
                    editor.refresh();
                },
                { digits, operators, levels },
            );
        };
        const stockValue = (kind) =>
            menu.locator('.up-stock [data-resource="' + kind + '"] .up-resource-count').innerText();
        const unit = (type) => menu.locator('[data-unit-choice="' + type + '"]');
        const requirement = (type, kind) =>
            unit(type).locator('.up-requirement[data-resource="' + kind + '"]');
        const checkCost = async (type, kind, count, met) => {
            const cost = requirement(type, kind);
            assert.equal(await cost.locator('.up-resource-count').innerText(), String(count));
            assert.equal(await cost.getAttribute('data-met'), String(met));
            assert.equal(await cost.locator('.up-resource-mark').innerText(), met ? '✓' : '!');
            assert.equal(
                await cost.evaluate((node) => globalThis.getComputedStyle(node).color),
                met ? 'rgb(40, 94, 52)' : 'rgb(156, 52, 48)',
            );
        };
        await setStock(7, 3);
        assert.equal(await stockValue('digits'), '7');
        assert.equal(await stockValue('operators'), '3');
        await checkCost('shield', 'digits', 10, false);
        await checkCost('shield', 'operators', 5, false);
        assert.equal(await unit('shield').getAttribute('data-ready'), 'false');
        await setStock(10, 3);
        await checkCost('shield', 'digits', 10, true);
        await checkCost('shield', 'operators', 5, false);
        assert.equal(await unit('shield').getAttribute('data-ready'), 'false');
        await setStock(7, 5);
        await checkCost('shield', 'digits', 10, false);
        await checkCost('shield', 'operators', 5, true);
        await setStock(24, 12, { shield: 0, archer: 1, spear: 2, charger: 3, thrower: 0 });
        assert.equal(await stockValue('digits'), '24');
        assert.equal(await stockValue('operators'), '12');
        for (const symbol of await menu.locator('.up-stock .up-resource-symbol').all()) {
            assert.equal(
                await symbol.evaluate((node) => globalThis.getComputedStyle(node).borderRightWidth),
                '1px',
            );
        }
        for (const [type, level] of [
            ['shield', '0 → 1'],
            ['archer', '1 → 2'],
            ['spear', '2 → 3'],
            ['charger', 'Lv.3'],
        ])
            assert.equal(await unit(type).locator('.up-research-level').innerText(), level);
        await checkCost('shield', 'digits', 10, true);
        await checkCost('archer', 'operators', 10, true);
        await checkCost('spear', 'digits', 30, false);
        await checkCost('spear', 'operators', 15, false);
        assert.equal(await unit('charger').locator('.up-max').innerText(), 'MAX');
        assert.equal(await unit('charger').locator('.up-requirement:visible').count(), 0);
        assert.equal(await unit('charger').getAttribute('data-ready'), 'false');
        assert.equal(await menu.locator('.up-info:visible, .up-extra:visible').count(), 0);
        const geometry = () =>
            menu.evaluate((node) => {
                const bounds = (el) => {
                    const r = el.getBoundingClientRect();
                    return [r.x, r.y, r.width, r.height];
                };
                return [bounds(node), ...[...node.querySelectorAll('.up-choice')].map(bounds)];
            });
        const fixed = await geometry();
        const target = '.up-picker [data-unit-choice="spear"]';
        await researchPress.move(await researchPress.center(target));
        await page.locator(target + '[data-selected="true"]').waitFor({ timeout: 3000 });
        assert.equal(await menu.locator('.up-detail').innerText(), '최대 3명 동시 찌르기');
        assert.deepEqual(await geometry(), fixed, 'Hovering must not move target hitboxes');
        const layout = await menu.evaluate((node) => {
            const root = node.getBoundingClientRect();
            const title = node.querySelector('.up-title').getBoundingClientRect();
            const stock = node.querySelector('.up-stock').getBoundingClientRect();
            const clipped = [
                ...node.querySelectorAll('.up-choice, .up-requirement, .up-stock, .up-detail'),
            ]
                .filter((el) => !el.hidden && el.getBoundingClientRect().width > 0)
                .filter(
                    (el) =>
                        el.scrollWidth > el.clientWidth + 1 ||
                        el.scrollHeight > el.clientHeight + 1,
                );
            return {
                contained:
                    root.left >= 0 &&
                    root.top >= 0 &&
                    root.right <= globalThis.innerWidth + 1 &&
                    root.bottom <= globalThis.innerHeight + 1,
                stockRight: stock.left >= title.right && stock.right <= root.right,
                clipped: clipped.map((el) => el.className),
            };
        });
        assert.deepEqual(layout, { contained: true, stockRight: true, clipped: [] });
        await page.screenshot({
            path: 'qa-out/research-picker/' + width + '-' + height + '-mixed.png',
        });
        await setStock(24, 12, { shield: 3, archer: 3, spear: 3, charger: 3, thrower: 3 });
        assert.equal(await menu.locator('.up-max:visible').count(), 5);
        assert.equal(await stockValue('digits'), '24', 'all max still shows the shared stock');
        await setStock(7, 3, { shield: 0, archer: 0, spear: 0, charger: 0, thrower: 0 });
        await page.evaluate(() => {
            const { economy, loop } = globalThis.Numori;
            const stock = economy.sides[0].inventory;
            stock['1'] += 3;
            stock.add += 2;
            loop.start();
        });
        await page.waitForFunction(
            () =>
                globalThis.document.querySelector('.up-picker [data-unit-choice="shield"]').dataset
                    .ready === 'true',
        );
        await checkCost('shield', 'digits', 10, true);
        await checkCost('shield', 'operators', 5, true);
        await researchPress.move(researchPress.start);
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
                    compactResearchPicker: true,
                    independentCosts: true,
                    maxLevel: true,
                    stableHitboxes: true,
                    capRecharge: true,
                }),
        );
        await page.close();
    }
} finally {
    await browser.close();
}

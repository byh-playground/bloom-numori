import { chooseAiStage } from './title-mode.mjs';
/* Verify that hints consume no battlefield space and leave the battle desk usable.
 * node qa/hint-desk-playwright.mjs http://127.0.0.1:8788/
 * Add --baseline to capture the previous overlay from a reference build.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8788/';
const baseline = process.argv.includes('--baseline');
const captures = process.env.NUMORI_HINT_CAPTURES ?? 'qa-out/hint-desk';
const screens = [
    { name: 'desktop', width: 1440, height: 900, mode: 'free' },
    { name: 'portrait', width: 390, height: 844, mode: 'free', touch: true },
    { name: 'mini', width: 320, height: 700, mode: 'free', touch: true },
    { name: 'landscape', width: 568, height: 320, mode: 'free', touch: true },
    { name: 'mini-multiplication', width: 320, height: 700, mode: 'multiplication', touch: true },
    { name: 'landscape-addition', width: 568, height: 320, mode: 'addition', touch: true },
];

function contains(outer, inner, tolerance = 0.5) {
    return (
        inner.left >= outer.left - tolerance &&
        inner.top >= outer.top - tolerance &&
        inner.right <= outer.right + tolerance &&
        inner.bottom <= outer.bottom + tolerance
    );
}

function intersection(a, b) {
    return (
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
    );
}

function layout(page) {
    return page.evaluate(() => {
        const bounds = (node) => {
            const { left, top, right, bottom } = node.getBoundingClientRect();
            return { left, top, right, bottom };
        };
        const { document } = globalThis;
        const rect = (selector) => bounds(document.querySelector(selector));
        return {
            field: rect('.field'),
            world: rect('#world'),
            map: rect('.nr-map'),
            camera: rect('.nr-camera'),
            altar: rect('.nr-capture-status'),
            score: rect('.ne-score'),
            sheet: rect('.ne-sheet'),
            goal: rect('.ne-goal'),
            deploy: rect('.ne-produce'),
            keypad: Array.from(document.querySelectorAll('.ne-key'), bounds),
        };
    });
}

function hintLayout(page) {
    return page.evaluate(() => {
        const { document } = globalThis;
        const bounds = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
        const clue = document.querySelector('#hintClue');
        const range = document.createRange();
        range.selectNodeContents(clue);
        return {
            box: bounds(document.querySelector('#targetHint').getBoundingClientRect()),
            text: Array.from(range.getClientRects(), bounds),
        };
    });
}

await mkdir(captures, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});

async function check(screen) {
    const { name, width, height, touch, mode } = screen;
    const context = await browser.newContext({
        viewport: { width, height },
        isMobile: !!touch,
        hasTouch: !!touch,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const press = (selector) =>
        touch ? page.locator(selector).tap() : page.locator(selector).click();
    const save = (phase) => page.screenshot({ path: `${captures}/${name}-${phase}.png` });
    const trigger = '#editor [data-act="hint"]';
    const reveal = '#targetHint [data-act="hintReveal"]';
    const close = '#targetHint [data-act="hintClose"]';
    const panel = page.locator('#targetHint');
    const clue = page.locator('#hintClue');
    try {
        await page.goto(new URL('?debug=1&ftue=0&seed=193', origin).href);
        await page.waitForFunction(() => globalThis.Numori?.titleShowcase);
        await page.locator('#titleScreen [data-act="gameStart"]').click();
        await page.locator('[data-act="chooseAi"]').click();
        await chooseAiStage(page, mode);
        await press('#difficulty [data-level="normal"]');
        await page.waitForFunction(() => globalThis.Numori?.world);
        const fixture = await page.evaluate((mode) => {
            const { battle, economy, editor, loop, world } = globalThis.Numori;
            loop.stop();
            const { x, y } = battle.station;
            const regular = globalThis.Battle.types.shield;
            for (const [side, dx, dy] of [
                [0, -44, 14],
                [0, -52, -28],
                [1, 41, -10],
            ]) {
                battle.deployUnit(side, 'shield', regular, x + dx, y + dy, {
                    route: 'supply',
                    waypoint: 3,
                    offset: 0,
                });
            }
            const step = 1 / globalThis.Battle.settings.tickRate;
            battle.step(step);
            const now = performance.now();
            world.resetPresentation({ battle, economy }, now);
            world.supply();
            world.render({ battle, economy }, 0, now);
            const side = economy.sides[0];
            if (mode === 'free') {
                side.inventory = { 4: 1, 5: 1, 6: 1, mul: 2, '=': 3 };
                for (let i = 0; i < 32 && side.targets.summon !== 120; i++)
                    economy.refreshTarget(0);
                editor.refresh();
            }
            const solution = economy.summonHint(0, editor.otherCosts());
            return {
                version: globalThis.NumoriVersion,
                goal: side.targets.summon,
                firstDigit: mode === 'free' ? '4' : solution.args[0].key,
                next: mode === 'free' ? 'mul' : solution.args[1].key,
            };
        }, mode);
        if (baseline) assert.equal(fixture.version, '0.40.0');
        if (mode === 'free') assert.equal(fixture.goal, 120);
        assert.ok(await page.locator('.nr-capture-status:not([hidden])').isVisible());
        const closed = await layout(page);
        await save('closed');

        const fieldAreas = {};
        async function inspect(phase) {
            assert.deepEqual(await layout(page), closed, `${name} ${phase}: layout moved`);
            const { box, text } = await hintLayout(page);
            fieldAreas[phase] = Math.round(intersection(box, closed.field));
            await save(phase);
            if (baseline) {
                if (touch) assert.ok(fieldAreas[phase] > 0, `${name} must reproduce field overlap`);
                return;
            }
            assert.equal(await page.locator('.ne-sheet #targetHint').count(), 1);
            assert.ok(
                contains(closed.sheet, box),
                `${name} ${phase}: hint overflows the formula row`,
            );
            for (const key of ['field', 'world', 'map', 'camera', 'altar']) {
                assert.equal(
                    intersection(box, closed[key]),
                    0,
                    `${name} ${phase}: overlaps ${key}`,
                );
            }
            assert.ok(
                text.length && text.every((line) => contains(box, line)),
                `${name} ${phase}: clipped hint text`,
            );
            assert.equal(await page.locator('.ne-goal').innerText(), String(fixture.goal));
        }

        if (!touch && !baseline) {
            await page.locator(trigger).focus();
            await page.keyboard.press('Enter');
            assert.ok(await page.locator(`${reveal}:focus`).count());
        } else await press(trigger);
        assert.equal(await page.locator(trigger).getAttribute('aria-expanded'), 'true');
        const clueText = (await clue.innerText()).trim();
        assert.ok(clueText && !clueText.includes('='));
        if (mode === 'free') assert.match(clueText, /10의 배수/);
        await inspect('clue');

        if (!touch && !baseline) await page.keyboard.press('Enter');
        else await press(reveal);
        assert.ok((await clue.innerText()).trim().endsWith('= ' + fixture.goal));
        assert.equal(await page.locator(reveal).isVisible(), false);
        await inspect('solution');

        if (!touch && !baseline) {
            assert.ok(await page.locator(`${close}:focus`).count());
            await page.keyboard.press('Escape');
            assert.ok(await page.locator(`${trigger}:focus`).count());
        } else await press(close);
        assert.equal(await panel.isVisible(), false);
        assert.equal(await page.locator(trigger).getAttribute('aria-expanded'), 'false');

        if (!baseline) {
            const ast = () => page.evaluate(() => globalThis.Numori.editor.ast());
            await press(`#editor [data-number="${fixture.firstDigit}"]`);
            const partial = await ast();
            await press(trigger);
            await press(reveal);
            assert.deepEqual(await ast(), partial, `${name}: opening hint changed the draft`);
            const nextAction = mode === 'free' ? 'data-op' : 'data-number';
            await press(`#editor [${nextAction}="${fixture.next}"]`);
            assert.equal(await panel.isVisible(), false, `${name}: editing did not close hint`);
            const saved = await ast();
            assert.deepEqual(saved.args[0], mode === 'free' ? partial : partial.args[0]);
            assert.equal(mode === 'free' ? saved.id : saved.args[1].key, fixture.next);
        }

        assert.deepEqual(errors, [], name);
        console.log(
            'HINT_DESK_' +
                (baseline ? 'BASELINE ' : 'PASS ') +
                JSON.stringify({
                    name,
                    version: fixture.version,
                    goal: fixture.goal,
                    fieldAreas,
                }),
        );
    } finally {
        await context.close();
    }
}

try {
    for (const screen of screens) await check(screen);
} finally {
    await browser.close();
}

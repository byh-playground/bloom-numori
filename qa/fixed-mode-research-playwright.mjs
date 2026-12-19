import { chooseAiStage } from './title-mode.mjs';
// Run against a served build. Pass a v0.41.0 build as the optional second URL for comparison.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pickGesture } from './unit-picker-gesture.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const baseline = process.argv[3];
const captures = process.env.NUMORI_RESEARCH_CAPTURES ?? 'qa-out/fixed-mode-research';
const seed = 193;
const screens = [
    {
        name: 'mini-addition',
        width: 320,
        height: 700,
        mode: 'addition',
        touch: true,
        levels: [1, 3],
    },
    {
        name: 'mini-multiplication',
        width: 320,
        height: 700,
        mode: 'multiplication',
        touch: true,
        levels: [1, 3],
    },
    {
        name: 'landscape-addition',
        width: 568,
        height: 320,
        mode: 'addition',
        touch: true,
        levels: [3],
    },
    {
        name: 'desktop-multiplication',
        width: 1440,
        height: 900,
        mode: 'multiplication',
        levels: [3],
    },
];
const priorTimes = { addition: [3.5, 3.5, 3], multiplication: [4, 4, 3.5] };
const currentTimes = [4, 4, 3];
await mkdir(captures, { recursive: true });

const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const challenge = '#editor.is-research';
const lockedKey = '#editor [data-research-locked]';
const key = (digit) => '#editor [data-number="' + digit + '"]';
const button = '#editor [data-action="produce"]';

function getLayout(page) {
    return page.evaluate(() => {
        const { document } = globalThis;
        const box = (node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height].map((value) => Math.round(value * 10) / 10);
        };
        return {
            field: box(document.querySelector('.field')),
            world: box(document.querySelector('#world')),
            keys: Array.from(document.querySelectorAll('#editor [data-number]'), box),
        };
    });
}

async function visit(address, screen, level, reference, expectedLayout) {
    const { name, width, height, touch, mode } = screen;
    const label = `${name}-lv${level}-${reference ? 'before' : 'after'}`;
    const context = await browser.newContext({
        viewport: { width, height },
        isMobile: !!touch,
        hasTouch: !!touch,
        reducedMotion: 'reduce',
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const press = (selector) =>
            touch ? page.locator(selector).tap() : page.locator(selector).click();
        const capture = (phase) => page.screenshot({ path: `${captures}/${label}-${phase}.png` });
        const getResearch = () => page.evaluate(() => globalThis.Numori.economy.sides[0].research);
        await page.goto(new URL(`?debug=1&ftue=0&seed=${seed}`, address).href);
        await page.waitForFunction(() => globalThis.Numori?.titleShowcase);
        await press('#titleScreen [data-act="gameStart"]');
        await press('[data-act="chooseAi"]');
        await chooseAiStage(page, mode);
        await press('#difficulty [data-level="normal"]');
        await page.waitForFunction(() => globalThis.Numori?.world);
        await page.evaluate((level) => {
            const { battle, economy, editor, loop } = globalThis.Numori;
            loop.stop();
            const { inventory } = economy.sides[0];
            for (const key of [
                ...globalThis.MathCore.numbers,
                ...Object.keys(globalThis.MathCore.ops),
            ])
                inventory[key] = 100;
            battle.researchLevels[0].shield = level - 1;
            editor.refresh();
        }, level);

        await press(key('2'));
        const originalDraft = await page.locator('.ne-expression').innerText();
        await pickGesture(page, '#researchOpen', 'shield');
        await page.locator(challenge).waitFor();
        const first = await getResearch();
        assert.equal(first.level, level);
        const layout = await getLayout(page);
        assert.equal(layout.keys.length, 9);
        if (expectedLayout) assert.deepEqual(layout, expectedLayout, `${name}: layout changed`);

        const locksPerQuestion = [];
        let savedRestricted = false;
        for (let index = 0; index < 3; index++) {
            const { question, correct } = await getResearch();
            assert.equal(correct, index);
            const locked = question.blockedDigits ?? [];
            locksPerQuestion.push(locked.length);
            assert.deepEqual(await getLayout(page), layout, `${name}: research layout shifts`);
            const lockView = await page
                .locator(lockedKey)
                .evaluateAll((keys) => keys.map((key) => key.dataset.number).sort());
            assert.deepEqual(lockView, locked.slice().sort());
            const time = (reference ? priorTimes[mode] : currentTimes)[level - 1];
            assert.equal(
                await page.locator('.ne-equals-label').innerText(),
                `${time.toFixed(1)}초`,
            );

            if (index === 0) await capture('first');
            if (locked.length) {
                const digit = locked[0];
                const unavailable = page.locator(key(digit));
                assert.ok(await unavailable.isDisabled());
                assert.match(await unavailable.getAttribute('aria-label'), /연구.*잠김/);
                const empty = await page.locator('.ne-expression').innerText();
                if (touch) {
                    const { x, y, width, height } = await unavailable.boundingBox();
                    await page.touchscreen.tap(x + width / 2, y + height / 2);
                }
                await page.keyboard.press(digit);
                assert.equal(await page.locator('.ne-expression').innerText(), empty);
                if (!savedRestricted) {
                    await capture('restricted');
                    savedRestricted = true;
                }
            }

            for (const { key: digit } of question.witness.args) {
                assert.equal(await page.locator(key(digit)).isDisabled(), false);
                await press(key(digit));
            }
            assert.equal(await page.locator('.ne-correct-mark').isVisible(), true);
            await press(button);
            await page.waitForFunction((step) => {
                const current = globalThis.Numori.economy.sides[0].research;
                return step === 2 ? current === null : current?.correct === step + 1;
            }, index);
            if (index < 2) {
                await page.locator(`${button}:disabled`).waitFor();
            }
        }

        if (reference && mode === 'addition') {
            assert.deepEqual(locksPerQuestion, [level, level, level]);
        } else if (reference || (mode === 'multiplication' && level > 1)) {
            assert.deepEqual(locksPerQuestion.slice().sort(), level === 3 ? [0, 1, 1] : [0, 0, 1]);
        } else if (level === 1) {
            assert.deepEqual(locksPerQuestion, [0, 0, 0]);
        } else {
            assert.ok(locksPerQuestion.every((count) => count <= 2));
            assert.ok(locksPerQuestion.some((count) => count > 0));
        }
        assert.equal(await page.locator(lockedKey).count(), 0);
        assert.equal(await page.locator('.ne-expression').innerText(), originalDraft);
        const actualLevel = await page.evaluate(
            () => globalThis.Numori.battle.researchLevels[0].shield,
        );
        assert.equal(actualLevel, level);

        await pickGesture(page, '#researchOpen', 'spear');
        await page.locator('#researchOpen[aria-label="연구 취소"]:enabled').waitFor();
        await capture('cancel-ready');
        await page.keyboard.press('Escape');
        await page.locator(challenge).waitFor({ state: 'hidden' });
        assert.equal(await page.locator(lockedKey).count(), 0);
        assert.equal(await page.locator(key('2')).isDisabled(), false);
        assert.equal(await page.locator('.ne-expression').innerText(), originalDraft);
        assert.deepEqual(errors, []);
        console.log(`RESEARCH_PASS ${label} ${locksPerQuestion.join(',')} @${first.deadlineMs}ms`);
        return layout;
    } finally {
        await context.close();
    }
}

try {
    for (const screen of screens) {
        for (const level of screen.levels) {
            const before = baseline ? await visit(baseline, screen, level, true) : undefined;
            await visit(origin, screen, level, false, before);
        }
    }
} finally {
    await browser.close();
}

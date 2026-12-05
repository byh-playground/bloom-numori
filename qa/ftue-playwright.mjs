/* Real first-time flow: a match is learned by three user actions, never Next.
 * Run against static source: node qa/ftue-playwright.mjs http://127.0.0.1:8765/ */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { pickGesture, prepareGesture, pressGesture } from './unit-picker-gesture.mjs';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const captures = process.env.NUMORI_FTUE_CAPTURES ?? 'qa-out/ftue';
await mkdir(captures, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const cases = [
    { name: 'pc', viewport: { width: 1440, height: 900 } },
    { name: 'mobile-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'mobile-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];

async function startAI(page) {
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
}

async function test(view) {
    const context = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(new URL('?debug=1&seed=193&ftue=1', origin).href, {
        waitUntil: 'domcontentloaded',
    });
    await startAI(page);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.researchPractice), false);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.researchDuration(1)), 5000);
    const banner = page.locator('#guide');
    assert.equal(await banner.isVisible(), true, view.name + ': first AI match must guide once');
    assert.equal(await banner.getAttribute('data-step'), 'start');
    assert.match(await banner.innerText(), /목표/);
    assert.equal((await page.locator('.ne-goal').textContent()).trim(), '32');
    assert.equal(
        await page.locator('[data-act="guideNext"]').count(),
        0,
        'Next cannot skip interaction',
    );

    const guideBox = await banner.boundingBox();
    const deskBox = await page.locator('#editor').boundingBox();
    assert.ok(guideBox && deskBox);
    assert.ok(
        guideBox.y + guideBox.height <= deskBox.y + 1 ||
            deskBox.y + deskBox.height <= guideBox.y + 1 ||
            guideBox.x + guideBox.width <= deskBox.x + 1 ||
            deskBox.x + deskBox.width <= guideBox.x + 1,
        view.name + ': onboarding covers keypad',
    );
    const firstKey = await page.locator('.ne-key.is-ftue-suggested').count();
    assert.equal(firstKey, 1, view.name + ': suggested starting digit must be visible');

    await page.screenshot({ path: captures + '/' + view.name + '-start.png' });
    await pickGesture(page, '#gameScreen [data-action="produce"]', 'spear');
    assert.equal(await banner.getAttribute('data-step'), 'start');
    await page.locator('#gameScreen [data-number="8"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'solve');
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue-need'), 'operator');
    await page.locator('#gameScreen [data-op="mul"]').click();
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue-need'), 'number');
    await page.locator('#gameScreen [data-number="3"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'solve', 'wrong formula must not advance');
    assert.equal(await page.locator('[data-action="produce"]').getAttribute('data-mode'), 'select');
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 0);

    // Last-digit replacement corrects a near miss without entering the formula bank.
    await page.locator('#gameScreen [data-number="4"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'launch');
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue'), 'launch');
    assert.equal(await page.locator('#gameScreen [data-action="produce"]').isEnabled(), true);
    assert.equal(await page.locator('.ne-bank').count(), 0);
    await page.screenshot({ path: captures + '/' + view.name + '-ready.png' });

    assert.match(await banner.innerText(), /전선/);
    await page.locator('#gameScreen [data-action="produce"]').click();
    assert.equal(await banner.getAttribute('data-step'), 'marching');
    assert.match(await banner.innerText(), /창병 24마리 · 중앙 다리 · 이동 중/);
    assert.doesNotMatch(await banner.innerText(), /조합/);
    const produced = await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced);
    assert.equal(produced, 24, 'first production must use authoritative equation reward');
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.byType.spear),
        24,
    );
    const seen = await page.evaluate(() => localStorage.getItem('numori.first-deployment.v3'));
    assert.equal(seen, 'done', 'successful launch should persist onboarding completion');
    await page.locator('#frontStatus:not([hidden])').waitFor();
    await page.screenshot({ path: captures + '/' + view.name + '-marching.png' });
    await page.locator('#guide[data-step="success"]').waitFor({ timeout: 15000 });
    assert.match(await banner.innerText(), /중앙 다리 · 첫 교전/);
    assert.match(await banner.innerText(), /조합/);
    await page.screenshot({ path: captures + '/' + view.name + '-success.png' });

    // The celebration disappears automatically; gameplay never waits for a click.
    await banner.waitFor({ state: 'hidden', timeout: 8000 });
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue'), null);
    assert.ok(await page.locator('#gameScreen [data-number="8"]').isEnabled());
    assert.deepEqual(errors, [], view.name + ': browser errors');
    console.log(
        'FTUE_PASS ' +
            JSON.stringify({
                view: view.name,
                produced,
                wrongAnswerBlocked: true,
                saved: true,
                firstKey,
                guideOverlapsDesk: false,
            }),
    );
    await context.close();
}

async function tutorialResearch(view) {
    const context = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(new URL('?debug=1&seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    await page.locator('#titleScreen [data-act="tutorial"]').click();
    const banner = page.locator('#guide');
    await banner.waitFor();
    await page.waitForFunction(() => globalThis.Numori?.loop);
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.researchPractice), true);
    const key = (n) => page.locator('#editor [data-number="' + n + '"]');
    const op = (id) => page.locator('#editor [data-op="' + id + '"]');
    const submit = page.locator('#editor [data-action="produce"]');
    await pickGesture(page, '#editor [data-action="produce"]', 'shield');
    await key(8).click();
    await op('mul').click();
    await key(4).click();
    await submit.click();
    await page.locator('#guide[data-step="research-ready"]').waitFor();
    await page.waitForFunction(() => {
        const { economy, editor } = globalThis.Numori;
        return economy.researchCost(0, 'shield', editor.reservations()).affordable;
    });
    assert.match(await banner.innerText(), /5초/);
    assert.ok(await page.locator('#researchOpen.is-ftue-suggested').count());
    assert.equal(await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced), 15);
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.researchLevels[0].shield), 0);
    assert.deepEqual(
        await page.evaluate(() =>
            [1, 2, 3].map((lv) => globalThis.Numori.economy.researchDuration(lv)),
        ),
        [5000, 5000, 4000],
    );
    const prompt = async () => page.evaluate(() => globalThis.Numori.economy.sides[0].research);
    const beginResearch = async () => {
        await page.waitForFunction(() => {
            const { economy, editor } = globalThis.Numori;
            return economy.researchCost(0, 'shield', editor.reservations()).affordable;
        });
        const press = await pressGesture(page, '#researchOpen');
        const card = page.locator(
            '.up-picker[data-mode="research"]:not([hidden]) [data-unit-choice="shield"]',
        );
        await card.waitFor();
        assert.ok(await card.evaluate((node) => node.classList.contains('is-ftue-suggested')));
        await page.screenshot({ path: captures + '/' + view.name + '-research-picker.png' });
        await press.move(await press.center('.up-picker [data-unit-choice="shield"]'));
        await page
            .locator('.up-picker [data-unit-choice="shield"][data-selected="true"]')
            .waitFor();
        await press.finish();
        await page.locator('#guide[data-step="research-solve"]').waitFor();
        const time = await page.evaluate(() => {
            const { economy } = globalThis.Numori;
            return economy.sides[0].research.deadlineMs - Math.round(economy.time * 1000);
        });
        assert.ok(time <= 5000 && time >= 3000);
    };
    await beginResearch();
    if (view.name === 'pc') {
        // A deliberately wrong answer uses real failure/consumption, and the coach retries.
        await key(1).click();
        await submit.click();
        await page.locator('#guide[data-step="research-ready"]').waitFor();
        assert.match(await banner.innerText(), /오답/);
        assert.equal(
            await page.evaluate(() => globalThis.Numori.battle.researchLevels[0].shield),
            0,
        );
        await beginResearch();
    }
    const tickBefore = await page.evaluate(() => globalThis.Numori.battle.tick);
    for (let step = 0; step < 3; step++) {
        const r = await prompt();
        assert.equal(r.correct, step);
        assert.match(await banner.innerText(), new RegExp(step + 1 + '/3'));
        assert.equal(await page.locator('#editor .ne-key.is-ftue-suggested').count(), 1);
        const witness = r.question.witness;
        await key(witness.args[0].key).click();
        assert.ok(
            await op(witness.id).evaluate((node) => node.classList.contains('is-ftue-suggested')),
        );
        await op(witness.id).click();
        assert.ok(
            await key(witness.args[1].key).evaluate((node) =>
                node.classList.contains('is-ftue-suggested'),
            ),
        );
        await key(witness.args[1].key).click();
        await page.locator('#guide[data-step="research-submit"]').waitFor();
        assert.equal(await page.locator('.ne-reference').isVisible(), true);
        assert.match(await page.locator('.ne-reference').textContent(), /추천 /);
        assert.ok(await submit.evaluate((node) => node.classList.contains('is-ftue-suggested')));
        assert.equal(
            await page.evaluate(() => globalThis.Numori.battle.researchLevels[0].shield),
            0,
        );
        if (step === 0) {
            const g = await banner.boundingBox();
            const d = await page.locator('#editor').boundingBox();
            assert.ok(
                g.x + g.width <= d.x + 1 ||
                    g.y + g.height <= d.y + 1 ||
                    d.x + d.width <= g.x + 1 ||
                    d.y + d.height <= g.y + 1,
            );
            await page.screenshot({ path: captures + '/' + view.name + '-research-submit.png' });
        }
        await submit.click();
        if (step < 2) {
            await page.waitForFunction(
                (n) => globalThis.Numori.economy.sides[0].research?.correct === n,
                step + 1,
            );
            assert.equal(await page.locator('.ne-reference').isVisible(), false);
        }
    }
    await page.locator('#guide[data-step="combo-solve"]').waitFor();
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.researchLevels[0].shield), 1);
    assert.match(await banner.innerText(), /조합 준비/);
    const snapshot = () =>
        page.evaluate(() => {
            const { economy } = globalThis.Numori;
            const s = economy.sides[0];
            return {
                spent: s.stats.spent['='] ?? 0,
                held: s.held.length,
                combinations: s.stats.combinations,
                pending: s.pendingCombinations.length,
                special: globalThis.Battle.specialKeys.reduce(
                    (sum, type) => sum + (s.stats.byType[type] || 0),
                    0,
                ),
            };
        });
    const beforeCombo = await snapshot();
    const solveCombo = async (targetStage) => {
        for (let step = 0; step < 12; step++) {
            const stage = await banner.getAttribute('data-step');
            if (stage === targetStage) return;
            if (stage === 'combo-charge') {
                await page.locator('#guide[data-step="combo-launch"]').waitFor({ timeout: 10000 });
                return;
            }
            assert.equal(stage, 'combo-solve');
            const next = page.locator('#editor .ne-key.is-ftue-suggested');
            await next.waitFor();
            await next.click();
            await page.waitForTimeout(160);
        }
        assert.fail('combination hint did not reach ' + targetStage);
    };
    await solveCombo('combo-hold');
    await page.locator('#guide[data-step="combo-hold"]').waitFor();
    assert.match(await banner.innerText(), /등호는 쓰지 않아요/);
    const hold = page.locator('#editor [data-action="produce"]');
    assert.ok(await hold.evaluate((node) => node.classList.contains('is-ftue-suggested')));
    await page.screenshot({ path: captures + '/' + view.name + '-combo-prepare.png' });
    await prepareGesture(page, true, false, captures + '/' + view.name + '-combo-snap.png');
    await page.waitForFunction(() => globalThis.Numori.economy.sides[0].held.length === 1);
    const prepared = await snapshot();
    assert.equal(prepared.spent, beforeCombo.spent, 'preparation spends no equals');
    assert.equal(prepared.special, 0);
    await page.locator('#guide[data-step="combo-solve"]').waitFor();
    await pickGesture(page, '#editor [data-action="produce"]', 'archer');
    await solveCombo('combo-launch');
    await page.locator('#guide[data-step="combo-launch"]').waitFor();
    assert.match(await banner.innerText(), /등호 1개/);
    assert.match(await submit.innerText(), /조합 출격/);
    await page.screenshot({ path: captures + '/' + view.name + '-combo-launch.png' });
    await submit.click();
    await page.locator('#guide[data-step="success"]').waitFor();
    const combined = await snapshot();
    assert.equal(combined.spent, beforeCombo.spent + 1, 'two materials spend one equals');
    assert.equal(combined.held, 0);
    assert.equal(combined.pending, 0);
    assert.equal(combined.combinations, beforeCombo.combinations + 1);
    assert.ok(combined.special >= 2 && combined.special <= 6);
    const special = await page.evaluate(() => {
        const { ftue, battle } = globalThis.Numori;
        return {
            type: ftue.combinationType,
            count: battle.units.filter(
                (unit) => unit.side === 0 && unit.type === ftue.combinationType,
            ).length,
        };
    });
    assert.ok(special.type && special.count === combined.special, 'real special units deployed');
    assert.match(await banner.innerText(), /조합 완료|출격/);
    assert.ok((await page.evaluate(() => globalThis.Numori.battle.tick)) >= tickBefore);
    assert.equal(await page.evaluate(() => globalThis.Numori.ftue.lessonDone), true);
    assert.equal(
        await page.evaluate(() => globalThis.Numori.economy.sides[0].researchResult.success),
        true,
    );
    assert.equal(
        await page.evaluate(() => localStorage.getItem('numori.first-deployment.v3')),
        'done',
    );
    await page.screenshot({ path: captures + '/' + view.name + '-research-success.png' });
    await banner.waitFor({ state: 'hidden', timeout: 8000 });
    assert.deepEqual(errors, []);
    console.log(
        'RESEARCH_FTUE_PASS ' +
            JSON.stringify({
                view: view.name,
                level: 1,
                threeRealAnswers: true,
                combination: special,
                equalsSpent: combined.spent - beforeCombo.spent,
                practiceClock: 5,
                retry: view.name === 'pc',
                highlighted: true,
            }),
    );
    await context.close();
}

async function skipAndReplay() {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(new URL('?debug=1&seed=193&ftue=1', origin).href, {
        waitUntil: 'domcontentloaded',
    });
    await startAI(page);
    assert.equal(await page.locator('#guide').isVisible(), true);
    await page.locator('#guide [data-act="guideEnd"]').click();
    assert.equal(await page.locator('#guide').isVisible(), false);
    assert.equal(
        await page.evaluate(() => localStorage.getItem('numori.first-deployment.v3')),
        'done',
    );

    // The first-time banner stays absent on a normal second AI match.
    await page.goto(new URL('?seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    await startAI(page);
    assert.equal(await page.locator('#guide').isVisible(), false);

    // The deliberate tutorial button still replays the same learn-by-doing steps.
    await page.locator('#gameScreen [data-act="menu"]').click();
    await page.locator('#modal [data-menu-section="match"] summary').click();
    await page.locator('#modal [data-act="leave"]').click();
    await page.locator('#titleScreen [data-act="tutorial"]').click();
    await page.locator('#guide:not([hidden])').waitFor({ timeout: 30000 });
    assert.equal(await page.locator('#guide').getAttribute('data-step'), 'start');
    await page.locator('#guide [data-act="guideEnd"]').click();
    assert.equal(await page.locator('#guide').isVisible(), false);
    console.log(
        'FTUE_PASS ' +
            JSON.stringify({
                view: 'persistence',
                skip: true,
                returningPlayer: true,
                replay: true,
            }),
    );
    await context.close();
}

try {
    for (const view of cases) await test(view);
    for (const view of cases) await tutorialResearch(view);
    await skipAndReplay();
} finally {
    await browser.close();
}

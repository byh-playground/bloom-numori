/* Reusable campaign first-learning acceptance: concept practice, real production,
 * assist pause, persistence and responsive field area. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const baseline = process.env.NUMORI_FTUE_BASELINE;
const capture = process.env.NUMORI_FTUE_CAPTURES ?? 'qa-out/campaign-ftue';
await mkdir(capture, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const screens = [
    { width: 320, height: 700 },
    { width: 390, height: 844 },
    { width: 780, height: 360 },
    { width: 1440, height: 900 },
];
const saveKey = 'numori.learning.coach.v1';
async function pageFor(address, viewport, xp = 0, mockSpeech = false) {
    const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
        hasTouch: viewport.width < 1000,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(
        ({ xp, mockSpeech }) => {
            localStorage.setItem(
                'numori.campaign.progress.v3',
                JSON.stringify({ xp, cleared: [] }),
            );
            if (mockSpeech && globalThis.speechSynthesis) {
                globalThis.spoken = [];
                globalThis.speechSynthesis.speak = (utterance) =>
                    globalThis.spoken.push({ text: utterance.text, lang: utterance.lang });
                globalThis.speechSynthesis.cancel = () => {};
            }
        },
        { xp, mockSpeech },
    );
    await page.goto(new URL('?debug=1&seed=193', address).href, { waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="campaign"]').click();
    return { context, page, errors };
}
async function enter(page, stage, skip = true) {
    await page.locator('#modal [data-stage="' + stage + '"]').click();
    const practice = page.locator('.kc-lesson');
    if (skip && (await practice.count())) await practice.locator('[data-coach="skip"]').click();
    if (skip) await page.locator('#gameScreen.kids-mode .kids-editor').waitFor({ timeout: 30000 });
}
async function fieldSize(page) {
    return page.locator('#gameScreen .field').boundingBox();
}
async function sample(page) {
    return page.evaluate(() => {
        const { economy, battle, learning } = globalThis.Numori;
        const s = economy.sides[0];
        return {
            goal: s.targets.summon,
            a: s.summonWitness.args[0].key,
            b: s.summonWitness.args[1].key,
            tick: battle.tick,
            xp: learning.profile.xp,
            hits: s.stats.hits,
        };
    });
}
const key = (page, n) => page.locator('.ki-numbers [data-number="' + n + '"]');
const answer = async (page, s) => {
    await page.locator('.ki-equation [data-slot="0"]').click();
    await key(page, s.a).click();
    await page.locator('.ki-equation [data-slot="1"]').click();
    await key(page, s.b).click();
};
const state = (page) => page.locator('.kids-editor');
try {
    for (const viewport of screens) {
        const label = viewport.width + 'x' + viewport.height;
        let before;
        if (baseline) {
            const old = await pageFor(baseline, viewport);
            await enter(old.page, 1);
            before = await fieldSize(old.page);
            await old.page.screenshot({
                type: 'jpeg',
                quality: 60,
                path: capture + '/' + label + '-before.jpg',
            });
            assert.deepEqual(old.errors, []);
            await old.context.close();
        }
        const { context, page, errors } = await pageFor(url, viewport, 0, true);
        await enter(page, 1, false);
        await page.locator('.kc-lesson').waitFor();
        assert.equal(await page.locator('.kc-progress i').count(), 6);
        assert.equal(await page.locator('[data-coach="next"]').isDisabled(), true);
        assert.ok(await page.evaluate(() => !globalThis.Numori.battle));
        await page.screenshot({
            type: 'jpeg',
            quality: 60,
            path: capture + '/' + label + '-practice.jpg',
        });
        if (viewport.width === 390) {
            const tokens = page.locator('.kc-count-token');
            assert.equal(await tokens.count(), 3);
            await tokens.nth(0).click();
            await tokens.nth(0).click();
            await tokens.nth(1).click();
            assert.equal(await page.locator('.kc-count-token[aria-pressed="true"]').count(), 2);
            assert.deepEqual(await tokens.locator('.kc-count-label').allTextContents(), [
                '1',
                '2',
                '',
            ]);
            await page.locator('[data-coach-number="2"]').click();
            assert.equal(await page.locator('[data-coach="next"]').isDisabled(), true);
            for (const n of [3, 4, 0, 7, 5, 3]) {
                await page.locator('[data-coach-number="' + n + '"]').click();
                assert.equal(await page.locator('[data-coach="next"]').isEnabled(), true);
                await page.locator('[data-coach="next"]').click();
            }
        } else await page.locator('[data-coach="skip"]').click();
        await state(page).waitFor({ timeout: 30000 });
        const s = await sample(page);
        assert.ok(s.goal <= 5, 'entry target should be small');
        assert.equal(s.xp, 0);
        assert.equal(s.hits, 0);
        assert.equal(await page.locator('.ki-numbers .is-suggested').count(), 0);
        assert.equal(await key(page, 3).locator('.kc-key-dots i').count(), 3);
        const after = await fieldSize(page);
        if (before) {
            assert.ok(
                after.width >= before.width - 2 && after.height >= before.height - 4,
                'field shrank: ' + JSON.stringify({ before, after }),
            );
        }
        await page.screenshot({
            type: 'jpeg',
            quality: 60,
            path: capture + '/' + label + '-after.jpg',
        });
        const wrongDigit = await page.evaluate((s) => {
            const side = globalThis.Numori.economy.sides[0];
            return globalThis.MathCore.numbers.find(
                (n) => n !== s.b && (side.inventory[n] || 0) > Number(n === s.a),
            );
        }, s);
        assert.ok(wrongDigit);
        await key(page, s.a).click();
        await key(page, wrongDigit).click();
        assert.equal(await state(page).getAttribute('data-answer-state'), 'wrong');
        assert.equal(await page.locator('.ki-example .kc-model').count(), 1);
        assert.equal(await page.locator('.ki-numbers .is-suggested').count(), 0);
        await page.locator('[data-action="hint"]').click();
        assert.equal(await state(page).getAttribute('data-hint-level'), '1');
        assert.equal(await state(page).getAttribute('data-learning-hold'), 'true');
        assert.equal(await page.locator('.ki-numbers .is-suggested').count(), 0);
        const tick = (await sample(page)).tick;
        await page.waitForTimeout(350);
        assert.equal((await sample(page)).tick, tick);
        await page.locator('[data-action="hint"]').click();
        assert.equal(await state(page).getAttribute('data-hint-level'), '2');
        assert.equal(await page.locator('.ki-numbers .is-suggested').count(), 0);
        await page.locator('[data-action="hint"]').click();
        assert.equal(await page.locator('.ki-numbers .is-suggested').count(), 1);
        await page.screenshot({
            type: 'jpeg',
            quality: 60,
            path: capture + '/' + label + '-hint.jpg',
        });
        await answer(page, s);
        assert.equal(await state(page).getAttribute('data-answer-state'), 'correct');
        assert.equal(await state(page).getAttribute('data-learning-hold'), 'false');
        await page.locator('.ki-produce').click();
        await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.hits === 1);
        const counts = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey);
        assert.equal(counts.results[1].assisted, 1);
        assert.ok(counts.seen.includes(1));
        const next = await sample(page);
        await page.locator('[data-action="hint"]').click();
        assert.equal(await state(page).getAttribute('data-learning-hold'), 'true');
        const afterWave = (await sample(page)).tick;
        await page.waitForTimeout(350);
        assert.equal((await sample(page)).tick, afterWave);
        await page.locator('[data-action="resume"]').click();
        await page.waitForFunction((t) => globalThis.Numori.battle.tick > t, afterWave);
        await answer(page, next);
        await page.locator('.ki-produce').click();
        await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.hits === 2);
        const third = await sample(page);
        await answer(page, third);
        await page.locator('.ki-produce').click();
        await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.hits === 3);
        const totals = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey);
        assert.equal(totals.results[1].assisted, 2);
        assert.equal(totals.results[1].independent, 1);
        if (viewport.width === 390) {
            const spoken = await page.evaluate(() => globalThis.spoken ?? []);
            assert.ok(spoken.some((s) => s.lang === 'ko-KR' && s.text.includes('친구')));
        }
        assert.deepEqual(errors, []);
        console.log(
            'COACH_PASS',
            JSON.stringify({ label, before, after, totals: totals.results[1] }),
        );
        await context.close();
    }
    for (const [stage, correctChoices] of [
        [2, [3, 0]],
        [4, [6, 6]],
        [5, [3, 2]],
    ]) {
        const { context, page, errors } = await pageFor(
            url,
            { width: 390, height: 844 },
            (stage - 1) * 150,
        );
        await enter(page, stage, false);
        for (const n of correctChoices) {
            await page.locator('[data-coach-number="' + n + '"]').click();
            await page.locator('[data-coach="next"]').click();
        }
        await state(page).waitFor({ timeout: 30000 });
        assert.equal((await sample(page)).xp, (stage - 1) * 150);
        assert.equal(await state(page).getAttribute('data-stage'), String(stage));
        assert.deepEqual(errors, []);
        console.log('COACH_PASS lesson', stage);
        await context.close();
    }
    const { context, page, errors } = await pageFor(url, { width: 390, height: 844 });
    await enter(page, 1, false);
    await page.locator('#modal header button').click();
    await page.locator('#modal .learning-stage').first().waitFor();
    await enter(page, 1, false);
    await page.locator('.kc-lesson').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('COACH_PASS practice close and re-entry');
} finally {
    await browser.close();
}

/* Browser acceptance: actual guided input, exact deployment, persistence and responsive layouts. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const capture = process.env.NUMORI_ADULT_CAPTURES ?? 'qa-out/adult';
await mkdir(capture, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const screens = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'portrait390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'portrait320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    { name: 'landscape780', viewport: { width: 780, height: 360 }, isMobile: true, hasTouch: true },
];

async function campaignTransition(screen) {
    const { name, ...options } = screen;
    const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(new URL('?debug=1&seed=193', url).href, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() =>
        localStorage.setItem(
            'numori.campaign.progress.v3',
            JSON.stringify({ xp: 1049, cleared: [] }),
        ),
    );
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="campaign"]').click();
    assert.equal(await page.locator('#modal .learning-stage').count(), 21);
    assert.equal(await page.locator('#modal .learning-stage:enabled').count(), 7);
    assert.equal(await page.locator('#modal [data-stage="8"]').isDisabled(), true);
    await page.locator('#modal [data-stage="7"]').click();
    await page.locator('#gameScreen .kids-editor').waitFor();
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
        battle.damage(battle.bases[1], battle.bases[0], 1e6, 0);
    });
    await page.locator('.learning-result').waitFor();
    assert.match(await page.locator('.learning-result').textContent(), /Lv.8/);
    await page.locator('#modal [data-act="nextStage"]').click();
    await page.locator('#gameScreen.free-campaign .numori-editor').waitFor();
    assert.ok(await page.locator('#campaignHud').isVisible());
    assert.equal(await page.locator('.ne-basic-operators [data-op]').count(), 4);
    assert.equal(await page.locator('.kids-editor').count(), 0);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.stage), 8);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.xp), 1199);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.levelXp), 1050);
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.layout.activeRoutes.length), 3);
    assert.ok(await page.evaluate(() => globalThis.Numori.economy.sides[0].targets.summon >= 12));
    await page.screenshot({ path: capture + '/' + name + '-stage8-start.png' });
    for (let i = 0; i < 10; i++) {
        const suggested = page.locator('#editor .is-ftue-suggested');
        assert.equal(await suggested.count(), 1, 'guided step ' + i);
        if ((await suggested.getAttribute('data-action')) === 'produce') break;
        await suggested.click();
    }
    assert.equal(await page.locator('#gameScreen').getAttribute('data-ftue'), 'launch');
    const expected = await page.evaluate(() => {
        const econ = globalThis.Numori.economy;
        const p = econ.preview(0, 'summon', econ.sides[0].summonWitness);
        return econ.config.baseBatch[p.unitType] * econ.config.troopMultiplier;
    });
    await page.locator('.ne-produce').click();
    await page.waitForFunction(
        (n) => globalThis.Numori.economy.sides[0].stats.produced === n,
        expected,
    );
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.xp), 1199);
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        battle.spawn(1, 'archer', 1);
        battle.damage(
            battle.units.find((unit) => unit.side === 1 && unit.hp > 0),
            battle.bases[0],
            1e6,
            0,
        );
    });
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.progress.level), 8);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.levelXp), 1051);
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
        battle.damage(battle.towers[1].upper, battle.bases[0], 1e6, 0);
        battle.damage(battle.towers[1].supply, battle.bases[0], 1e6, 0);
    });
    await page.waitForFunction(
        () => globalThis.document.querySelector('#campaignHud')?.dataset.level === '9',
    );
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.stage), 8);
    assert.equal(await page.locator('#campaignHud small').textContent(), '다음 단계 해금');
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        battle.damage(battle.bases[1], battle.bases[0], 1e6, 0);
    });
    await page.locator('.learning-result').waitFor();
    await page.locator('#modal [data-act="nextStage"]').click();
    await page.locator('#gameScreen.adult-mode .adult-editor').waitFor();
    assert.equal(await page.locator('.adult-editor').getAttribute('data-stage'), '9');
    assert.equal(await page.locator('.adult-editor').getAttribute('data-op'), 'pow');
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.xp), 1450);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.levelXp), 1200);
    assert.equal(await page.locator('#campaignHud').isVisible(), false);
    await page.locator('[data-act="menu"]').click();
    await page.locator('#modal [data-menu-section="match"] summary').click();
    await page.locator('#modal [data-act="stages"]').click();
    assert.match(await page.locator('#modal [data-stage="7"]').textContent(), /클리어/);
    assert.match(await page.locator('#modal [data-stage="8"]').textContent(), /클리어/);
    assert.equal(await page.locator('#modal .learning-stage:enabled').count(), 9);
    await page.locator('#modal [data-stage="1"]').click();
    await page.locator('#gameScreen.kids-mode .kids-editor').waitFor();
    assert.equal(await page.locator('.kids-editor').getAttribute('data-stage'), '1');
    assert.equal(await page.locator('.ki-lv').textContent(), 'Lv.9');
    assert.equal(await page.locator('.ki-xp-text').textContent(), '재도전 · 누적 XP');
    assert.equal(await page.evaluate(() => globalThis.Numori.battle.layout.activeRoutes.length), 1);
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
        battle.damage(battle.bases[1], battle.bases[0], 1e6, 0);
    });
    await page.locator('.learning-result').waitFor();
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.xp), 1600);
    assert.equal(await page.evaluate(() => globalThis.Numori.learning.profile.levelXp), 1200);
    // Reload verifies the actual durable profile, not only the in-memory result.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('[data-act="campaign"]').click();
    assert.equal(await page.locator('#modal .learning-stage:enabled').count(), 9);
    assert.equal(await page.locator('#modal [data-stage="10"]').isDisabled(), true);
    assert.equal(
        await page.evaluate(
            () => JSON.parse(localStorage.getItem('numori.campaign.progress.v3')).levelXp,
        ),
        1200,
    );
    assert.deepEqual(errors, []);
    console.log('CAMPAIGN_TRANSITION_PASS', name);
    await context.close();
}
try {
    await campaignTransition(screens[0]);
    await campaignTransition(screens[3]);
    for (let level = 9; level <= 21; level++) {
        const screen = screens[(level - 1) % screens.length];
        const { name, ...options } = screen;
        const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(new URL('?debug=1&seed=193', url).href, { waitUntil: 'domcontentloaded' });
        const xp = (level - 1) * 150;
        await page.evaluate(
            (value) =>
                localStorage.setItem(
                    'numori.campaign.progress.v3',
                    JSON.stringify({ xp: value, cleared: [] }),
                ),
            xp,
        );
        await openTitleModes(page);
        await page.locator('#titleScreen [data-act="campaign"]').click();
        await page.locator('#modal [data-stage="' + level + '"]').waitFor();
        assert.equal(await page.locator('#modal .learning-stage:enabled').count(), level);
        await page.locator('#modal [data-stage="' + level + '"]').click();
        const editor = page.locator('#gameScreen.adult-mode .adult-editor');
        await editor.waitFor({ timeout: 30000 });
        const state = await page.evaluate(() => {
            const s = globalThis.Numori.economy.sides[0];
            return {
                xp: globalThis.Numori.learning.profile.xp,
                level: s.kidStage,
                a: String(s.adultQuestion.a),
                b: String(s.adultQuestion.b),
                target: s.adultQuestion.target.text,
                kind: s.adultQuestion.target.kind,
                op: s.adultQuestion.op,
                form: s.adultQuestion.form ?? '',
                fixed: s.adultQuestion.fixed,
                lanes: globalThis.Numori.battle.layout.activeRoutes.length,
                towers: globalThis.Numori.battle.towers.map((side) => Object.keys(side).length),
                station: Boolean(globalThis.Numori.battle.station),
            };
        });
        assert.equal(state.level, level);
        assert.equal(state.xp, xp);
        const lanes = 3;
        assert.equal(state.lanes, lanes);
        assert.deepEqual(state.towers, [lanes, lanes]);
        assert.equal(state.station, lanes === 3);
        if (level === 9) assert.equal(await editor.getAttribute('data-op'), 'pow');
        assert.equal(await editor.locator('[data-slot]').count(), 2);
        if (state.op === 'root') {
            assert.equal(await editor.locator('.ki-radical .ki-digit-pair [data-slot]').count(), 2);
        }
        if (state.op === 'log') {
            assert.ok(
                [2, 3].includes(state.form === 'two-digit' ? state.fixed[0] : Number(state.a)),
            );
            assert.ok(Number(state.target) >= 2);
            if (state.form === 'two-digit') {
                assert.equal(await editor.locator('.ki-digit-pair [data-slot]').count(), 2);
            }
        }
        if (state.op === 'tan') {
            assert.ok([2, 4].includes(state.fixed[0]));
            assert.notEqual(state.b, '3');
        }
        assert.ok(await page.locator('.ki-stage-toast').isVisible());
        assert.equal(
            await editor.locator('.ki-goal strong').getAttribute('aria-label'),
            '목표 ' + state.target,
        );
        if (state.kind === 'matrix') {
            assert.ok(await editor.locator('.ki-goal .ki-matrix').isVisible());
        }
        assert.equal(await editor.locator('.ki-equation .ki-goal').count(), 1);
        assert.equal(await editor.locator('.ki-equals').textContent(), '=');
        assert.equal(await editor.locator('.ki-calculation').isVisible(), false);
        const keys = editor.locator('.ki-numbers');
        assert.equal(await keys.locator('.is-suggested').getAttribute('data-number'), state.a);
        await keys.locator('[data-number="' + state.a + '"]').click();
        assert.equal(await editor.locator('[data-slot="0"]').textContent(), state.a);
        assert.equal(await keys.locator('.is-suggested').getAttribute('data-number'), state.b);
        const wrong = await page.evaluate(() => {
            const side = globalThis.Numori.economy.sides[0];
            const A = globalThis.NumoriAdult;
            const q = side.adultQuestion;
            const invalid = [];
            const mismatches = [];
            for (let b = 1; b <= 9; b++) {
                if ((side.inventory[b] || 0) <= Number(q.a === b)) continue;
                const answer = A.evaluateAnswer(q, A.makeAnswer(q, q.a, b));
                if (!answer) invalid.push({ b: String(b), result: null });
                else if (!answer.mathMatched) {
                    const result = answer.result;
                    const count =
                        result.kind === 'matrix'
                            ? result.rows.reduce(
                                  (n, row, r) =>
                                      n + row.filter((v, c) => v !== q.target.rows[r][c]).length,
                                  0,
                              )
                            : 0;
                    mismatches.push({ b: String(b), result, count });
                }
            }
            return (
                (['log', 'sin', 'cos', 'tan'].includes(q.op) ? invalid[0] : null) ??
                mismatches[0] ??
                invalid[0] ??
                null
            );
        });
        assert.ok(wrong, 'starting inventory must have an alternate answer');
        await keys.locator('[data-number="' + wrong.b + '"]').click();
        assert.equal(await editor.getAttribute('data-answer-state'), 'wrong');
        assert.equal(
            await editor.locator('.ki-goal strong').getAttribute('aria-label'),
            '목표 ' + state.target,
        );
        assert.equal(await editor.locator('[data-slot="0"]').textContent(), state.a);
        assert.equal(await editor.locator('[data-slot="1"]').textContent(), wrong.b);
        assert.match(await editor.locator('.ki-status').textContent(), /오답/);
        assert.equal(await editor.locator('.ki-produce').isDisabled(), true);
        if (wrong.result) {
            assert.equal(await editor.locator('.ki-equals').textContent(), '≠');
            assert.ok(await editor.locator('.ki-calculation').isVisible());
            if (wrong.result.kind === 'matrix') {
                assert.equal(await editor.locator('.ki-actual .is-mismatch').count(), wrong.count);
                assert.deepEqual(
                    await editor.locator('.ki-actual .ki-math-symbol').allTextContents(),
                    wrong.result.rows.flat().map(String),
                );
                assert.match(
                    await editor.locator('.ki-feedback-message').textContent(),
                    new RegExp(String(wrong.count) + '개 성분'),
                );
            } else {
                assert.equal(await editor.locator('.ki-actual').textContent(), wrong.result.text);
            }
        } else {
            assert.equal(await editor.locator('.ki-calculation').isVisible(), false);
            assert.ok((await editor.locator('.ki-feedback-message').textContent()).length > 0);
        }
        assert.ok(
            await editor
                .locator('.ki-equation')
                .evaluate((node) => node.scrollWidth <= node.clientWidth + 2),
        );
        if (level === 19) {
            await editor.screenshot({
                path: capture + '/' + name + '-wrong.png',
                animations: 'disabled',
            });
        }
        await editor.locator('[data-slot="1"]').click();
        await keys.locator('[data-number="' + state.b + '"]').click();
        assert.equal(await editor.locator('[data-slot="1"]').textContent(), state.b);
        assert.equal(await editor.getAttribute('data-answer-state'), 'correct');
        assert.equal(await editor.locator('.ki-equals').textContent(), '=');
        assert.equal(await editor.locator('.ki-calculation').isVisible(), false);
        assert.match(await editor.locator('.ki-feedback').textContent(), /정답/);
        assert.ok(await editor.locator('.ki-produce').isEnabled());
        const bounds = await editor.boundingBox();
        const desk = await page.locator('.desk').boundingBox();
        assert.ok(bounds && desk && bounds.x + bounds.width <= desk.x + desk.width + 1);
        if ([9, 10, 11, 12, 14, 15, 18, 19, 20].includes(level)) {
            await page.screenshot({ path: capture + '/' + name + '-lv' + level + '.png' });
        }
        const expected = await page.evaluate(() => {
            const econ = globalThis.Numori.economy;
            const p = econ.preview(0, 'summon', econ.sides[0].summonWitness);
            return econ.config.baseBatch[p.unitType] * econ.config.troopMultiplier;
        });
        await editor.locator('.ki-produce').click();
        await page.waitForFunction(
            (n) => globalThis.Numori.economy.sides[0].stats.produced === n,
            expected,
        );
        const result = await page.evaluate(() => ({
            saved: JSON.parse(localStorage.getItem('numori.campaign.progress.v3')).xp,
            xp: globalThis.Numori.learning.profile.xp,
            produced: globalThis.Numori.economy.sides[0].stats.produced,
        }));
        assert.equal(result.saved, xp);
        assert.equal(result.xp, xp);
        assert.equal(result.produced, expected);

        if (level === 9) {
            await page.evaluate(() => {
                const game = globalThis.Numori;
                const A = globalThis.NumoriAdult;
                const side = game.economy.sides[0];
                const q = A.chooseGoal({ 2: 1, 3: 1 }, 9, null, () => 0, side.adultQuestionId + 1);
                side.adultQuestionId = q.id;
                side.adultQuestion = q;
                side.kidOp = q.op;
                side.targets.summon = q.target.basis;
                side.summonWitness = q.ast;
                for (const n of [1, 2, 3, 8])
                    side.inventory[n] = Math.max(side.inventory[n] || 0, 2);
                game.editor.refresh();
            });
            assert.equal(
                await editor.locator('.ki-goal strong').getAttribute('aria-label'),
                '목표 8',
            );
            await keys.locator('[data-number="8"]').click();
            await keys.locator('[data-number="1"]').click();
            assert.equal(await editor.getAttribute('data-answer-state'), 'constraint');
            assert.equal(await editor.locator('.ki-equals').textContent(), '=');
            assert.match(await editor.locator('.ki-feedback-message').textContent(), /밑과 지수/);
            assert.ok(await editor.locator('.ki-produce').isDisabled());
            await editor.locator('[data-slot="0"]').click();
            await keys.locator('[data-number="2"]').click();
            await editor.locator('[data-slot="1"]').click();
            await keys.locator('[data-number="3"]').click();
            assert.equal(await editor.getAttribute('data-answer-state'), 'correct');
            assert.ok(await editor.locator('.ki-produce').isEnabled());
        }
        if (level === 11) {
            for (const scenario of [
                { stock: { 2: 1, 8: 1 }, form: 'base-digit', base: 2, a: '2', b: '8', target: '3' },
                { stock: { 3: 1, 2: 1 }, form: 'two-digit', base: 2, a: '3', b: '2', target: '5' },
                { stock: { 2: 1, 7: 1 }, form: 'two-digit', base: 3, a: '2', b: '7', target: '3' },
            ]) {
                const question = await page.evaluate((stock) => {
                    const game = globalThis.Numori;
                    const A = globalThis.NumoriAdult;
                    const side = game.economy.sides[0];
                    const q = A.chooseGoal(stock, 11, null, () => 0, side.adultQuestionId + 1);
                    side.adultQuestionId = q.id;
                    side.adultQuestion = q;
                    side.kidOp = q.op;
                    side.targets.summon = q.target.basis;
                    side.summonWitness = q.ast;
                    for (const [n, count] of Object.entries(stock))
                        side.inventory[n] = Math.max(side.inventory[n] || 0, count);
                    game.editor.refresh();
                    return { form: q.form, base: q.form === 'two-digit' ? q.fixed[0] : q.a };
                }, scenario.stock);
                assert.equal(question.form, scenario.form);
                assert.equal(question.base, scenario.base);
                assert.equal(
                    await editor.locator('.ki-goal strong').getAttribute('aria-label'),
                    '목표 ' + scenario.target,
                );
                assert.equal(await editor.locator('[data-slot]').count(), 2);
                if (scenario.form === 'two-digit') {
                    assert.equal(await editor.locator('.ki-digit-pair [data-slot]').count(), 2);
                    assert.equal(
                        await editor.locator('.ki-sub').textContent(),
                        String(scenario.base),
                    );
                }
                await keys.locator('[data-number="' + scenario.a + '"]').click();
                await keys.locator('[data-number="' + scenario.b + '"]').click();
                assert.equal(await editor.getAttribute('data-answer-state'), 'correct');
                assert.ok(await editor.locator('.ki-produce').isEnabled());
            }
        }
        assert.deepEqual(errors, []);
        console.log('ADULT_PASS', level, name, state.target);
        await context.close();
    }
} finally {
    await browser.close();
}

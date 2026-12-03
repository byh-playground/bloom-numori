/* Reusable deterministic Kids mode acceptance:
 * real solo Economy and Battle, two number inputs, seven lessons,
 * exact production, lane gating, stage replay and mobile control areas.
 */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8765/';
const capture = process.env.NUMORI_KIDS_CAPTURES ?? 'qa-out/kids';
await mkdir(capture, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const levels = [
    { xp: 0, level: 1, ops: ['add'], routes: ['bridge'] },
    { xp: 150, level: 2, ops: ['sub'], routes: ['bridge'] },
    { xp: 300, level: 3, ops: ['add', 'sub'], routes: ['bridge', 'upper'] },
    { xp: 450, level: 4, ops: ['mul'], routes: ['bridge', 'upper'] },
    { xp: 600, level: 5, ops: ['div'], routes: ['bridge', 'upper'] },
    { xp: 750, level: 6, ops: ['mul', 'div'], routes: ['bridge', 'upper', 'supply'] },
    { xp: 900, level: 7, ops: ['add', 'sub', 'mul', 'div'], routes: ['bridge', 'upper', 'supply'] },
];
const screens = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'portrait390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'portrait320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    { name: 'landscape780', viewport: { width: 780, height: 360 }, isMobile: true, hasTouch: true },
];
async function run(level, screen, number) {
    const context = await browser.newContext({
        ...screen,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(new URL('?debug=1&seed=193', url).href, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
        (xp) =>
            localStorage.setItem(
                'numori.campaign.progress.v3',
                JSON.stringify({ xp, cleared: [] }),
            ),
        level.xp,
    );
    await openTitleModes(page);
    await page.locator('#titleScreen [data-act="campaign"]').click();
    await page.locator('#modal [data-stage="' + level.level + '"]').waitFor();
    assert.equal(await page.locator('#modal .learning-stage:enabled').count(), level.level);
    const stages = page.locator('#modal .learning-stage');
    const ageLabels = await stages.locator('.stage-age').allTextContents();
    const kidsAges = [6, 6, 7, 7, 8, 8, 8];
    const advancedAges = [9, 12, 14, 15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17];
    const recommendedAges = [...kidsAges, ...advancedAges];
    const expectedAgeLabels = recommendedAges.map((age) => '권장 만 ' + age + '세+');
    assert.deepEqual(ageLabels, expectedAgeLabels);
    const lockedAgeLabels = page.locator('#modal .learning-stage:disabled .stage-age');
    assert.equal(await lockedAgeLabels.count(), 21 - level.level);
    await page.locator('#modal [data-stage="' + level.level + '"]').click();
    const skipPractice = page.locator('[data-coach="skip"]');
    if (await skipPractice.count()) await skipPractice.click();
    await page.locator('#gameScreen.kids-mode .kids-editor').waitFor({ timeout: 30000 });
    const state = await page.evaluate(() => {
        const s = globalThis.Numori.economy.sides[0];
        const M = globalThis.MathCore;
        return {
            xp: globalThis.Numori.learning.profile.xp,
            level: s.kidStage,
            op: s.kidOp,
            goal: s.targets.summon,
            witness: M.format(s.summonWitness),
            a: s.summonWitness.args[0].key,
            b: s.summonWitness.args[1].key,
            available: { ...s.inventory },
            allowed: globalThis.NumoriKids.routes(s.kidStage),
            backend: globalThis.Numori.world.renderStats.backend,
            actualRoutes: globalThis.Numori.battle.layout.activeRoutes,
            towers: globalThis.Numori.battle.towers.map((side) => Object.keys(side).sort()),
            defenders: globalThis.Numori.battle.defenders.length,
            station: Boolean(globalThis.Numori.battle.station),
            worldMatches: globalThis.Numori.world.layout === globalThis.Numori.battle.layout,
            mapHeight: globalThis.Numori.world.layout.bounds.height,
        };
    });
    assert.equal(state.level, level.level);
    assert.equal(state.xp, level.xp);
    assert.ok(level.ops.includes(state.op), level.level + ': forbidden operator');
    if (state.op === 'mul') {
        assert.notEqual(state.a, '1');
        assert.notEqual(state.b, '1');
    }
    if (state.op === 'div') {
        assert.notEqual(state.b, '1');
        assert.notEqual(state.a, state.b);
        assert.ok(state.goal > 1);
    }
    assert.deepEqual(state.allowed, level.routes);
    assert.deepEqual(state.actualRoutes, level.routes);
    assert.deepEqual(state.towers, [level.routes.slice().sort(), level.routes.slice().sort()]);
    assert.equal(state.defenders, 2 + 2 * level.routes.length);
    assert.equal(state.station, level.routes.includes('supply'));
    assert.equal(state.worldMatches, true);
    assert.equal(state.mapHeight, [740, 1060, 1800][level.routes.length - 1]);
    assert.equal(
        await page.locator('#gameScreen').getAttribute('data-kids-route-count'),
        String(level.routes.length),
        'on-screen battle route cues should follow learning unlocks',
    );
    assert.ok(state.goal >= 1, 'must have solvable target at match start');
    assert.ok(state.available[state.a] >= (state.a === state.b ? 2 : 1));
    assert.ok(state.available[state.b] >= 1);
    assert.equal(
        (await page.locator('.ki-op').textContent()).trim(),
        { add: '+', sub: '−', mul: '×', div: '÷' }[state.op],
    );
    assert.equal(
        await page.locator('.kids-editor [data-op]').count(),
        0,
        'kids should not choose operators',
    );
    assert.equal(await page.locator('.kids-editor [data-slot]').count(), 2);
    assert.equal(await page.locator('.ki-produce').isDisabled(), true);
    assert.equal(
        await page.locator('.ki-equation .ki-goal strong').textContent(),
        String(state.goal),
    );
    assert.equal(await page.locator('.ki-equation .ki-equals').textContent(), '=');
    assert.equal(await page.locator('.ki-calculation').isVisible(), false);
    assert.equal(await page.locator('.kids-editor').getAttribute('data-answer-state'), 'editing');
    assert.equal(await page.locator('.ki-route-note').isVisible(), level.routes.length > 1);
    const totalHeight = await page.locator('.kids-editor').evaluate((node) => node.scrollHeight);
    assert.ok(totalHeight > 180 && totalHeight < 700);
    const desk = await page.locator('.desk').boundingBox();
    const editor = await page.locator('.kids-editor').boundingBox();
    assert.ok(
        desk && editor && editor.x >= desk.x && editor.x + editor.width <= desk.x + desk.width + 1,
        'kids board width exceeds the desk',
    );
    if (number < 4)
        await page.screenshot({
            path: capture + '/' + screen.name + '-lv' + level.level + '-start.png',
        });
    const first = page.locator('.ki-numbers [data-number="' + state.a + '"]');
    await first.click();
    assert.equal(
        (await page.locator('.ki-equation [data-slot="0"]').textContent()).trim(),
        state.a,
    );
    const wrong = await page.evaluate(() => {
        const side = globalThis.Numori.economy.sides[0];
        const M = globalThis.MathCore;
        const a = side.summonWitness.args[0].key;
        for (const b of M.numbers) {
            if ((side.inventory[b] || 0) <= Number(a === b) || (side.kidOp === 'div' && b === '1'))
                continue;
            const result = M.evaluate(M.op(side.kidOp, M.num(a), M.num(b)));
            if (result.ok && !M.matches(result, side.targets.summon))
                return {
                    b,
                    value: result.value,
                    direction: result.value < side.targets.summon ? '더 필요' : '더 많아',
                };
        }
        return null;
    });
    assert.ok(wrong, 'starting inventory should allow a wrong answer');
    await page.locator('.ki-numbers [data-number="' + wrong.b + '"]').click();
    assert.equal(await page.locator('.ki-equation .ki-equals').textContent(), '≠');
    assert.equal(
        await page.locator('.ki-equation .ki-goal strong').textContent(),
        String(state.goal),
    );
    assert.equal(await page.locator('.kids-editor').getAttribute('data-answer-state'), 'wrong');
    assert.match(await page.locator('.ki-status').textContent(), /다시 해봐/);
    assert.ok(await page.locator('.ki-calculation').isVisible());
    assert.equal(
        await page.locator('.ki-actual').textContent(),
        Number(wrong.value.toPrecision(4)) === wrong.value
            ? String(wrong.value)
            : '약 ' + Number(wrong.value.toPrecision(4)),
    );
    assert.match(
        await page.locator('.ki-feedback-message').textContent(),
        new RegExp(wrong.direction),
    );
    assert.equal(await page.locator('.ki-produce').isDisabled(), true);
    assert.equal(await page.locator('[data-slot="0"]').textContent(), state.a);
    assert.equal(await page.locator('[data-slot="1"]').textContent(), wrong.b);
    await page.locator('[data-slot="0"]').click();
    assert.equal(await page.locator('[data-slot="0"]').getAttribute('aria-pressed'), 'true');
    if (number === 2) {
        await page.locator('.kids-editor').screenshot({
            path: capture + '/' + screen.name + '-wrong.png',
            animations: 'disabled',
        });
    }
    await page.locator('[data-slot="1"]').click();
    const second = page.locator('.ki-numbers [data-number="' + state.b + '"]');
    await second.click();
    assert.match(await page.locator('.ki-feedback').textContent(), /정답/);
    assert.equal(await page.locator('.ki-produce').isEnabled(), true);
    assert.equal(await page.locator('.ki-equation .ki-equals').textContent(), '=');
    assert.equal(
        await page.locator('.ki-equation .ki-goal strong').textContent(),
        String(state.goal),
    );
    assert.equal(await page.locator('.kids-editor').getAttribute('data-answer-state'), 'correct');
    assert.equal(await page.locator('.ki-calculation').isVisible(), false);
    if (number === 0) {
        // A mathematically correct answer with a temporarily full army is not a wrong answer.
        const capped = await page.evaluate(() => {
            const game = globalThis.Numori;
            const before = game.battle.totals[0];
            try {
                game.battle.totals[0] = globalThis.Battle.settings.armyLimit;
                game.editor.refresh();
                const doc = globalThis.document;
                return {
                    state: doc.querySelector('.kids-editor').dataset.answerState,
                    disabled: doc.querySelector('.ki-produce').disabled,
                    message: doc.querySelector('.ki-feedback-message').textContent,
                };
            } finally {
                game.battle.totals[0] = before;
                game.editor.refresh();
            }
        });
        assert.equal(capped.state, 'correct');
        assert.equal(capped.disabled, true);
        assert.match(capped.message, /병력 상한/);
    }
    const check = await page.evaluate(() => {
        const econ = globalThis.Numori.economy;
        const s = econ.sides[0];
        return ['bridge', 'upper', 'supply'].map((route) => {
            const p = econ.preview(0, 'summon', s.summonWitness, {}, route);
            const expected = econ.config.baseBatch[p.unitType] * econ.config.troopMultiplier;
            return { route, ok: p.ok, matched: p.matched, actual: p.actual, expected };
        });
    });
    for (const r of check) {
        assert.equal(r.ok, level.routes.includes(r.route), 'lane gate: ' + r.route);
        if (r.ok) assert.ok(r.matched && r.actual === r.expected);
    }
    if (number < 4)
        await page.screenshot({
            path: capture + '/' + screen.name + '-lv' + level.level + '-ready.png',
        });
    const lane = level.level >= 6 ? 'supply' : level.level >= 3 ? 'upper' : 'bridge';
    const expected = check.find((r) => r.route === lane).expected;
    if (lane === 'bridge') {
        await page.locator('.ki-produce').click();
    } else {
        const rect = await page.locator('.ki-produce').boundingBox();
        assert.ok(rect);
        const x = rect.x + rect.width / 2,
            y = rect.y + rect.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + (lane === 'upper' ? -50 : 50), y, { steps: 3 });
        await page.mouse.up();
    }
    await page.waitForFunction(
        (n) => globalThis.Numori.economy.sides[0].stats.produced === n,
        expected,
    );
    const result = await page.evaluate(() => {
        const s = globalThis.Numori.economy.sides[0];
        return {
            produced: s.stats.produced,
            byRoute: { ...s.stats.byRoute },
            xp: globalThis.Numori.learning.profile.xp,
            level: s.kidStage,
            target: s.targets.summon,
            op: s.kidOp,
            saved: JSON.parse(localStorage.getItem('numori.campaign.progress.v3')).xp,
        };
    });
    assert.equal(result.xp, level.xp, 'exact solve grants no combat XP');
    assert.equal(result.saved, result.xp);
    assert.equal(result.level, level.level);
    assert.equal(result.produced, expected);
    assert.equal(result.byRoute[lane], expected, 'lane swipe sent to wrong route');
    assert.ok(
        result.target === null || Number.isSafeInteger(result.target),
        'new objective must be valid or wait for real mined stock',
    );
    assert.equal(await page.locator('.ki-equation [data-slot="0"]').textContent(), '□');
    assert.equal(await page.locator('.ki-equation .ki-equals').textContent(), '=');
    assert.equal(
        await page.locator('.ki-equation .ki-goal strong').textContent(),
        result.target === null ? '—' : String(result.target),
    );
    assert.deepEqual(errors, [], 'browser errors in kids mode');
    assert.equal(
        await page.locator('.nr-map').evaluate((canvas) => canvas.height),
        Math.round((240 * state.mapHeight) / 3000),
    );
    if (number < 4)
        await page.screenshot({
            path: capture + '/' + screen.name + '-lv' + level.level + '-after.png',
        });
    if (number === 0) {
        await page.locator('#gameScreen [data-act="menu"]').click();
        await page.locator('#modal [data-menu-section="match"] summary').click();
        await page.locator('#modal [data-act="restart"]').click();
        await page.locator('#gameScreen.kids-mode .kids-editor').waitFor({ timeout: 30000 });
        assert.equal(
            await page.evaluate(() => globalThis.Numori.learning.profile.xp),
            0,
            'kids restart retains combat progression without awarding answer XP',
        );
    }
    console.log(
        'KIDS_PASS ' +
            JSON.stringify({
                screen: screen.name,
                level: level.level,
                op: state.op,
                target: state.goal,
                example: state.witness,
                dispatched: lane,
                xp: result.xp,
                backend: state.backend,
            }),
    );
    await context.close();
}
// Check the actual painted terrain through Canvas2D at the same world coordinates.
async function checkTerrain() {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const stage of [1, 3, 6]) {
        await page.goto(new URL('?debug=1&seed=193&renderer=canvas2d', url).href, {
            waitUntil: 'domcontentloaded',
        });
        await page.evaluate(() =>
            localStorage.setItem(
                'numori.campaign.progress.v3',
                JSON.stringify({ xp: 900, cleared: [] }),
            ),
        );
        await openTitleModes(page);
        await page.locator('#titleScreen [data-act="campaign"]').click();
        await page.locator('#modal [data-stage="' + stage + '"]').click();
        await page.locator('#gameScreen.kids-mode .kids-editor').waitFor();
        await page.locator('.nr-camera [data-camera="overview"]').click();
        await page.waitForFunction(
            () => globalThis.Numori.world.renderStats.backend === 'canvas2d',
        );
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    globalThis.requestAnimationFrame(() =>
                        globalThis.requestAnimationFrame(resolve),
                    ),
                ),
        );
        const painted = await page.evaluate(() => {
            const game = globalThis.Numori;
            const canvas = globalThis.document.querySelector('#world .nr-ground');
            const context = canvas.getContext('2d');
            const { x, y, zoom, width, height } = game.world.camera;
            const projection = new globalThis.NumoriGameKit.OrthographicProjection({ degrees: 48 });
            const sample = (worldY) => {
                const px = Math.round((((1850 - x) * zoom + width / 2) * canvas.width) / width);
                const py = Math.round(
                    (((worldY - y) * projection.K * zoom + height / 2) * canvas.height) / height,
                );
                return [...context.getImageData(px, py, 1, 1).data];
            };
            return { upper: sample(580), bridge: sample(900), supply: sample(1220) };
        });
        const isRoad = ([r, g]) => r > g;
        assert.equal(isRoad(painted.bridge), true, 'central road exists');
        assert.equal(isRoad(painted.upper), stage >= 3, 'upper road presence');
        assert.equal(isRoad(painted.supply), stage >= 6, 'supply road presence');
        await page.screenshot({ path: capture + '/terrain-stage-' + stage + '.png' });
        console.log('TERRAIN_PASS', stage, JSON.stringify(painted));
    }
    assert.deepEqual(errors, []);
    await context.close();
}
try {
    await checkTerrain();
    for (let i = 0; i < levels.length; i++) {
        await run(levels[i], screens[i % screens.length], i);
    }
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(new URL('?debug=1&seed=193', url).href, { waitUntil: 'domcontentloaded' });
    const unit = await page.evaluate(() => {
        const K = globalThis.NumoriKids;
        return {
            notEnoughCopies: K.chooseGoal({ 2: 1, add: 1 }, 1) === null,
            indivisible: K.chooseGoal({ 2: 1, 5: 1, div: 1 }, 5) === null,
            validDivision: K.chooseGoal({ 2: 1, 4: 1, div: 1 }, 5)?.target === 2,
            allStages: K.stages.length === 7,
            divisionByOne: K.chooseGoal({ 1: 2, 7: 1, div: 1 }, 5) === null,
            divisionResultOne: K.chooseGoal({ 4: 2, div: 1 }, 5) === null,
            multiplicationByOne: K.chooseGoal({ 1: 2, 7: 1, mul: 1 }, 4) === null,
            levelStart: globalThis.NumoriLearningProgress.progress(0).level === 1,
            levelEnd: globalThis.NumoriLearningProgress.progress(900).level === 7,
        };
    });
    for (const [name, value] of Object.entries(unit)) assert.equal(value, true, name);
    console.log('KIDS_PASS pure-curriculum ' + JSON.stringify(unit));
    await context.close();
} finally {
    await browser.close();
}

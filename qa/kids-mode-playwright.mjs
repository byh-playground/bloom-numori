/* Reusable deterministic Kids mode acceptance:
 * real solo Economy and Battle, two number inputs, seven lessons,
 * exact production, lane gating, XP persistence and mobile control areas.
 */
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
    { xp: 3, level: 2, ops: ['sub'], routes: ['bridge'] },
    { xp: 7, level: 3, ops: ['add', 'sub'], routes: ['bridge', 'upper'] },
    { xp: 12, level: 4, ops: ['mul'], routes: ['bridge', 'upper'] },
    { xp: 18, level: 5, ops: ['div'], routes: ['bridge', 'upper'] },
    { xp: 25, level: 6, ops: ['mul', 'div'], routes: ['bridge', 'upper', 'supply'] },
    { xp: 33, level: 7, ops: ['add', 'sub', 'mul', 'div'], routes: ['bridge', 'upper', 'supply'] },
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
    await page.evaluate((xp) => localStorage.setItem('numori.kids.xp.v1', String(xp)), level.xp);
    await page.locator('#titleScreen [data-act="kids"]').click();
    await page.locator('#gameScreen.kids-mode .kids-editor').waitFor({ timeout: 30000 });
    const state = await page.evaluate(() => {
        const s = globalThis.Numori.economy.sides[0];
        const M = globalThis.MathCore;
        return {
            xp: s.kidXp,
            level: s.kidLevel,
            op: s.kidOp,
            goal: s.targets.summon,
            witness: M.format(s.summonWitness),
            a: s.summonWitness.args[0].key,
            b: s.summonWitness.args[1].key,
            available: { ...s.inventory },
            allowed: globalThis.NumoriKids.routes(s.kidLevel),
            backend: globalThis.Numori.world.renderStats.backend,
        };
    });
    assert.equal(state.level, level.level);
    assert.equal(state.xp, level.xp);
    assert.ok(level.ops.includes(state.op), level.level + ': forbidden operator');
    assert.deepEqual(state.allowed, level.routes);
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
    const second = page.locator('.ki-numbers [data-number="' + state.b + '"]');
    await second.click();
    assert.match(await page.locator('.ki-feedback').textContent(), /정답/);
    assert.equal(await page.locator('.ki-produce').isEnabled(), true);
    const check = await page.evaluate(() => {
        const econ = globalThis.Numori.economy;
        const s = econ.sides[0];
        return ['bridge', 'upper', 'supply'].map((route) => {
            const p = econ.preview(0, 'summon', s.summonWitness, {}, route);
            return { route, ok: p.ok, matched: p.matched, actual: p.actual };
        });
    });
    for (const r of check) {
        assert.equal(r.ok, level.routes.includes(r.route), 'lane gate: ' + r.route);
        if (r.ok) assert.ok(r.matched && r.actual === 24);
    }
    if (number < 4)
        await page.screenshot({
            path: capture + '/' + screen.name + '-lv' + level.level + '-ready.png',
        });
    const lane = level.level >= 6 ? 'supply' : level.level >= 3 ? 'upper' : 'bridge';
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
        (initial) => globalThis.Numori.economy.sides[0].kidXp === initial + 1,
        level.xp,
        { timeout: 8000 },
    );
    const result = await page.evaluate(() => {
        const s = globalThis.Numori.economy.sides[0];
        return {
            produced: s.stats.produced,
            byRoute: { ...s.stats.byRoute },
            xp: s.kidXp,
            level: s.kidLevel,
            target: s.targets.summon,
            op: s.kidOp,
            saved: Number(localStorage.getItem('numori.kids.xp.v1')),
        };
    });
    assert.equal(result.xp, level.xp + 1, 'exact solve grants one XP');
    assert.equal(result.saved, result.xp, 'XP must persist');
    assert.equal(result.produced, 24);
    assert.equal(result.byRoute[lane], 24, 'lane swipe sent to wrong route');
    assert.ok(
        result.target === null || Number.isSafeInteger(result.target),
        'new objective must be valid or wait for real mined stock',
    );
    assert.equal(await page.locator('.ki-equation [data-slot="0"]').textContent(), '□');
    assert.deepEqual(errors, [], 'browser errors in kids mode');
    if (number < 4)
        await page.screenshot({
            path: capture + '/' + screen.name + '-lv' + level.level + '-after.png',
        });
    if (number === 0) {
        await page.locator('#gameScreen [data-act="menu"]').click();
        await page.locator('#modal [data-act="restart"]').click();
        await page.locator('#gameScreen.kids-mode .kids-editor').waitFor({ timeout: 30000 });
        assert.equal(
            await page.evaluate(() => globalThis.Numori.economy.sides[0].kidXp),
            1,
            'kids restart must retain current learned XP and mode',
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
try {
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
            levelStart: K.levelForXp(0) === 1,
            levelEnd: K.levelForXp(33) === 7,
        };
    });
    for (const [name, value] of Object.entries(unit)) assert.equal(value, true, name);
    console.log('KIDS_PASS pure-curriculum ' + JSON.stringify(unit));
    await context.close();
} finally {
    await browser.close();
}

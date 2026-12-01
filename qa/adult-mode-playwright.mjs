/* Browser acceptance: actual guided input, exact deployment, persistence and responsive layouts. */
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

try {
    for (let level = 1; level <= 17; level++) {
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
                    'numori.adult.progress.v2',
                    JSON.stringify({ xp: value, cleared: [] }),
                ),
            xp,
        );
        await page.locator('#titleScreen [data-act="adult"]').click();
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
                lanes: globalThis.Numori.battle.layout.activeRoutes.length,
                towers: globalThis.Numori.battle.towers.map((side) => Object.keys(side).length),
                station: Boolean(globalThis.Numori.battle.station),
            };
        });
        assert.equal(state.level, level);
        assert.equal(state.xp, xp);
        const lanes = level < 3 ? 1 : level < 6 ? 2 : 3;
        assert.equal(state.lanes, lanes);
        assert.deepEqual(state.towers, [lanes, lanes]);
        assert.equal(state.station, lanes === 3);
        if (level === 4) assert.notEqual(state.b, '1');
        assert.equal(await editor.locator('[data-slot]').count(), 2);
        assert.ok(await page.locator('.ki-stage-toast').isVisible());
        assert.equal(
            await editor.locator('.ki-goal strong').getAttribute('aria-label'),
            '목표 ' + state.target,
        );
        if (state.kind === 'matrix') {
            assert.ok(await editor.locator('.ki-goal .ki-matrix').isVisible());
        }
        const keys = editor.locator('.ki-numbers');
        assert.equal(await keys.locator('.is-suggested').getAttribute('data-number'), state.a);
        await keys.locator('[data-number="' + state.a + '"]').click();
        assert.equal(await editor.locator('[data-slot="0"]').textContent(), state.a);
        assert.equal(await keys.locator('.is-suggested').getAttribute('data-number'), state.b);
        await keys.locator('[data-number="' + state.b + '"]').click();
        assert.equal(await editor.locator('[data-slot="1"]').textContent(), state.b);
        assert.match(await editor.locator('.ki-feedback').textContent(), /정답/);
        assert.ok(await editor.locator('.ki-produce').isEnabled());
        const bounds = await editor.boundingBox();
        const desk = await page.locator('.desk').boundingBox();
        assert.ok(bounds && desk && bounds.x + bounds.width <= desk.x + desk.width + 1);
        if ([1, 8, 11, 14, 15, 16].includes(level)) {
            await page.screenshot({ path: capture + '/' + name + '-lv' + level + '.png' });
        }
        await editor.locator('.ki-produce').click();
        await page.waitForFunction(() => globalThis.Numori.economy.sides[0].stats.produced === 24);
        const result = await page.evaluate(() => ({
            saved: JSON.parse(localStorage.getItem('numori.adult.progress.v2')).xp,
            xp: globalThis.Numori.learning.profile.xp,
            produced: globalThis.Numori.economy.sides[0].stats.produced,
        }));
        assert.equal(result.saved, xp);
        assert.equal(result.xp, xp);
        assert.equal(result.produced, 24);
        if (level === 1) {
            const earned = await page.evaluate(() => {
                const game = globalThis.Numori;
                const battle = game.battle;
                battle.spawn(1, 'archer', 101);
                for (const unit of battle.units.filter((u) => u.side === 1 && u.hp > 0))
                    battle.damage(unit, battle.bases[0], 1e6, 0);
                battle.damage(battle.towers[1].bridge, battle.bases[0], 1e6, 0);
                return game.learning.earned.total;
            });
            assert.ok(earned >= 151);
            await page.waitForFunction(
                () => globalThis.document.querySelector('.ki-lv')?.textContent === 'Lv.2',
            );
            assert.equal(await editor.getAttribute('data-stage'), '1');
            assert.equal(
                await page.locator('#gameScreen').getAttribute('data-kids-route-count'),
                '1',
            );
            await page.evaluate(() => {
                const battle = globalThis.Numori.battle;
                battle.damage(battle.bases[1], battle.bases[0], 1e6, 0);
            });
            await page.locator('.learning-result').waitFor();
            assert.equal(await page.getByText('확보한 거인', { exact: true }).count(), 0);
            assert.match(await page.locator('.learning-result').textContent(), /\+100 XP/);
            const profile = await page.evaluate(() =>
                JSON.parse(localStorage.getItem('numori.adult.progress.v2')),
            );
            assert.ok(profile.xp >= earned + 100);
            assert.deepEqual(profile.cleared, [1]);
            await page.locator('#modal [data-act="nextStage"]').click();
            await page.waitForFunction(
                () =>
                    globalThis.Numori.learning?.stage === 2 &&
                    globalThis.document.querySelector('.adult-editor')?.dataset.stage === '2',
            );
            await page.locator('[data-act="menu"]').click();
            await page.locator('#modal [data-act="stages"]').click();
            assert.match(await page.locator('#modal [data-stage="1"]').textContent(), /클리어/);
            assert.ok(await page.locator('#modal [data-stage="1"]').isEnabled());
            await page.locator('#modal [data-stage="1"]').click();
            await page.waitForFunction(
                () =>
                    globalThis.Numori.learning?.stage === 1 &&
                    globalThis.document.querySelector('.adult-editor')?.dataset.stage === '1',
            );
            assert.ok(
                await page.locator('.ki-numbers .is-suggested').count(),
                'replayed stage starts with a guided question',
            );
        }
        assert.deepEqual(errors, []);
        console.log('ADULT_PASS', level, name, state.target);
        await context.close();
    }
} finally {
    await browser.close();
}

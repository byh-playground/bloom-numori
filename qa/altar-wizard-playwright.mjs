import { chooseAiStage } from './title-mode.mjs';
/* Capture the actual upper altar in a normal match with a fixed seed and stationary troops. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8798/';
const baseline = process.argv.includes('--baseline');
const out =
    process.env.NUMORI_WIZARD_CAPTURES ?? `qa-out/altar-wizard/${baseline ? 'before' : 'after'}`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});

try {
    for (const [name, width, height] of [
        ['mini', 320, 700],
        ['portrait', 390, 844],
        ['landscape', 568, 320],
        ['desktop', 1440, 900],
    ]) {
        const context = await browser.newContext({
            viewport: { width, height },
            isMobile: name !== 'desktop',
            hasTouch: name !== 'desktop',
            serviceWorkers: 'block',
            reducedMotion: 'reduce',
        });
        try {
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            await page.goto(new URL('?debug=1&ftue=0&seed=193', origin).href);
            await page.waitForFunction(() => globalThis.Numori?.titleShowcase);
            await page.locator('#titleScreen [data-act="gameStart"]').click();
            await page.locator('[data-act="chooseAi"]').click();
            await chooseAiStage(page);
            await page.locator('#difficulty [data-level="normal"]').click();
            await page.waitForFunction(() => globalThis.Numori?.world);
            const initial = await page.evaluate(() => {
                const { battle, loop } = globalThis.Numori;
                loop.stop();
                // Keep the fight at the altar so the same camera can see the source and impact.
                battle.fireDefenses = () => {};
                const spec = {
                    ...globalThis.Battle.types.shield,
                    hp: 5000,
                    speed: 0,
                    damage: 0,
                    radius: 10,
                    impactMass: 10000,
                };
                const { x, y } = battle.tacticalStation;
                for (const [dx, dy] of [
                    [-66, -20],
                    [-93, 11],
                    [-70, 32],
                ])
                    battle.deployUnit(0, 'shield', spec, x + dx, y + dy, {
                        route: 'upper',
                        waypoint: 3,
                    });
                battle.deployUnit(1, 'shield', spec, x + 145, y, { route: 'upper', waypoint: 2 });
                return battle.tick;
            });
            const frame = (steps, compareGiant = false) =>
                page.evaluate(
                    ({ steps, compareGiant }) => {
                        const { battle, economy, world } = globalThis.Numori;
                        globalThis.Numori.advance(steps);
                        const unit = battle.tacticalStation.wizard;
                        if (compareGiant) {
                            const spec = globalThis.Battle.giants.bulwark;
                            const giant = battle.deployUnit(
                                1,
                                spec.unitType,
                                spec,
                                unit.x + 128,
                                unit.y,
                                {
                                    giantKind: 'bulwark',
                                    route: 'upper',
                                    waypoint: 2,
                                },
                            );
                            giant.target = unit;
                            giant.moving = false;
                            unit.target = giant;
                        }
                        const time = performance.now();
                        world.resetPresentation({ battle, economy }, time);
                        world.battle();
                        world.render({ battle, economy }, 0, time);
                        const camera = world.camera;
                        const k = new globalThis.NumoriGameKit.OrthographicProjection({
                            degrees: 48,
                        }).K;
                        return {
                            version: globalThis.NumoriVersion,
                            tick: battle.tick,
                            time: battle.time,
                            recruited: battle.tacticalStation.lastRecruit ?? null,
                            last: battle.tacticalStation.last,
                            unit: unit && {
                                hp: unit.hp,
                                id: unit.id,
                                ready: battle.tickTime.charged(
                                    unit.timing.attackCharge,
                                    unit.spec.periodMs,
                                ),
                            },
                            foot: unit && {
                                x: (unit.x - camera.x) * camera.zoom + camera.width / 2,
                                y: (unit.y - camera.y) * camera.zoom * k + camera.height / 2,
                                scale: globalThis.Battle.wizard.visualScale * camera.zoom,
                            },
                            renderer: world.renderStats,
                        };
                    },
                    { steps, compareGiant },
                );
            const capture = await frame(120);
            assert.ok(['webgl2', 'canvas2d'].includes(capture.renderer.backend));
            assert.equal(capture.tick - initial, 120);
            assert.equal(capture.recruited.side, 0);
            assert.equal(capture.unit.hp, 120);
            assert.equal(capture.unit.ready, !baseline);
            assert.equal(capture.last, null);
            if (baseline)
                assert.match(await page.locator('#launchReceipt').innerText(), /마법사 합류/);
            else assert.equal(await page.locator('#launchReceipt').isVisible(), false);
            await page.screenshot({ path: `${out}/${name}-capture.png` });
            const idle = await frame(0);
            await page.locator('#world').screenshot({ path: `${out}/${name}-idle-field.png` });
            const firstAttack = await frame(1);
            assert.equal(Boolean(firstAttack.last), !baseline);
            await page.screenshot({ path: `${out}/${name}-first-tick.png` });
            const cast = await frame(baseline ? 51 : 2);
            assert.equal(cast.last.casterId, capture.unit.id);
            assert.equal(
                Math.round((cast.last.time - capture.recruited.time) * 1000),
                baseline ? 5000 : 100,
            );
            assert.ok(cast.unit.hp > 0 && cast.unit.hp < 120);
            if (baseline)
                assert.match(await page.locator('#launchReceipt').innerText(), /마법사 시전/);
            else assert.equal(await page.locator('#launchReceipt').isVisible(), false);
            await page.screenshot({ path: `${out}/${name}-spell.png` });
            await page.locator('#world').screenshot({ path: `${out}/${name}-spell-field.png` });
            const comparison = await frame(22, true);
            await page.screenshot({ path: `${out}/${name}-giant.png` });
            await writeFile(
                `${out}/${name}.json`,
                JSON.stringify({ capture, idle, firstAttack, cast, comparison }, null, 2),
            );
            assert.deepEqual(errors, []);
            console.log(
                'ALTAR_WIZARD_PASS',
                name,
                capture.version,
                cast.last.kind,
                capture.unit?.hp ?? 'one-off',
                capture.renderer.backend,
                capture.renderer.reason ?? '',
            );
        } finally {
            await context.close();
        }
    }
} finally {
    await browser.close();
}

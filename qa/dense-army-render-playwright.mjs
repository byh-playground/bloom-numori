/* Repro for disappearing/flickering soldiers at the old 450-unit density cutoff.
   Serve the repository and run:
   node qa/dense-army-render-playwright.mjs http://127.0.0.1:8765/ */
import { chooseAiStage, openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const screenshots = process.env.NUMORI_DENSE_CAPTURES ?? 'qa-out/dense-army';
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const scenarios = [
    { name: 'pc-webgl', width: 1440, height: 900, counts: [449, 450, 451, 950, 2000, 449, 451] },
    { name: 'mobile-390', width: 390, height: 844, touch: true, counts: [449, 451, 1000, 2000] },
    { name: 'mobile-320', width: 320, height: 700, touch: true, counts: [451, 2000] },
    {
        name: 'pc-canvas2d',
        width: 1440,
        height: 900,
        renderer: 'canvas2d',
        counts: [449, 451, 1000, 2000],
    },
];
const summary = [];

async function testScenario(scenario) {
    const context = await browser.newContext({
        viewport: { width: scenario.width, height: scenario.height },
        isMobile: !!scenario.touch,
        hasTouch: !!scenario.touch,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const params =
        '?debug=1&seed=193' + (scenario.renderer ? '&renderer=' + scenario.renderer : '');
    await page.goto(new URL(params, origin).href, { waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await chooseAiStage(page);
    await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .nr-field').waitFor({ timeout: 30000 });
    await page.evaluate(() => {
        // Hold the simulation still while rendering real unit records at the same camera.
        globalThis.Numori.loop.stop();
        globalThis.Numori.world.home();
    });
    for (const count of scenario.counts) {
        const sample = await page.evaluate((amount) => {
            const { battle, economy, world } = globalThis.Numori;
            const cam = world.camera;
            battle.units.length = 0;
            battle.totals.fill(0);
            const spec = { ...globalThis.Battle.types.shield, radius: 12 };
            for (let i = 0; i < amount; i++) {
                const side = i % 2;
                // Deliberately dense and entirely inside the camera: the previous
                // screen-cell optimisation collapsed many real soldiers into one.
                const x = cam.x + ((i % 30) - 15) * 4;
                const y = cam.y + (Math.floor(i / 30) - 33) * 2;
                battle.deployUnit(side, 'shield', spec, x, y, { route: 'bridge' });
            }
            const ms = performance.now();
            world.resetPresentation({ battle, economy }, ms);
            const start = performance.now();
            world.render({ battle, economy }, 0, ms);
            const elapsed = performance.now() - start;
            const rig = world.rigRendering;
            return {
                amount,
                painted: rig.direct + rig.lod,
                direct: rig.direct,
                lod: rig.lod,
                frameMs: Math.round(elapsed * 10) / 10,
                backend: world.renderStats.backend,
                quads: world.renderStats.quads ?? null,
                drawCalls: world.renderStats.drawCalls ?? null,
                renderer: globalThis.document.querySelector('.nr-world')?.dataset.renderer,
            };
        }, count);
        summary.push({ view: scenario.name, ...sample });
        console.log('DENSE_ARMY_FRAME ' + JSON.stringify({ view: scenario.name, ...sample }));
        // A few workers may also be painted: the count may be larger than the
        // soldier count, but it must never be smaller when all soldiers fit.
        assert.ok(
            sample.painted >= count,
            scenario.name +
                ': ' +
                count +
                ' living soldiers but only ' +
                sample.painted +
                ' animated actors painted; units were omitted',
        );
        if (scenario.renderer === 'canvas2d') assert.equal(sample.backend, 'canvas2d');
        if (count === 451 || count === 2000) {
            await page.screenshot({
                path: screenshots + '/' + scenario.name + '-' + count + '.png',
            });
            // Three consecutive frames must preserve the same army membership.
            const consecutive = await page.evaluate(() => {
                const { world, battle, economy } = globalThis.Numori;
                const results = [];
                for (let frame = 0; frame < 3; frame++) {
                    world.render({ battle, economy }, 1 / 60, performance.now() + frame * 17);
                    const rig = world.rigRendering;
                    results.push(rig.direct + rig.lod);
                }
                return results;
            });
            assert.ok(
                consecutive.every((n) => n >= count),
                scenario.name + ': intermittent missing soldiers: ' + consecutive.join(','),
            );
        }
    }
    assert.deepEqual(errors, [], scenario.name + ': browser exceptions');
    await context.close();
}

try {
    for (const scenario of scenarios) await testScenario(scenario);
    console.log('DENSE_ARMY_PASS ' + JSON.stringify(summary));
} finally {
    await browser.close();
}

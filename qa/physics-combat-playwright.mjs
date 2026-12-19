/* In-game physics acceptance using the shipped rig, renderer and combat engine. */
import { chooseAiStage, openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const versionSource = readFileSync(new URL('../version.js', import.meta.url), 'utf8');
const expectedVersion = versionSource.match(/NumoriVersion = '(\d+\.\d+\.\d+)'/)?.[1];
assert.ok(expectedVersion, 'repository version must be declared');
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const screens = [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844, mobile: true },
    { name: 'canvas', width: 1024, height: 720, canvas: true },
];

try {
    for (const screen of screens) {
        const context = await browser.newContext({
            viewport: { width: screen.width, height: screen.height },
            isMobile: !!screen.mobile,
            hasTouch: !!screen.mobile,
            deviceScaleFactor: 1,
            serviceWorkers: 'block',
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(
            new URL(
                '?debug=1&ftue=0&seed=193' + (screen.canvas ? '&renderer=canvas2d' : ''),
                origin,
            ).href,
            { waitUntil: 'domcontentloaded' },
        );
        await openTitleModes(page);
        await page.locator('[data-act="chooseAi"]').click();
        await chooseAiStage(page);
        await page.locator('#aiDifficultyDialog #difficulty [data-level="normal"]').click();
        await page.waitForFunction(() => globalThis.Numori?.world && globalThis.Numori?.loop);
        const sample = await page.evaluate(() => {
            const game = globalThis.Numori;
            const { battle, economy, world } = game;
            game.loop.stop();
            const add = (side, type, x, y) => {
                const spec = { ...globalThis.Battle.types[type], criticalChance: 0 };
                battle.deployUnit(side, type, spec, x, y, {
                    route: 'bridge',
                    waypoint: 1,
                    offset: 0,
                });
                return battle.units.at(-1);
            };
            const charger = add(0, 'charger', 1450, 900);
            const victim = add(1, 'archer', 1500, 900);
            const before = victim.x;
            const hp = victim.hp;
            battle.damage(victim, charger, 1, 43, 'charge');
            const hpLoss = hp - victim.hp;
            let height = 0;
            for (let i = 0; i < 2; i++) {
                battle.step(0.1);
                height = Math.max(height, victim.z);
            }
            battle.focus = { x: victim.x, y: victim.y };
            let ms = performance.now();
            world.resetPresentation({ battle, economy }, ms);
            world.battle();
            world.render({ battle, economy }, 0, ms);
            const airPose = world.rigRendering.lod;
            const travel = victim.x - before;
            for (let i = 0; i < 9; i++) battle.step(0.1);
            const landed = victim.z === 0;
            const aliveBefore = battle.count(1);
            battle.damage(victim, charger, 1000, 43, 'charge');
            const deathCount = battle.count(1) === aliveBefore - 1;
            const dead = battle.fallen.includes(victim);
            battle.step(0.1);
            ms = performance.now();
            world.resetPresentation({ battle, economy }, ms);
            world.render({ battle, economy }, 0, ms);
            const deadPose = world.rigRendering.lod;
            for (let i = 0; i < 20; i++) battle.step(0.1);
            const cleared = !battle.fallen.includes(victim);
            const f = globalThis.Battle.create(193, ['bridge']);
            const body = (type, side, x) => {
                f.deployUnit(side, type, globalThis.Battle.types[type], x, 900, {
                    route: 'bridge',
                    waypoint: 1,
                });
                return f.units.at(-1);
            };
            const attacker = body('spear', 0, 1450);
            const target = body('archer', 1, 1500);
            const rear = body('archer', 1, 1520);
            f.damage(target, attacker, 1, 20, 'thrust');
            for (let i = 0; i < 8; i++) {
                f.time += 0.1;
                f.impactPhysics.prepare();
                f.impactPhysics.solve(0.1);
            }
            return {
                version: globalThis.NumoriVersion,
                height,
                travel,
                hpLoss,
                airPose,
                landed,
                dead,
                deathCount,
                deadPose,
                cleared,
                rearTravel: rear.x - 1520,
                transfers: f.impactPhysics.stats.transfers,
                backend: world.renderStats.backend,
            };
        });
        assert.equal(sample.version, expectedVersion, 'browser must run the checked-out version');
        assert.equal(sample.hpLoss, 1);
        assert.ok(sample.height > 3 && sample.travel > 20, 'actual ground motion and flight');
        assert.ok(sample.airPose > 0, 'airborne unit must draw an atlas pose');
        assert.ok(sample.landed && sample.dead && sample.deathCount && sample.cleared);
        assert.ok(sample.deadPose > 0, 'fallen body must remain in the renderer');
        assert.ok(sample.rearTravel > 2 && sample.transfers > 0, 'contact transmits momentum');
        if (screen.canvas) assert.equal(sample.backend, 'canvas2d');
        else assert.equal(sample.backend, 'webgl2');
        assert.deepEqual(errors, [], screen.name + ': browser exceptions');
        console.log('PHYSICS_BROWSER_PASS ' + JSON.stringify({ screen: screen.name, ...sample }));
        await context.close();
    }
} finally {
    await browser.close();
}

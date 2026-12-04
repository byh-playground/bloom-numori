/* Browser smoke: AI sub-menu, collection persistence, and slide-only lane cues. */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const captureDir = process.env.NUMORI_PERK_CAPTURES ?? 'qa-out/perks-ui';
await mkdir(captureDir, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const failures = [];

async function open(page) {
    await page.goto(new URL('?debug=1&seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    page.on('pageerror', (error) => failures.push(error.message));
    assert.equal(await page.locator('#frontRoutes').count(), 0, 'obsolete route UI still mounted');
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiDifficultyDialog[open]').waitFor();
    assert.equal(await page.locator('#difficulty [data-level]').count(), 3);
}
async function enter(page) {
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
}
async function layout(viewport, title) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    const page = await context.newPage();
    await open(page);
    const dialog = page.locator('#aiDifficultyDialog');
    const palette = await dialog.evaluate((node) => ({
        background: globalThis.getComputedStyle(node).backgroundColor,
        border: globalThis.getComputedStyle(node).borderTopColor,
        color: globalThis.getComputedStyle(node).color,
    }));
    assert.equal(
        palette.background,
        'rgb(255, 248, 223)',
        title + ': dialog backdrop must be opaque',
    );
    assert.equal(palette.border, 'rgb(66, 47, 36)', title + ': dialog must have a visible border');
    assert.equal(
        palette.color,
        'rgb(66, 47, 36)',
        title + ': dialog text must have sufficient contrast',
    );
    const bounds = await dialog.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0, title + ': dialog outside viewport');
    assert.ok(
        bounds.x + bounds.width <= viewport.width + 1,
        title + ': dialog clipped horizontally',
    );
    await page.screenshot({ path: captureDir + '/' + title + '-loadout.png' });
    await enter(page);
    assert.equal(await page.locator('#frontRoutes').count(), 0);
    assert.equal(await page.evaluate(() => globalThis.Numori.routeCue), null);
    await page.locator('.ne-key[data-number="8"]').click();
    await page.locator('.ne-key[data-op="mul"]').click();
    await page.locator('.ne-key[data-number="4"]').click();
    assert.equal(
        await page.evaluate(() => globalThis.Numori.routeCue),
        null,
        title + ': route highlight persists without touching the launch button',
    );
    await page.screenshot({ path: captureDir + '/' + title + '-battle.png' });
    await context.close();
}

try {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await open(page);
    assert.match(await page.locator('#perkSummary').textContent(), /0\/5/);
    await page.locator('#perkCollection summary').click();
    assert.equal(await page.locator('#perkChoices button:disabled').count(), 5);
    await enter(page);
    // Exercise real match victory callback without waiting for the entire simulated battle.
    await page.evaluate(() => {
        const battle = globalThis.Numori.battle;
        const originalStep = battle.step.bind(battle);
        battle.step = (dt) => {
            originalStep(dt);
            if (battle.winner !== -1) return;
            const base = battle.bases[1];
            battle.damage(
                base,
                { id: 999, x: base.x - 5, y: base.y, side: 0, spec: { siegePower: 1 } },
                100000,
                0,
            );
        };
    });
    await page.locator('#modal[open] .perk-reward').waitFor({ timeout: 12000 });
    assert.match(await page.locator('.perk-reward').textContent(), /새 퍽 획득/);
    assert.match(await page.evaluate(() => localStorage.getItem('numori-perks-v1')), /unlocked/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    assert.match(await page.locator('#perkSummary').textContent(), /1\/5/);
    await page.locator('#perkCollection summary').click();
    const selected = page.locator('#perkChoices button[aria-pressed="true"]');
    assert.equal(await selected.count(), 1);
    await selected.click();
    assert.match(await page.locator('#perkSummary').textContent(), /장착 0\/2/);
    const owned = page.locator('#perkChoices button:not(:disabled)').first();
    await owned.click();
    assert.match(await page.locator('#perkSummary').textContent(), /장착 1\/2/);
    await enter(page);
    const active = await page.evaluate(() => globalThis.Numori.economy.activePerks);
    assert.equal(active.length, 1);
    await context.close();
    await layout({ width: 320, height: 700 }, 'mobile-320');
    await layout({ width: 780, height: 360 }, 'landscape-780');
    await layout({ width: 1440, height: 900 }, 'desktop');
    assert.deepEqual(failures, [], 'JavaScript page errors');
    console.log(
        'PERK_UI_SUCCESS: persistence, solo reward, pre-match equip, responsive layout, no sticky route UI',
    );
} finally {
    await browser.close();
}

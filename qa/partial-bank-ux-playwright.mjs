/* Browser regression for the light-weight formula bank and successive digit editing.
   Start: python3 -m http.server 8765 --bind 127.0.0.1
   Run: node qa/partial-bank-ux-playwright.mjs http://127.0.0.1:8765/ */
import { openTitleModes } from './title-mode.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const screenshots = 'qa-out/partial-bank';
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const views = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'portrait-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'portrait-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];

async function setup(page) {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(new URL('?debug=1&seed=193', origin).href, { waitUntil: 'domcontentloaded' });
    await openTitleModes(page);
    await page.locator('[data-act="chooseAi"]').click();
    await page.locator('#aiFormulaMode').selectOption('free');
    await page.locator('#difficulty [data-level="normal"]').click();
    await page.locator('#gameScreen:not([hidden]) .ne-key[data-number="8"]').waitFor({
        timeout: 30000,
    });
    await page.evaluate(() => {
        const side = globalThis.Numori.economy.sides[0];
        for (const key of Object.keys(side.inventory)) side.inventory[key] = 12;
        for (let digit = 1; digit <= 9; digit++) side.inventory[digit] = 12;
        globalThis.Numori.editor.refresh();
    });
    return errors;
}
const digit = (page, n) => page.locator('.ne-key[data-number="' + n + '"]');
const op = (page, name) => page.locator('.ne-key[data-op="' + name + '"]');
const ast = (page) =>
    page.evaluate(() => globalThis.MathCore.format(globalThis.Numori.editor.ast()));
const reserved = (page) => page.evaluate(() => globalThis.Numori.editor.reservations());
const shelf = (page) => page.locator('.ne-shelf .ne-bank');
const save = (page) => page.locator('[data-action="new"]');

async function testView(view) {
    const context = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = await setup(page);
    const keypadY = (await digit(page, 8).boundingBox()).y;
    assert.equal(await page.locator('.ne-foot').isVisible(), false);

    // Consecutive numbers replace the previous number without implicit banking.
    await digit(page, 5).click();
    assert.equal(await ast(page), '5');
    assert.equal(await save(page).isDisabled(), true, 'single number must not enter bank');
    await digit(page, 7).click();
    assert.equal(await ast(page), '7');
    await digit(page, 2).click();
    assert.equal(await ast(page), '2');
    assert.equal(await shelf(page).count(), 0);
    const costs = await reserved(page);
    assert.equal(costs['2'], 1);
    assert.equal(costs['5'] || 0, 0);
    assert.equal(costs['7'] || 0, 0);

    // Even "7 + □" has only a single usable number and cannot be banked.
    await op(page, 'add').click();
    assert.equal(await save(page).isDisabled(), true);
    await digit(page, 5).click();
    assert.equal(await ast(page), '2 + 5');
    assert.equal(await save(page).isEnabled(), true);
    await digit(page, 8).click();
    assert.equal(await ast(page), '2 + 8');
    assert.equal(await shelf(page).count(), 0);

    // An unfinished trailing multiply is dropped on an EXPLICIT bank action.
    await op(page, 'mul').click();
    assert.equal(await ast(page), '(2 + 8) × □');
    assert.equal(await save(page).isEnabled(), true);
    await save(page).click();
    assert.equal(await shelf(page).count(), 1);
    assert.equal(await page.locator('.ne-foot').isVisible(), true);
    assert.equal(
        (await shelf(page).first().locator('.ne-bank-formula').textContent()).trim(),
        '2 + 8',
    );
    assert.equal(
        (await shelf(page).first().locator('.ne-bank-value').textContent()).trim(),
        '= 10',
    );
    assert.equal(await ast(page), '□');
    const afterSave = await reserved(page);
    assert.equal(afterSave.mul || 0, 0, 'trimmed operator must return to inventory');
    assert.equal(afterSave.add, 1);
    assert.equal(afterSave['2'], 1);
    assert.equal(afterSave['8'], 1);
    await page.screenshot({ path: screenshots + '/' + view.name + '-stored.png' });
    const button = await shelf(page).first().boundingBox();
    assert.ok(
        button && button.width >= 72,
        view.name + ': stored expression touch area too narrow',
    );
    assert.ok(
        button.height >= (view.name.startsWith('portrait') ? 43 : 32),
        view.name + ': stored expression touch area too short',
    );

    // Tap a banked formula in place of a number: no intermediary bank insertion.
    await digit(page, 3).click();
    await op(page, 'mul').click();
    await shelf(page).first().click();
    assert.equal(await ast(page), '3 × (2 + 8)');
    assert.equal(await shelf(page).count(), 0);
    assert.equal(await page.locator('.ne-result').textContent(), '30');

    // Undo puts the collected expression back into its bank and reopens the hole.
    await page.locator('[data-action="undo"]').click();
    assert.equal(await ast(page), '3 × □');
    assert.equal(await shelf(page).count(), 1);
    await shelf(page).first().click();
    assert.equal(await ast(page), '3 × (2 + 8)');
    assert.equal(await shelf(page).count(), 0);

    // Selection-based replacements still work and use no extra bank slots.
    await page.locator('.ne-token[data-path="0"]').click();
    await digit(page, 4).click();
    assert.equal(await ast(page), '4 × (2 + 8)');
    assert.equal(await shelf(page).count(), 0);

    assert.equal(await page.locator('.ne-foot').isVisible(), false);
    const finalY = (await digit(page, 8).boundingBox()).y;
    if (view.name.startsWith('portrait'))
        assert.ok(
            Math.abs(finalY - keypadY) <= 2,
            view.name + ': number keypad shifted when partial expression entered or exited',
        );
    assert.deepEqual(errors, [], view.name + ': JavaScript errors');
    console.log(
        'BANK_UX_PASS ' +
            JSON.stringify({
                view: view.name,
                touch: [button.width, button.height],
                keypadDelta: finalY - keypadY,
            }),
    );
    await context.close();
}
try {
    for (const view of views) await testView(view);
} finally {
    await browser.close();
}
